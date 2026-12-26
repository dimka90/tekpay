import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextRequest } from 'next/server';
import type { Hex } from 'viem';
import { getTekPayDataDir } from '@/lib/data-dir';
import { parseMeBridgeDestination } from '@/lib/me-bridge';
import {
  deriveMeKeyMaterial,
  encodeMsgBankSend,
  encodeMsgSendToExternal,
  getMeTreasuryBalances,
  getMeTreasuryConfig,
  ME_BRIDGE_FEE_USDT,
  ME_MIN_WITHDRAW_USDT,
  saveMeWithdrawOrder,
  signAndBroadcastCosmosMsg,
  toMicroUnits,
  withTreasuryLock,
  type MeWithdrawOrder,
} from '@/lib/me-cosmos-withdraw';
import type { TekPaySession } from '@/lib/session';
import { getSwitchOfframpQuote, initiateSwitchOfframp } from '@/lib/switch';
import { getCanonicalSwitchCallbackUrl } from '@/lib/switch-guard';

interface StoredManagedWallet {
  ownerKey: string;
  meAddress: string;
  evmAddress: string;
  encPrivateKey: string; // ivB64.tagB64.cipherB64
  createdAt: string;
}

export interface ManagedMeWalletPublic {
  ownerKey: string;
  meAddress: string;
  evmAddress: string;
  createdAt: string;
}

const GAS_SPONSOR_THRESHOLD_MEC = 0.00012; // 12,000 umec (umec has 8 decimals)
const GAS_SPONSOR_AMOUNT_UMEC = '15000'; // 0.00015 MEC (covers 1 tx + buffer)

function getStorePath(): string {
  return path.join(getTekPayDataDir(), 'me-managed-wallets.json');
}

function getEncryptionKey(): Buffer {
  const secret =
    process.env.ME_WALLET_ENCRYPTION_KEY ||
    process.env.SESSION_SECRET ||
    process.env.ME_TREASURY_PRIVATE_KEY ||
    process.env.BSC_BRIDGE_RELAYER_PRIVATE_KEY ||
    'tekpay-me-managed-wallet-key-v1';
  return crypto.createHash('sha256').update(secret).digest();
}

function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

function decryptSecret(payload: string): string {
  const [ivB64, tagB64, encB64] = payload.split('.');
  if (!ivB64 || !tagB64 || !encB64) {
    throw new Error('Corrupted encrypted wallet payload.');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(ivB64, 'base64')
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(encB64, 'base64')),
    decipher.final(),
  ]);
  return dec.toString('utf8');
}

function readWalletStore(): Record<string, StoredManagedWallet> {
  try {
    const raw = fs.readFileSync(getStorePath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeWalletStore(store: Record<string, StoredManagedWallet>): void {
  const p = getStorePath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, p);
}

const userWalletLocks = new Map<string, Promise<unknown>>();

function withUserWalletLock<T>(ownerKey: string, fn: () => Promise<T>): Promise<T> {
  const prev = userWalletLocks.get(ownerKey) || Promise.resolve();
  const next = prev.then(fn, fn);
  const cleanup = next.then(
    () => {
      if (userWalletLocks.get(ownerKey) === cleanup) {
        userWalletLocks.delete(ownerKey);
      }
    },
    () => {
      if (userWalletLocks.get(ownerKey) === cleanup) {
        userWalletLocks.delete(ownerKey);
      }
    }
  );
  userWalletLocks.set(ownerKey, cleanup);
  return next;
}

/**
 * Defense-in-depth CSRF check for cookie-authenticated POST routes:
 * if an Origin header is present, its host must match the request Host header.
 */
export function assertSameOriginRequest(req: NextRequest): string | null {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost !== host.toLowerCase()) {
        return 'Cross-origin wallet request rejected.';
      }
    } catch {
      return 'Invalid request Origin header.';
    }
  }
  return null;
}

