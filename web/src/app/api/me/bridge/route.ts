import crypto from 'node:crypto';
import https from 'node:https';
import { NextRequest, NextResponse } from 'next/server';
import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  isAddress,
  type Address,
  type Hex,
} from 'viem';
import { ME_MAINNET_HUB_REST } from '@/lib/me-network';
import {
  BEP20_ABI,
  BSC_BRIDGE_TOKENS,
  BSC_MAINNET_CHAIN_ID,
  BSC_MAINNET_RPC_URLS,
  floorUnitsString,
  hexToMeBech32,
  ME_BSC_BRIDGE_ABI,
  ME_BSC_BRIDGE_CONTRACT,
  ME_TRON_BRIDGE_CONTRACT,
  TRON_BRIDGE_TOKENS,
  TRON_GRID_API_URL,
} from '@/lib/me-bridge';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_RESPONSE_BYTES = 256 * 1024;
const HEX_UINT_RE = /^0x[0-9a-fA-F]+$/;
const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/**
 * Strictly decodes and verifies a TRON Base58Check address (`T...` -> 42-char `41...` hex).
 */
function decodeTronBase58ToHex41(addr: string): string | null {
  const trimmed = addr.trim();
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmed)) return null;
  let num = 0n;
  for (const ch of trimmed) {
    const idx = BASE58_ALPHABET.indexOf(ch);
    if (idx === -1) return null;
    num = num * 58n + BigInt(idx);
  }
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.push(Number(num & 0xffn));
    num >>= 8n;
  }
  bytes.reverse();
  for (const ch of trimmed) {
    if (ch === '1') bytes.unshift(0);
    else break;
  }
  if (bytes.length !== 25) return null;
  const payload = Buffer.from(bytes.slice(0, 21));
  const checksum = Buffer.from(bytes.slice(21));
  if (payload[0] !== 0x41) return null;
  const h1 = crypto.createHash('sha256').update(payload).digest();
  const h2 = crypto.createHash('sha256').update(h1).digest();
  if (!h2.subarray(0, 4).equals(checksum)) return null;
  return payload.toString('hex');
}

export interface BridgePoolTelemetry {
  contractAddress: string;
  tronContractAddress: string;
  bscChainId: number;
  bscPool: {
    usdt: number | null;
    usdc: number | null;
  };
  tronPool: {
    usdt: number | null;
    usdc: number | null;
  };
  lastObservedBscBlock: number | null;
  lastObservedEventNonce: number | null;
  bscContractEventNonce: number | null;
  nonceLag: number | null;
  activeRelayers: number;
  relayerHealthy: boolean;
  tronLastObservedEventNonce: number | null;
  tronContractEventNonce: number | null;
  tronNonceLag: number | null;
  tronActiveRelayers: number;
  tronRelayerHealthy: boolean;
  live: boolean;
  source: 'me-hub+bsc-rpc' | 'bsc-rpc' | 'me-hub' | 'unavailable';
  fetchedAtIso: string;
}

export interface BridgeWalletBalances {
  wallet: string;
  meAddress: string | null;
  bsc: {
    usdt: string | null;
    usdc: string | null;
    usdtMax: string | null;
    usdcMax: string | null;
    bnb: string | null;
  };
  meMainnet: {
    usdt: string | null;
    usdc: string | null;
    mec: string | null;
  };
  degraded: {
    bscRpc: boolean;
    meHub: boolean;
  };
}

export interface TronWalletBalances {
  address: string;
  usdt: string | null;
  usdc: string | null;
  usdtMax: string | null;
  usdcMax: string | null;
  trx: string | null;
  degraded: boolean;
}

let cachedPool: { data: BridgePoolTelemetry; expiresAt: number } | null = null;
let inflightPoolPromise: Promise<BridgePoolTelemetry> | null = null;

const walletCache = new Map<
  string,
  { data: BridgeWalletBalances; expiresAt: number }
>();
const tronWalletCache = new Map<
  string,
  { data: TronWalletBalances; expiresAt: number }
