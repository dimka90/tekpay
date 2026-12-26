import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { getAddress, type Hex } from 'viem';
import { privateKeyToAccount, sign } from 'viem/accounts';
import { getTekPayDataDir } from '@/lib/data-dir';
import { hexToMeBech32 } from '@/lib/me-bridge';
import { ME_MAINNET_HUB_REST } from '@/lib/me-network';
import {
  getSwitchPaymentStatus,
  initiateSwitchOfframp,
} from '@/lib/switch';
import { getCanonicalSwitchCallbackUrl } from '@/lib/switch-guard';

export const ME_COSMOS_CHAIN_ID = 'me-chain';
export const ME_USDT_DECIMALS = 6;
export const ME_BRIDGE_FEE_USDT = 0.02; // ~0.0186 USDT observed live on ME Hub Mainnet
export const ME_GAS_FEE_UMEC = '10000'; // 0.01 MEC
export const ME_GAS_LIMIT = 500_000n;
export const ME_MIN_WITHDRAW_USDT = 1.1;

export type MeWithdrawStatus =
  | 'awaiting_me_deposit'
  | 'me_received'
  | 'bridging_to_bsc'
  | 'switch_paying'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface MeWithdrawOrder {
  reference: string;
  ownerKey?: string | null;
  memo: string;
  treasuryMeAddress: string;
  amountUsdt: number;
  bridgeFeeUsdt: number;
  netUsdt: number;
  estimatedNgn: number;
  rate: number;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  status: MeWithdrawStatus;
  meDepositTxHash: string | null;
  receivedUusdt: string | null;
  switchReference: string | null;
  switchDepositAddress: string | null;
  meBridgeTxHash: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeTreasuryConfig {
  configured: boolean;
  privateKey: Hex | null;
  compressedPubKey: Buffer | null;
  meAddress: string | null;
  evmAddress: string | null;
}

// ---------------------------------------------------------------------------
// Key & Cosmos Address Derivation (secp256k1 + ripemd160(sha256) -> bech32 me1)
// ---------------------------------------------------------------------------

export function getMeTreasuryConfig(): MeTreasuryConfig {
  const raw = (
    process.env.ME_TREASURY_PRIVATE_KEY ||
    process.env.BSC_BRIDGE_RELAYER_PRIVATE_KEY ||
    ''
  ).trim();
  if (!raw) {
    return {
      configured: false,
      privateKey: null,
      compressedPubKey: null,
      meAddress: null,
      evmAddress: null,
    };
  }
  const key = (raw.startsWith('0x') ? raw : `0x${raw}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    return {
      configured: false,
      privateKey: null,
      compressedPubKey: null,
      meAddress: null,
      evmAddress: null,
    };
  }
  const acct = privateKeyToAccount(key);
  const pubHex = acct.publicKey.slice(2); // 04 + 32B X + 32B Y
  const x = Buffer.from(pubHex.slice(2, 66), 'hex');
  const yLastByte = parseInt(pubHex.slice(128, 130), 16);
  const compressed = Buffer.concat([Buffer.from([yLastByte % 2 === 0 ? 0x02 : 0x03]), x]);
  const sha = crypto.createHash('sha256').update(compressed).digest();
  const hash20 = crypto.createHash('ripemd160').update(sha).digest();
  const meAddress = hexToMeBech32(`0x${hash20.toString('hex')}`);
  if (!meAddress) {
    return {
      configured: false,
      privateKey: null,
      compressedPubKey: null,
      meAddress: null,
      evmAddress: null,
    };
  }
  return {
    configured: true,
    privateKey: key,
    compressedPubKey: compressed,
    meAddress,
    evmAddress: acct.address,
  };
}

// ---------------------------------------------------------------------------
// Minimal Cosmos Protobuf Wire Encoder (Zero External Dependencies)
// ---------------------------------------------------------------------------

function encodeVarint(value: bigint | number): Buffer {
  let n = typeof value === 'bigint' ? value : BigInt(value);
  if (n < 0n) throw new Error('Negative varint not supported');
  const bytes: number[] = [];
  while (n >= 0x80n) {
    bytes.push(Number((n & 0x7fn) | 0x80n));
    n >>= 7n;
  }
  bytes.push(Number(n));
  return Buffer.from(bytes);
}

function encodeTag(fieldNumber: number, wireType: 0 | 2): Buffer {
  return encodeVarint((fieldNumber << 3) | wireType);
}

function encodeBytesField(fieldNumber: number, data: Buffer): Buffer {
  if (data.length === 0) return Buffer.alloc(0);
  return Buffer.concat([encodeTag(fieldNumber, 2), encodeVarint(data.length), data]);
}

function encodeStringField(fieldNumber: number, str: string): Buffer {
  if (!str) return Buffer.alloc(0);
  return encodeBytesField(fieldNumber, Buffer.from(str, 'utf8'));
}

function encodeUint64Field(fieldNumber: number, val: bigint | number): Buffer {
  const n = typeof val === 'bigint' ? val : BigInt(val);
  if (n === 0n) return Buffer.alloc(0);
  return Buffer.concat([encodeTag(fieldNumber, 0), encodeVarint(n)]);
}

function encodeCoin(denom: string, amount: string): Buffer {
  return Buffer.concat([encodeStringField(1, denom), encodeStringField(2, amount)]);
}

function encodeAny(typeUrl: string, value: Buffer): Buffer {
  return Buffer.concat([encodeStringField(1, typeUrl), encodeBytesField(2, value)]);
}

/**
 * Official `/metaearth.gravity.v1.MsgSendToExternal` from openmetaearth/me-hub tx.proto:
 *   string sender = 1;
 *   string dest = 2;
 *   cosmos.base.v1beta1.Coin amount = 3;
 *   cosmos.base.v1beta1.Coin bridge_fee = 4;
 *   string chain_name = 5;
 */
export function encodeMsgSendToExternal(params: {
  sender: string;
  dest: string;
  amountDenom: string;
  amountUnits: string;
  bridgeFeeDenom: string;
  bridgeFeeUnits: string;
  chainName: string;
}): Buffer {
  // ME Hub Gravity ValidateBasic strictly requires EIP-55 checksummed EVM dest addresses
  const checksumDest = getAddress(params.dest);
  const msgBytes = Buffer.concat([
    encodeStringField(1, params.sender),
    encodeStringField(2, checksumDest),
    encodeBytesField(3, encodeCoin(params.amountDenom, params.amountUnits)),
    encodeBytesField(4, encodeCoin(params.bridgeFeeDenom, params.bridgeFeeUnits)),
    encodeStringField(5, params.chainName),
  ]);
  return encodeAny('/metaearth.gravity.v1.MsgSendToExternal', msgBytes);
}

function encodePubKeyAny(compressedPubKey: Buffer): Buffer {
  // cosmos.crypto.secp256k1.PubKey { bytes key = 1; }
  return encodeAny(
    '/cosmos.crypto.secp256k1.PubKey',
    encodeBytesField(1, compressedPubKey)
  );
}

function encodeAuthInfo(params: {
  compressedPubKey: Buffer;
  sequence: bigint;
  feeDenom: string;
  feeAmount: string;
  gasLimit: bigint;
}): Buffer {
  // ModeInfo.Single { SignMode mode = 1; } -> SIGN_MODE_DIRECT = 1
  const modeInfoSingle = encodeUint64Field(1, 1);
  // ModeInfo { Single single = 1; }
  const modeInfo = encodeBytesField(1, modeInfoSingle);
  // SignerInfo { Any public_key = 1; ModeInfo mode_info = 2; uint64 sequence = 3; }
  const signerInfo = Buffer.concat([
    encodeBytesField(1, encodePubKeyAny(params.compressedPubKey)),
    encodeBytesField(2, modeInfo),
    encodeUint64Field(3, params.sequence),
  ]);
  // Fee { repeated Coin amount = 1; uint64 gas_limit = 2; }
  const fee = Buffer.concat([
    encodeBytesField(1, encodeCoin(params.feeDenom, params.feeAmount)),
    encodeUint64Field(2, params.gasLimit),
  ]);
  // AuthInfo { repeated SignerInfo signer_infos = 1; Fee fee = 2; }
  return Buffer.concat([encodeBytesField(1, signerInfo), encodeBytesField(2, fee)]);
}

function encodeTxBody(msgAny: Buffer, memo: string): Buffer {
  return Buffer.concat([encodeBytesField(1, msgAny), encodeStringField(2, memo)]);
}

function encodeSignDoc(params: {
  bodyBytes: Buffer;
  authInfoBytes: Buffer;
  chainId: string;
  accountNumber: bigint;
}): Buffer {
  return Buffer.concat([
    encodeBytesField(1, params.bodyBytes),
    encodeBytesField(2, params.authInfoBytes),
    encodeStringField(3, params.chainId),
    encodeUint64Field(4, params.accountNumber),
  ]);
}

function encodeTxRaw(bodyBytes: Buffer, authInfoBytes: Buffer, signature64: Buffer): Buffer {
  return Buffer.concat([
    encodeBytesField(1, bodyBytes),
    encodeBytesField(2, authInfoBytes),
    encodeBytesField(3, signature64),
  ]);
}

// ---------------------------------------------------------------------------
// IPv4-first HTTPS Client for ME Hub REST (https://hub-api.me-network.me)
// ---------------------------------------------------------------------------

function meHubRequest<T>(
  method: 'GET' | 'POST',
  apiPath: string,
  body?: Record<string, unknown>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const base = ME_MAINNET_HUB_REST.replace(/\/+$/, '');
    const parsed = new URL(`${base}${apiPath}`);
    const payload = body ? JSON.stringify(body) : undefined;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(payload
        ? {
            'Content-Type': 'application/json',
            'Content-Length': String(Buffer.byteLength(payload)),
          }
        : {}),
    };

    const req = https.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers,
        family: 4,
        timeout: 18_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: unknown = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = null;
          }
          const code = res.statusCode || 500;
          if (code < 200 || code >= 300) {
            const msg =
              (json as { message?: string } | null)?.message ||
              `ME Hub request failed (HTTP ${code}).`;
            reject(new Error(msg));
            return;
          }
          resolve(json as T);
        });
      }
    );

    req.on('timeout', () => req.destroy(new Error('ME Hub REST request timed out.')));
    req.on('error', (err) => reject(new Error(err.message || 'Could not reach ME Hub.')));
    if (payload) req.write(payload);
    req.end();
  });
}

export async function getMeAccountAuth(meAddress: string): Promise<{
  accountNumber: bigint;
  sequence: bigint;
}> {
  const res = await meHubRequest<{
    account?: {
      account_number?: string;
      sequence?: string;
      base_account?: { account_number?: string; sequence?: string };
    };
  }>('GET', `/cosmos/auth/v1beta1/accounts/${encodeURIComponent(meAddress)}`);

  const base = res.account?.base_account || res.account;
  return {
    accountNumber: BigInt(base?.account_number || '0'),
    sequence: BigInt(base?.sequence || '0'),
  };
}

export async function getMeTreasuryBalances(meAddress: string): Promise<{
  mec: number;
  usdt: number;
}> {
  try {
    const res = await meHubRequest<{
      balances?: Array<{ denom: string; amount: string }>;
    }>('GET', `/cosmos/bank/v1beta1/balances/${encodeURIComponent(meAddress)}`);
    let mec = 0;
    let usdt = 0;
    for (const b of res.balances || []) {
      if (b.denom === 'umec') mec = Number(b.amount) / 1e8;
      if (b.denom === 'uusdt') usdt = Number(b.amount) / 1e6;
    }
    return { mec, usdt };
  } catch {
    return { mec: 0, usdt: 0 };
  }
}

export function toMicroUnits(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Amount must be a positive number.');
  }
  const units = Math.round(amount * 1e6);
  if (units <= 0) {
    throw new Error('Amount is too small.');
  }
  return String(units);
}

let treasuryQueue: Promise<unknown> = Promise.resolve();

export function withTreasuryLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = treasuryQueue.then(fn, fn);
  treasuryQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export async function buildSignedSendToExternalTx(params: {
  destBscAddress: string;
  netUsdt: number;
  bridgeFeeUsdt?: number;
  memo?: string;
}): Promise<{ txBytesBase64: string; sender: string }> {
  const cfg = getMeTreasuryConfig();
  if (!cfg.configured || !cfg.privateKey || !cfg.compressedPubKey || !cfg.meAddress) {
    throw new Error('ME Network treasury key is not configured.');
  }

  const bridgeFee = params.bridgeFeeUsdt ?? ME_BRIDGE_FEE_USDT;
  const amountUnits = toMicroUnits(params.netUsdt);
  const feeUnits = toMicroUnits(bridgeFee);

  const { accountNumber, sequence } = await getMeAccountAuth(cfg.meAddress);
  const msgAny = encodeMsgSendToExternal({
    sender: cfg.meAddress,
    dest: params.destBscAddress,
    amountDenom: 'uusdt',
    amountUnits,
    bridgeFeeDenom: 'uusdt',
    bridgeFeeUnits: feeUnits,
    chainName: 'bsc',
  });
  const bodyBytes = encodeTxBody(msgAny, params.memo || 'TekPay ME->BSC Cashout');
  const authInfoBytes = encodeAuthInfo({
    compressedPubKey: cfg.compressedPubKey,
    sequence,
    feeDenom: 'umec',
    feeAmount: ME_GAS_FEE_UMEC,
    gasLimit: ME_GAS_LIMIT,
  });
  const signDocBytes = encodeSignDoc({
    bodyBytes,
    authInfoBytes,
    chainId: ME_COSMOS_CHAIN_ID,
    accountNumber,
  });

  const digestHex = `0x${crypto.createHash('sha256').update(signDocBytes).digest('hex')}` as Hex;
  const sig = await sign({ hash: digestHex, privateKey: cfg.privateKey });
  const rBuf = Buffer.from(sig.r.slice(2).padStart(64, '0'), 'hex');
  const sBuf = Buffer.from(sig.s.slice(2).padStart(64, '0'), 'hex');
  const sig64 = Buffer.concat([rBuf, sBuf]);

  const txRaw = encodeTxRaw(bodyBytes, authInfoBytes, sig64);
  return {
    txBytesBase64: txRaw.toString('base64'),
    sender: cfg.meAddress,
  };
}

export function encodeMsgBankSend(params: {
  fromAddress: string;
  toAddress: string;
  denom: string;
  amountUnits: string;
}): Buffer {
  // Official /cosmos.bank.v1beta1.MsgSend:
  //   string from_address = 1;
  //   string to_address = 2;
  //   repeated cosmos.base.v1beta1.Coin amount = 3;
  const msgBytes = Buffer.concat([
    encodeStringField(1, params.fromAddress),
    encodeStringField(2, params.toAddress),
    encodeBytesField(3, encodeCoin(params.denom, params.amountUnits)),
  ]);
  return encodeAny('/cosmos.bank.v1beta1.MsgSend', msgBytes);
}

export function deriveMeKeyMaterial(privateKey: Hex): {
  privateKey: Hex;
  compressedPubKey: Buffer;
  meAddress: string;
  evmAddress: string;
} {
  const acct = privateKeyToAccount(privateKey);
  const pubHex = acct.publicKey.slice(2); // 04 + 32B X + 32B Y
  const x = Buffer.from(pubHex.slice(2, 66), 'hex');
  const yLastByte = parseInt(pubHex.slice(128, 130), 16);
  const compressedPubKey = Buffer.concat([
    Buffer.from([yLastByte % 2 === 0 ? 0x02 : 0x03]),
    x,
  ]);
  const sha = crypto.createHash('sha256').update(compressedPubKey).digest();
  const hash20 = crypto.createHash('ripemd160').update(sha).digest();
  const meAddress = hexToMeBech32(`0x${hash20.toString('hex')}`);
  if (!meAddress) {
    throw new Error('Failed to derive ME Network bech32 address.');
  }
  return {
    privateKey,
    compressedPubKey,
    meAddress,
    evmAddress: acct.address,
  };
}

export async function signAndBroadcastCosmosMsg(params: {
  privateKey: Hex;
  msgAny: Buffer;
  memo?: string;
  feeUmec?: string;
  gasLimit?: bigint;
}): Promise<{ txHash: string; sender: string }> {
  const material = deriveMeKeyMaterial(params.privateKey);
  const { accountNumber, sequence } = await getMeAccountAuth(material.meAddress);
  const bodyBytes = encodeTxBody(params.msgAny, params.memo || 'TekPay ME Network');
  const authInfoBytes = encodeAuthInfo({
    compressedPubKey: material.compressedPubKey,
    sequence,
    feeDenom: 'umec',
    feeAmount: params.feeUmec || ME_GAS_FEE_UMEC,
    gasLimit: params.gasLimit || ME_GAS_LIMIT,
  });
  const signDocBytes = encodeSignDoc({
    bodyBytes,
    authInfoBytes,
    chainId: ME_COSMOS_CHAIN_ID,
    accountNumber,
  });
  const digestHex = `0x${crypto.createHash('sha256').update(signDocBytes).digest('hex')}` as Hex;
  const sig = await sign({ hash: digestHex, privateKey: material.privateKey });
  const rBuf = Buffer.from(sig.r.slice(2).padStart(64, '0'), 'hex');
  const sBuf = Buffer.from(sig.s.slice(2).padStart(64, '0'), 'hex');
  const sig64 = Buffer.concat([rBuf, sBuf]);
  const txRaw = encodeTxRaw(bodyBytes, authInfoBytes, sig64);

  const res = await meHubRequest<{
    tx_response?: { code?: number; txhash?: string; raw_log?: string };
  }>('POST', '/cosmos/tx/v1beta1/txs', {
    tx_bytes: txRaw.toString('base64'),
    mode: 'BROADCAST_MODE_SYNC',
  });
  const txResp = res.tx_response;
  if (!txResp?.txhash) {
    throw new Error('ME Hub did not return a transaction hash.');
  }
  if (txResp.code && txResp.code !== 0) {
    throw new Error(txResp.raw_log || `ME Hub rejected transaction (code ${txResp.code}).`);
  }
  return { txHash: txResp.txhash, sender: material.meAddress };
}

export async function broadcastSignedCosmosTxBytes(
  txBytesBase64: string
): Promise<{ txHash: string }> {
  const res = await meHubRequest<{
    tx_response?: { code?: number; txhash?: string; raw_log?: string };
  }>('POST', '/cosmos/tx/v1beta1/txs', {
    tx_bytes: txBytesBase64,
    mode: 'BROADCAST_MODE_SYNC',
  });
  const txResp = res.tx_response;
  if (!txResp?.txhash) {
    throw new Error('ME Hub did not return a transaction hash.');
  }
  if (txResp.code && txResp.code !== 0) {
    throw new Error(txResp.raw_log || `ME Hub rejected transaction (code ${txResp.code}).`);
  }
  return { txHash: txResp.txhash };
}

export async function broadcastMeSendToExternal(params: {
  destBscAddress: string;
  netUsdt: number;
  bridgeFeeUsdt?: number;
  memo?: string;
}): Promise<{ txHash: string }> {
  return withTreasuryLock(async () => {
    const { txBytesBase64 } = await buildSignedSendToExternalTx(params);
    const res = await meHubRequest<{
      tx_response?: { code?: number; txhash?: string; raw_log?: string };
    }>('POST', '/cosmos/tx/v1beta1/txs', {
      tx_bytes: txBytesBase64,
      mode: 'BROADCAST_MODE_SYNC',
    });
    const txResp = res.tx_response;
    if (!txResp?.txhash) {
      throw new Error('ME Hub did not return a transaction hash.');
    }
    if (txResp.code && txResp.code !== 0) {
      throw new Error(txResp.raw_log || `ME Hub rejected bridge tx (code ${txResp.code}).`);
    }
    return { txHash: txResp.txhash };
  });
}

// ---------------------------------------------------------------------------
// Incoming ME Network `uusdt` Deposit Matcher
// ---------------------------------------------------------------------------

export async function findMatchingMeUsdtDeposit(params: {
  treasuryMeAddress: string;
  memo: string;
  minUsdt: number;
}): Promise<{ txHash: string; amountUusdt: string; amountUsdt: number } | null> {
  const query = `events=${encodeURIComponent(`transfer.recipient='${params.treasuryMeAddress}'`)}&pagination.limit=20&order_by=ORDER_BY_DESC`;
  const res = await meHubRequest<{
    txs?: Array<{
      body?: {
        memo?: string;
        messages?: Array<{
          '@type'?: string;
          to_address?: string;
          amount?: Array<{ denom?: string; amount?: string }>;
        }>;
      };
    }>;
    tx_responses?: Array<{ txhash?: string; code?: number }>;
  }>('GET', `/cosmos/tx/v1beta1/txs?${query}`);

  const txs = res.txs || [];
  const responses = res.tx_responses || [];
  const targetMemo = params.memo.trim().toUpperCase();
  const minUnits = BigInt(Math.round(params.minUsdt * 1e6 * 0.995)); // allow 0.5% tolerance

  // Prevent deposit replay: never match a txHash already claimed by another order
  const existingOrders = loadOrders();
  const claimedHashes = new Set<string>();
  for (const ord of existingOrders.values()) {
    if (ord.meDepositTxHash) claimedHashes.add(ord.meDepositTxHash.toUpperCase());
  }

  for (let i = 0; i < txs.length; i++) {
    const resp = responses[i];
    if (!resp?.txhash || (resp.code && resp.code !== 0)) continue;
    if (claimedHashes.has(resp.txhash.toUpperCase())) continue;
    const body = txs[i]?.body;
    const memo = String(body?.memo || '').trim().toUpperCase();
    if (!memo.includes(targetMemo)) continue;

    for (const msg of body?.messages || []) {
      if (msg.to_address !== params.treasuryMeAddress) continue;
      for (const coin of msg.amount || []) {
        if (coin.denom === 'uusdt' && coin.amount) {
          const units = BigInt(coin.amount);
          if (units >= minUnits) {
            return {
              txHash: resp.txhash,
              amountUusdt: coin.amount,
              amountUsdt: Number(units) / 1e6,
            };
          }
        }
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Persisted ME Withdraw Order Store + Idempotent Settlement Orchestrator
// ---------------------------------------------------------------------------

const ORDERS_FILE = path.join(getTekPayDataDir(), 'me-withdraw-orders.json');
const inflightRefs = new Map<string, Promise<MeWithdrawOrder>>();

function loadOrders(): Map<string, MeWithdrawOrder> {
  const map = new Map<string, MeWithdrawOrder>();
  try {
    if (!fs.existsSync(ORDERS_FILE)) return map;
    const parsed = JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8'));
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item?.reference) map.set(item.reference, item as MeWithdrawOrder);
      }
    }
  } catch {
    // Start clean on unreadable file
  }
  return map;
}

function saveOrders(map: Map<string, MeWithdrawOrder>) {
  fs.mkdirSync(path.dirname(ORDERS_FILE), { recursive: true });
  const tmp = `${ORDERS_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify([...map.values()].slice(-200), null, 2), 'utf8');
  fs.renameSync(tmp, ORDERS_FILE);
}

export function getMeWithdrawOrder(reference: string): MeWithdrawOrder | null {
  return loadOrders().get(reference) || null;
}

export function listAllMeWithdrawOrders(): MeWithdrawOrder[] {
  return [...loadOrders().values()].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
}

export function saveMeWithdrawOrder(order: MeWithdrawOrder): MeWithdrawOrder {
  const map = loadOrders();
  map.set(order.reference, order);
  saveOrders(map);
  return order;
}

export function patchMeWithdrawOrder(
  reference: string,
  updater: (current: MeWithdrawOrder) => MeWithdrawOrder
): MeWithdrawOrder | null {
  const map = loadOrders();
  const cur = map.get(reference);
  if (!cur) return null;
  const next = updater(cur);
  map.set(reference, next);
  saveOrders(map);
  return next;
}

export async function progressMeWithdrawOrder(reference: string): Promise<MeWithdrawOrder | null> {
  const existing = getMeWithdrawOrder(reference);
  if (!existing) return null;
  if (
    existing.status === 'completed' ||
    existing.status === 'cancelled' ||
    existing.status === 'failed'
  ) {
    return existing;
  }

  const active = inflightRefs.get(reference);
  if (active) return active;

  const job = (async (): Promise<MeWithdrawOrder> => {
    let order = getMeWithdrawOrder(reference) || existing;

    // Stage 1: Watch ME Hub for matching incoming `uusdt` transfer with unique memo
    if (order.status === 'awaiting_me_deposit') {
      const match = await findMatchingMeUsdtDeposit({
        treasuryMeAddress: order.treasuryMeAddress,
        memo: order.memo,
        minUsdt: order.amountUsdt,
      }).catch(() => null);

      if (!match) return order;

      order =
        patchMeWithdrawOrder(reference, (cur) => ({
          ...cur,
          status: 'me_received',
          meDepositTxHash: match.txHash,
          receivedUusdt: match.amountUusdt,
          updatedAt: new Date().toISOString(),
        })) || order;
    }

    // Stage 2: Initiate Switch NGN offramp + broadcast ME -> BSC MsgSendToExternal
    if (order.status === 'me_received' && !order.meBridgeTxHash) {
      try {
        let switchRef = order.switchReference;
        let switchDepositAddr = order.switchDepositAddress;

        if (!switchRef || !switchDepositAddr) {
          const treasury = getMeTreasuryConfig();
          if (!treasury.evmAddress) {
            throw new Error('ME treasury EVM refund address is not configured.');
          }
          switchRef = crypto.randomUUID();
          const off = await initiateSwitchOfframp({
            reference: switchRef,
            amountUsdt: Number(order.netUsdt.toFixed(4)),
            bankCode: order.bankCode,
            accountNumber: order.accountNumber,
            accountName: order.accountName,
            refundAddress: treasury.evmAddress,
            callbackUrl: getCanonicalSwitchCallbackUrl(),
          });
          if (!off.depositAddress) {
            throw new Error('Switch did not return a BSC settlement address.');
          }
          switchDepositAddr = off.depositAddress;
          order =
            patchMeWithdrawOrder(reference, (cur) => ({
              ...cur,
              switchReference: switchRef,
              switchDepositAddress: switchDepositAddr,
              status: 'bridging_to_bsc',
              updatedAt: new Date().toISOString(),
            })) || order;
        }

        const { txHash } = await broadcastMeSendToExternal({
          destBscAddress: switchDepositAddr,
          netUsdt: order.netUsdt,
          bridgeFeeUsdt: order.bridgeFeeUsdt,
          memo: `TekPay ${order.memo}`,
        });

        order =
          patchMeWithdrawOrder(reference, (cur) => ({
            ...cur,
            meBridgeTxHash: txHash,
            status: 'switch_paying',
            error: null,
            updatedAt: new Date().toISOString(),
          })) || order;
      } catch (err) {
        order =
          patchMeWithdrawOrder(reference, (cur) => ({
            ...cur,
            error:
              err instanceof Error
                ? err.message
                : 'Could not broadcast ME -> BSC bridge transaction.',
            updatedAt: new Date().toISOString(),
          })) || order;
        return order;
      }
    }

    // Stage 3: Poll Switch NGN payout status until delivered to user's Nigerian bank
    if (order.status === 'switch_paying' && order.switchReference) {
      try {
        const st = await getSwitchPaymentStatus(order.switchReference);
        if (st.normalized === 'completed') {
          order =
            patchMeWithdrawOrder(reference, (cur) => ({
              ...cur,
              status: 'completed',
              error: null,
              updatedAt: new Date().toISOString(),
            })) || order;
        } else if (st.normalized === 'failed' || st.normalized === 'expired') {
          order =
            patchMeWithdrawOrder(reference, (cur) => ({
              ...cur,
              status: 'failed',
              error: 'Bank payout could not be completed. Contact support with your reference.',
              updatedAt: new Date().toISOString(),
            })) || order;
        }
      } catch {
        // Retry on next poll
      }
    }

    return order;
  })().finally(() => {
    inflightRefs.delete(reference);
  });

  inflightRefs.set(reference, job);
  return job;
}