export function getOwnerKeyFromSession(session: TekPaySession | null): string | null {
  // Block guest and unverified plain-email sessions from custodial ME wallet access
  if (
    !session ||
    session.provider === 'guest' ||
    session.provider === 'email' ||
    !session.verifiedSignature
  ) {
    return null;
  }
  if (session.provider === 'privy' && session.email && session.email.trim()) {
    return `privy:${session.email.trim().toLowerCase()}`;
  }
  if (session.address && session.address.trim()) {
    return `addr:${session.address.trim().toLowerCase()}`;
  }
  return null;
}

function getOrCreateStoredWallet(ownerKey: string): StoredManagedWallet {
  const store = readWalletStore();
  const existing = store[ownerKey];
  if (existing) return existing;

  const privateKey = `0x${crypto.randomBytes(32).toString('hex')}` as Hex;
  const material = deriveMeKeyMaterial(privateKey);
  const record: StoredManagedWallet = {
    ownerKey,
    meAddress: material.meAddress,
    evmAddress: material.evmAddress,
    encPrivateKey: encryptSecret(privateKey),
    createdAt: new Date().toISOString(),
  };
  store[ownerKey] = record;
  writeWalletStore(store);
  return record;
}

export function getOrCreateManagedMeWallet(
  session: TekPaySession
): ManagedMeWalletPublic | null {
  const ownerKey = getOwnerKeyFromSession(session);
  if (!ownerKey) return null;
  const rec = getOrCreateStoredWallet(ownerKey);
  return {
    ownerKey: rec.ownerKey,
    meAddress: rec.meAddress,
    evmAddress: rec.evmAddress,
    createdAt: rec.createdAt,
  };
}

export function exportManagedMeWalletPrivateKey(session: TekPaySession): {
  meAddress: string;
  evmAddress: string;
  privateKey: Hex;
} {
  const ownerKey = getOwnerKeyFromSession(session);
  if (!ownerKey) {
    throw new Error('Sign in with Gmail or email to export your ME Network wallet.');
  }
  const rec = getOrCreateStoredWallet(ownerKey);
  const privateKey = decryptSecret(rec.encPrivateKey) as Hex;
  return {
    meAddress: rec.meAddress,
    evmAddress: rec.evmAddress,
    privateKey,
  };
}

export async function getManagedMeWalletOverview(session: TekPaySession) {
  const wallet = getOrCreateManagedMeWallet(session);
  if (!wallet) return null;

  const treasury = getMeTreasuryConfig();
  const [userBal, treasuryBal] = await Promise.all([
    getMeTreasuryBalances(wallet.meAddress),
    treasury.meAddress
      ? getMeTreasuryBalances(treasury.meAddress)
      : Promise.resolve({ mec: 0, usdt: 0 }),
  ]);

  return {
    meAddress: wallet.meAddress,
    evmAddress: wallet.evmAddress,
    createdAt: wallet.createdAt,
    balances: {
      usdt: userBal.usdt.toFixed(2),
      mec: userBal.mec.toFixed(4),
      usdtNum: userBal.usdt,
      mecNum: userBal.mec,
    },
    treasuryMeAddress: treasury.meAddress,
    treasuryMecBalance: treasuryBal.mec,
    gasSponsored: userBal.mec >= GAS_SPONSOR_THRESHOLD_MEC || treasuryBal.mec >= 0.025,
  };
}

/**
 * Ensures the user's ME Network wallet has at least 0.011 MEC to pay Cosmos gas.
 * If not, sponsors 0.015 MEC automatically from TekPay's server ME treasury so
 * Gmail users never have to buy MEC just to send or withdraw USDT.
 */