>();
const MAX_WALLET_CACHE = 200;

const ipRateMap = new Map<string, { count: number; resetAt: number }>();
const MAX_RATE_BUCKETS = 500;

function checkRateLimit(req: NextRequest): boolean {
  const now = Date.now();
  const forwarded = req.headers.get('x-forwarded-for') || '';
  const ip =
    forwarded.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip')?.trim() ||
    'local';
  const entry = ipRateMap.get(ip);
  if (!entry || now >= entry.resetAt) {
    if (ipRateMap.size >= MAX_RATE_BUCKETS) {
      const oldestKey = ipRateMap.keys().next().value;
      if (oldestKey) ipRateMap.delete(oldestKey);
    }
    ipRateMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 40) return false;
  entry.count += 1;
  return true;
}

/**
 * IPv4-first HTTPS JSON helper (`family: 4`).
 * Avoids Node/undici Happy-Eyeballs IPv6 stalls against Cloudflare/AWS endpoints.
 */
function httpsJsonRequest<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST';
    body?: string;
    timeoutMs?: number;
    extraHeaders?: Record<string, string>;
  } = {}
): Promise<T | null> {
  const { method = 'GET', body, timeoutMs = 6000, extraHeaders } = options;

  return new Promise((resolve) => {
    let settled = false;
    const done = (val: T | null) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'TekPay/1.0',
      ...(extraHeaders || {}),
    };
    if (body) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(body));
    }

    const req = https.request(
      url,
      {
        method,
        family: 4,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          done(null);
          return;
        }
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            req.destroy();
            done(null);
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
            done(parsed);
          } catch {
            done(null);
          }
        });
        res.on('error', () => done(null));
      }
    );

    req.on('timeout', () => {
      req.destroy();
      done(null);
    });
    req.on('error', () => done(null));

    if (body) req.write(body);
    req.end();
  });
}

async function bscRpcCall<T = Hex>(
  method: string,
  params: unknown[],
  timeoutMs = 3500
): Promise<T | null> {
  const payload = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
  for (const rpcUrl of BSC_MAINNET_RPC_URLS) {
    const res = await httpsJsonRequest<{ result?: T; error?: unknown }>(rpcUrl, {
      method: 'POST',
      body: payload,
      timeoutMs,
    });
    if (res && res.result !== undefined && !res.error) {
      return res.result;
    }
  }
  return null;
}

async function bscEthCallUint256(to: Address, data: Hex): Promise<bigint | null> {
  const hex = await bscRpcCall<Hex>('eth_call', [{ to, data }, 'latest']);
  if (!hex || !HEX_UINT_RE.test(hex)) return null;
  try {
    return BigInt(hex);
  } catch {
    return null;
  }
}

async function bscReadBalanceOf(token: Address, account: Address): Promise<bigint | null> {
  const data = encodeFunctionData({
    abi: BEP20_ABI,
    functionName: 'balanceOf',
    args: [account],
  });
  return bscEthCallUint256(token, data);
}

async function bscReadNativeBalance(account: Address): Promise<bigint | null> {
  const hex = await bscRpcCall<Hex>('eth_getBalance', [account, 'latest']);
  if (!hex || !HEX_UINT_RE.test(hex)) return null;
  try {
    return BigInt(hex);
  } catch {
    return null;
  }
}