export async function ensureManagedWalletGas(targetMeAddress: string): Promise<{
  sponsored: boolean;
  sponsorTxHash?: string;
}> {
  const bal = await getMeTreasuryBalances(targetMeAddress);
  if (bal.mec >= GAS_SPONSOR_THRESHOLD_MEC) {
    return { sponsored: false };
  }

  const treasury = getMeTreasuryConfig();
  if (!treasury.configured || !treasury.privateKey || !treasury.meAddress) {
    throw new Error(
      'Your ME wallet needs 0.01 MEC for network gas and TekPay gas sponsorship is not configured.'
    );
  }
  const { txHash } = await withTreasuryLock(async () => {
    const tBal = await getMeTreasuryBalances(treasury.meAddress!);
    if (tBal.mec < 0.0003) {
      throw new Error(
        `TekPay ME gas sponsor wallet (${treasury.meAddress}) needs MEC top-up (currently ${tBal.mec.toFixed(5)} MEC).`
      );
    }

    const msgAny = encodeMsgBankSend({
      fromAddress: treasury.meAddress!,
      toAddress: targetMeAddress,
      denom: 'umec',
      amountUnits: GAS_SPONSOR_AMOUNT_UMEC,
    });
    return signAndBroadcastCosmosMsg({
      privateKey: treasury.privateKey!,
      msgAny,
      memo: 'TekPay ME Gas Sponsor',
      feeUmec: '5000',
      gasLimit: 200_000n,
    });
  });

  // Poll briefly (up to 10s) for ME Hub to confirm & credit the sponsored MEC
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const refreshed = await getMeTreasuryBalances(targetMeAddress);
    if (refreshed.mec >= GAS_SPONSOR_THRESHOLD_MEC) {
      return { sponsored: true, sponsorTxHash: txHash };
    }
  }
  return { sponsored: true, sponsorTxHash: txHash };
}

export async function sendFromManagedMeWallet(params: {
  session: TekPaySession;
  destinationInput: string;
  token: 'USDT' | 'MEC';
  amount: number;
  memo?: string;
}): Promise<{ txHash: string; fromMeAddress: string; toMeAddress: string }> {
  const ownerKey = getOwnerKeyFromSession(params.session);
  if (!ownerKey) {
    throw new Error('Sign in with Google/Privy or a verified wallet to send from ME Network.');
  }
  return withUserWalletLock(ownerKey, async () => {
    const { meAddress, privateKey } = exportManagedMeWalletPrivateKey(params.session);
    const parsed = parseMeBridgeDestination(params.destinationInput);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    const toMeAddress = parsed.dest.meAddress;
    if (toMeAddress === meAddress) {
      throw new Error('Destination wallet cannot be the same as your own ME wallet.');
    }
    if (!Number.isFinite(params.amount) || params.amount <= 0) {
      throw new Error('Enter an amount greater than zero.');
    }

    const bal = await getMeTreasuryBalances(meAddress);
    if (params.token === 'USDT') {
      if (bal.usdt < params.amount) {
        throw new Error(
          `Insufficient ME Network USDT. Available: ${bal.usdt.toFixed(2)} USDT.`
        );
      }
    } else {
      if (bal.mec < params.amount + 0.01) {
        throw new Error(
          `Insufficient ME Network MEC (need ${params.amount} MEC + 0.01 MEC gas). Available: ${bal.mec.toFixed(4)} MEC.`
        );
      }
    }

    if (params.token === 'USDT') {
      await ensureManagedWalletGas(meAddress);
    }

    const denom = params.token === 'USDT' ? 'uusdt' : 'umec';
    const units = toMicroUnits(params.amount);

    const msgAny = encodeMsgBankSend({
      fromAddress: meAddress,
      toAddress: toMeAddress,
      denom,
      amountUnits: units,
    });
    const { txHash } = await signAndBroadcastCosmosMsg({
      privateKey,
      msgAny,
      memo: params.memo || 'TekPay ME Network Transfer',
      feeUmec: '10000',
      gasLimit: 250_000n,
    });

    return { txHash, fromMeAddress: meAddress, toMeAddress };
  });
}