async function fetchBridgePoolTelemetryFresh(): Promise<BridgePoolTelemetry> {
  const base = ME_MAINNET_HUB_REST.replace(/\/$/, '');
  const nonceCallData = encodeFunctionData({
    abi: ME_BSC_BRIDGE_ABI,
    functionName: 'state_lastEventNonce',
  });

  const [
    bscTokens,
    tronTokens,
    bscHeight,
    bscRelayers,
    tronHeight,
    tronRelayers,
    rpcBridgeUsdt,
    rpcBridgeUsdc,
    rpcNonceRaw,
    rpcBlockHex,
  ] = await Promise.all([
    httpsJsonRequest<{
      bridge_tokens?: Array<{ symbol?: string; denom?: string; supply?: string }>;
    }>(`${base}/gravity/v1/bridge_tokens?chain_name=bsc`, { timeoutMs: 6500 }),
    httpsJsonRequest<{
      bridge_tokens?: Array<{ symbol?: string; denom?: string; supply?: string }>;
    }>(`${base}/gravity/v1/bridge_tokens?chain_name=tron`, { timeoutMs: 6500 }),
    httpsJsonRequest<{
      external_block_height?: string;
      last_observed_event_nonce?: string;
    }>(`${base}/gravity/v1/last_observed_block_height?chain_name=bsc`, {
      timeoutMs: 6500,
    }),
    httpsJsonRequest<{
      relayer_set?: { members?: Array<{ power?: string }> };
    }>(`${base}/gravity/v1/current_relayer_set?chain_name=bsc`, {
      timeoutMs: 6500,
    }),
    httpsJsonRequest<{
      external_block_height?: string;
      last_observed_event_nonce?: string;
    }>(`${base}/gravity/v1/last_observed_block_height?chain_name=tron`, {
      timeoutMs: 6500,
    }),
    httpsJsonRequest<{
      relayer_set?: { members?: Array<{ power?: string }> };
    }>(`${base}/gravity/v1/current_relayer_set?chain_name=tron`, {
      timeoutMs: 6500,
    }),
    bscReadBalanceOf(BSC_BRIDGE_TOKENS.USDT.address, ME_BSC_BRIDGE_CONTRACT),
    bscReadBalanceOf(BSC_BRIDGE_TOKENS.USDC.address, ME_BSC_BRIDGE_CONTRACT),
    bscRpcCall<Hex>(
      'eth_call',
      [{ to: ME_BSC_BRIDGE_CONTRACT, data: nonceCallData }, 'latest']
    ),
    bscRpcCall<Hex>('eth_blockNumber', []),
  ]);

  const parseSupply6 = (
    list: Array<{ symbol?: string; denom?: string; supply?: string }> | undefined,
    symbol: string
  ): number | null => {
    const row = (list || []).find(
      (t) =>
        (t.symbol || '').toUpperCase() === symbol.toUpperCase() ||
        (t.denom || '').toLowerCase() === `u${symbol.toLowerCase()}`
    );
    if (!row?.supply || !/^\d+$/.test(row.supply)) return null;
    const floored = Number(floorUnitsString(BigInt(row.supply), 6, 2));
    return Number.isFinite(floored) ? floored : null;
  };

  let rpcEventNonce: number | null = null;
  if (rpcNonceRaw && HEX_UINT_RE.test(rpcNonceRaw)) {
    try {
      const decoded = decodeFunctionResult({
        abi: ME_BSC_BRIDGE_ABI,
        functionName: 'state_lastEventNonce',
        data: rpcNonceRaw,
      });
      rpcEventNonce = Number(decoded);
    } catch {
      rpcEventNonce = null;
    }
  }

  let rpcBlockNum: number | null = null;
  if (rpcBlockHex && HEX_UINT_RE.test(rpcBlockHex)) {
    try {
      rpcBlockNum = Number(BigInt(rpcBlockHex));
    } catch {
      rpcBlockNum = null;
    }
  }

  const hubEventNonce =
    bscHeight?.last_observed_event_nonce &&
    /^\d+$/.test(bscHeight.last_observed_event_nonce)
      ? Number(bscHeight.last_observed_event_nonce)
      : null;

  const tronHubNonce =
    tronHeight?.last_observed_event_nonce &&
    /^\d+$/.test(tronHeight.last_observed_event_nonce)
      ? Number(tronHeight.last_observed_event_nonce)
      : null;

  const hubUsdt = parseSupply6(bscTokens?.bridge_tokens, 'USDT');
  const hubUsdc = parseSupply6(bscTokens?.bridge_tokens, 'USDC');
  const rpcUsdt =
    rpcBridgeUsdt !== null ? Number(floorUnitsString(rpcBridgeUsdt, 18, 2)) : null;
  const rpcUsdc =
    rpcBridgeUsdc !== null ? Number(floorUnitsString(rpcBridgeUsdc, 18, 2)) : null;

  const hasHub = Boolean(bscTokens?.bridge_tokens?.length || hubEventNonce !== null);
  const hasRpc = rpcUsdt !== null || rpcUsdc !== null || rpcEventNonce !== null;
  const prev = cachedPool?.data;

  const bscRelayersKnown = Boolean(
    bscRelayers?.relayer_set && Array.isArray(bscRelayers.relayer_set.members)
  );
  const tronRelayersKnown = Boolean(
    tronRelayers?.relayer_set && Array.isArray(tronRelayers.relayer_set.members)
  );

  const activeRelayers = bscRelayersKnown
    ? bscRelayers!.relayer_set!.members!.length
    : (prev?.activeRelayers ?? 0);
  const tronActiveRelayers = tronRelayersKnown
    ? tronRelayers!.relayer_set!.members!.length
    : (prev?.tronActiveRelayers ?? 0);

  const nonceLag =
    rpcEventNonce !== null && hubEventNonce !== null
      ? Math.max(0, rpcEventNonce - hubEventNonce)
      : null;

  // Only flag unhealthy when relayers genuinely report 0 members or lag > 10 events —
  // never trigger a false-positive warning on a transient hub-api timeout.
  const relayerHealthy =
    (!bscRelayersKnown || activeRelayers > 0) &&
    (nonceLag === null || nonceLag <= 10);
  const tronRelayerHealthy = !tronRelayersKnown || tronActiveRelayers > 0;

  const source: BridgePoolTelemetry['source'] =
    hasHub && hasRpc
      ? 'me-hub+bsc-rpc'
      : hasHub
        ? 'me-hub'
        : hasRpc
          ? 'bsc-rpc'
          : 'unavailable';

  const data: BridgePoolTelemetry = {
    contractAddress: ME_BSC_BRIDGE_CONTRACT,
    tronContractAddress: ME_TRON_BRIDGE_CONTRACT,
    bscChainId: BSC_MAINNET_CHAIN_ID,
    bscPool: {
      usdt: hubUsdt ?? rpcUsdt,
      usdc: hubUsdc ?? rpcUsdc,
    },
    tronPool: {
      usdt: parseSupply6(tronTokens?.bridge_tokens, 'USDT'),
      usdc: parseSupply6(tronTokens?.bridge_tokens, 'USDC'),
    },
    lastObservedBscBlock:
      bscHeight?.external_block_height && /^\d+$/.test(bscHeight.external_block_height)
        ? Number(bscHeight.external_block_height)
        : rpcBlockNum,
    lastObservedEventNonce: hubEventNonce ?? rpcEventNonce,
    bscContractEventNonce: rpcEventNonce,
    nonceLag,
    activeRelayers,
    relayerHealthy,
    tronLastObservedEventNonce: tronHubNonce,
    tronContractEventNonce: null,
    tronNonceLag: null,
    tronActiveRelayers,
    tronRelayerHealthy,
    live: hasHub || hasRpc,
    source,
    fetchedAtIso: new Date().toISOString(),
  };

  cachedPool = {
    data,
    expiresAt: Date.now() + (data.live ? 30_000 : 5_000),
  };
  return data;
}

async function getBridgePoolTelemetry(): Promise<BridgePoolTelemetry> {
  if (cachedPool && Date.now() < cachedPool.expiresAt) {
    return cachedPool.data;
  }
  if (!inflightPoolPromise) {
    inflightPoolPromise = fetchBridgePoolTelemetryFresh().finally(() => {
      inflightPoolPromise = null;
    });
  }
  return inflightPoolPromise;
}

async function getWalletBridgeBalances(wallet: Address): Promise<BridgeWalletBalances> {
  const key = wallet.toLowerCase();
  const cached = walletCache.get(key);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const meAddress = hexToMeBech32(wallet);
  const [bscUsdt, bscUsdc, bscBnb, meMainnetBal] = await Promise.all([
    bscReadBalanceOf(BSC_BRIDGE_TOKENS.USDT.address, wallet),
    bscReadBalanceOf(BSC_BRIDGE_TOKENS.USDC.address, wallet),
    bscReadNativeBalance(wallet),
    meAddress
      ? httpsJsonRequest<{
          balances?: Array<{ denom: string; amount: string }>;
        }>(
          `${ME_MAINNET_HUB_REST.replace(/\/$/, '')}/cosmos/bank/v1beta1/balances/${encodeURIComponent(meAddress)}`,
          { timeoutMs: 8500 }
        ).then((first) =>
          first !== null
            ? first
            : httpsJsonRequest<{
                balances?: Array<{ denom: string; amount: string }>;
              }>(
                `${ME_MAINNET_HUB_REST.replace(/\/$/, '')}/cosmos/bank/v1beta1/balances/${encodeURIComponent(meAddress)}`,
                { timeoutMs: 8500 }
              )
        )
      : Promise.resolve(null),
  ]);

  const meHubOk = Boolean(meMainnetBal && Array.isArray(meMainnetBal.balances));
  const findMeCoin = (denom: string, exp: number, dp: number): string | null => {
    if (!meHubOk) return null;
    const entry = (meMainnetBal?.balances || []).find((b) => b.denom === denom);
    if (!entry || !/^\d+$/.test(entry.amount)) {
      return `0.${'0'.repeat(dp)}`;
    }
    return floorUnitsString(BigInt(entry.amount), exp, dp);
  };

  const bscRpcDegraded = bscUsdt === null || bscUsdc === null || bscBnb === null;

  const data: BridgeWalletBalances = {
    wallet,
    meAddress,
    bsc: {
      usdt: bscUsdt !== null ? floorUnitsString(bscUsdt, 18, 2) : null,
      usdc: bscUsdc !== null ? floorUnitsString(bscUsdc, 18, 2) : null,
      usdtMax:
        bscUsdt !== null
          ? floorUnitsString(bscUsdt, 18, 6).replace(/\.?0+$/, '') || '0'
          : null,
      usdcMax:
        bscUsdc !== null
          ? floorUnitsString(bscUsdc, 18, 6).replace(/\.?0+$/, '') || '0'
          : null,
      bnb: bscBnb !== null ? floorUnitsString(bscBnb, 18, 4) : null,
    },
    meMainnet: {
      usdt: findMeCoin('uusdt', 6, 2),
      usdc: findMeCoin('uusdc', 6, 2),
      mec: findMeCoin('umec', 8, 4),
    },
    degraded: {
      bscRpc: bscRpcDegraded,
      meHub: !meHubOk,
    },
  };

  if (walletCache.size >= MAX_WALLET_CACHE) {
    const oldestKey = walletCache.keys().next().value;
    if (oldestKey) walletCache.delete(oldestKey);
  }
  walletCache.set(key, {
    data,
    expiresAt: Date.now() + (bscRpcDegraded || !meHubOk ? 3_000 : 10_000),
  });
  return data;
}