export async function withdrawManagedMeWalletToNaira(params: {
  session: TekPaySession;
  amountUsdt: number;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
}): Promise<MeWithdrawOrder> {
  const ownerKey = getOwnerKeyFromSession(params.session);
  if (!ownerKey) {
    throw new Error('Sign in with Google/Privy or a verified wallet to withdraw from ME Network.');
  }
  return withUserWalletLock(ownerKey, async () => {
    const { meAddress, privateKey } = exportManagedMeWalletPrivateKey(params.session);
    const amountUsdt = Number(params.amountUsdt);
    if (!Number.isFinite(amountUsdt) || amountUsdt < ME_MIN_WITHDRAW_USDT || amountUsdt > 10_000) {
      throw new Error(
        `Enter a withdrawal amount between ${ME_MIN_WITHDRAW_USDT} and 10,000 USDT.`
      );
    }

    const bal = await getMeTreasuryBalances(meAddress);
    if (bal.usdt < amountUsdt) {
      throw new Error(
        `Insufficient ME Network USDT in your TekPay wallet. Available: ${bal.usdt.toFixed(2)} USDT.`
      );
    }

    const treasury = getMeTreasuryConfig();
    if (!treasury.evmAddress) {
      throw new Error('ME Network bridge treasury refund address is not configured.');
    }

    const netUsdt = Number((amountUsdt - ME_BRIDGE_FEE_USDT).toFixed(6));
    if (netUsdt < 1) {
      throw new Error('Amount after bridge fee must be at least 1 USDT.');
    }

    // 1. Ensure user's ME wallet has gas (auto-sponsored by TekPay treasury)
    await ensureManagedWalletGas(meAddress);

    // 2. Get live Switch Naira quote + initiate Switch offramp to obtain BSC settlement address
    const quote = await getSwitchOfframpQuote(Number(netUsdt.toFixed(4)));
    const switchRef = crypto.randomUUID();
    const off = await initiateSwitchOfframp({
      reference: switchRef,
      amountUsdt: Number(netUsdt.toFixed(4)),
      bankCode: params.bankCode,
      accountNumber: params.accountNumber,
      accountName: params.accountName,
      refundAddress: treasury.evmAddress,
      callbackUrl: getCanonicalSwitchCallbackUrl(),
    });
    if (!off.depositAddress) {
      throw new Error('Switch did not return a settlement address for Naira payout.');
    }

    // 3. Sign & broadcast MsgSendToExternal straight from the user's ME Network wallet!
    const amountUnits = toMicroUnits(netUsdt);
    const feeUnits = toMicroUnits(ME_BRIDGE_FEE_USDT);
    const memo = `TKP-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const msgAny = encodeMsgSendToExternal({
      sender: meAddress,
      dest: off.depositAddress,
      amountDenom: 'uusdt',
      amountUnits,
      bridgeFeeDenom: 'uusdt',
      bridgeFeeUnits: feeUnits,
      chainName: 'bsc',
    });
    const { txHash } = await signAndBroadcastCosmosMsg({
      privateKey,
      msgAny,
      memo: `TekPay ${memo}`,
    });

    const now = new Date().toISOString();
    const order: MeWithdrawOrder = {
      reference: crypto.randomUUID(),
      ownerKey,
      memo,
      treasuryMeAddress: meAddress,
      amountUsdt,
      bridgeFeeUsdt: ME_BRIDGE_FEE_USDT,
      netUsdt,
      estimatedNgn: Math.round(Number(quote.destinationAmount || 0)),
      rate: Number(quote.rate || 0),
      bankCode: params.bankCode,
      bankName: params.bankName,
      accountNumber: params.accountNumber,
      accountName: params.accountName,
      status: 'switch_paying',
      meDepositTxHash: txHash,
      receivedUusdt: toMicroUnits(amountUsdt),
      switchReference: switchRef,
      switchDepositAddress: off.depositAddress,
      meBridgeTxHash: txHash,
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    saveMeWithdrawOrder(order);
    return order;
  });
}