async function getTronWalletBalances(
  address: string
): Promise<TronWalletBalances> {
  const cached = tronWalletCache.get(address);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  // Single TronGrid REST call returns TRX balance + all TRC-20 balances.
  // Retry once after 1.1s if TronGrid's public 1-req/s burst limit throttles a concurrent pool check.
  const acctUrl = `${TRON_GRID_API_URL}/v1/accounts/${encodeURIComponent(address)}`;
  const extraHeaders: Record<string, string> | undefined =
    process.env.TRON_PRO_API_KEY
      ? { 'TRON-PRO-API-KEY': process.env.TRON_PRO_API_KEY }
      : undefined;
  type TronAcctResp = {
    success?: boolean;
    data?: Array<{
      balance?: number;
      trc20?: Array<Record<string, string>>;
    }>;
  };
  let res = await httpsJsonRequest<TronAcctResp>(acctUrl, {
    timeoutMs: 5000,
    extraHeaders,
  });
  if (!res || !Array.isArray(res.data)) {
    await new Promise((r) => setTimeout(r, 1100));
    res = await httpsJsonRequest<TronAcctResp>(acctUrl, {
      timeoutMs: 5000,
      extraHeaders,
    });
  }

  if (!res || !Array.isArray(res.data)) {
    const failed: TronWalletBalances = {
      address,
      usdt: null,
      usdc: null,
      usdtMax: null,
      usdcMax: null,
      trx: null,
      degraded: true,
    };
    return failed;
  }

  const acct = res.data[0];
  const trxSun = BigInt(Math.max(0, Math.trunc(Number(acct?.balance || 0))));
  const findTrc20 = (contractAddr: string): bigint => {
    for (const entry of acct?.trc20 || []) {
      const val = entry[contractAddr];
      if (val && /^\d+$/.test(val)) return BigInt(val);
    }
    return 0n;
  };

  const usdt = findTrc20(TRON_BRIDGE_TOKENS.USDT.address);
  const usdc = findTrc20(TRON_BRIDGE_TOKENS.USDC.address);

  const data: TronWalletBalances = {
    address,
    usdt: floorUnitsString(usdt, 6, 2),
    usdc: floorUnitsString(usdc, 6, 2),
    usdtMax: floorUnitsString(usdt, 6, 6).replace(/\.?0+$/, '') || '0',
    usdcMax: floorUnitsString(usdc, 6, 6).replace(/\.?0+$/, '') || '0',
    trx: floorUnitsString(trxSun, 6, 2),
    degraded: false,
  };

  if (tronWalletCache.size >= MAX_WALLET_CACHE) {
    const oldestKey = tronWalletCache.keys().next().value;
    if (oldestKey) tronWalletCache.delete(oldestKey);
  }
  tronWalletCache.set(address, {
    data,
    expiresAt: Date.now() + 10_000,
  });
  return data;
}

export async function GET(req: NextRequest) {
  if (!checkRateLimit(req)) {
    return NextResponse.json(
      { ok: false, error: 'Too many bridge requests. Try again shortly.' },
      { status: 429 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const rawWallet = (searchParams.get('wallet') || '').trim();
    const rawTron = (searchParams.get('tronWallet') || '').trim();

    const validWallet = rawWallet && isAddress(rawWallet) ? getAddress(rawWallet) : null;
    const validTronHex41 = rawTron ? decodeTronBase58ToHex41(rawTron) : null;

    const [pool, walletBalances, tronBalances] = await Promise.all([
      getBridgePoolTelemetry(),
      validWallet ? getWalletBridgeBalances(validWallet) : Promise.resolve(null),
      validTronHex41
        ? getTronWalletBalances(rawTron)
        : Promise.resolve(null),
    ]);

    return NextResponse.json({
      ok: true,
      pool,
      walletBalances,
      tronBalances,
    });
  } catch {
    return NextResponse.json(
      {
        ok: true,
        pool: {
          contractAddress: ME_BSC_BRIDGE_CONTRACT,
          tronContractAddress: ME_TRON_BRIDGE_CONTRACT,
          bscChainId: BSC_MAINNET_CHAIN_ID,
          bscPool: { usdt: null, usdc: null },
          tronPool: { usdt: null, usdc: null },
          lastObservedBscBlock: null,
          lastObservedEventNonce: null,
          bscContractEventNonce: null,
          nonceLag: null,
          activeRelayers: 0,
          relayerHealthy: false,
          tronLastObservedEventNonce: null,
          tronContractEventNonce: null,
          tronNonceLag: null,
          tronActiveRelayers: 0,
          tronRelayerHealthy: false,
          live: false,
          source: 'unavailable',
          fetchedAtIso: new Date().toISOString(),
        } satisfies BridgePoolTelemetry,
        walletBalances: null,
        tronBalances: null,
      },
      { status: 200 }
    );
  }
}
