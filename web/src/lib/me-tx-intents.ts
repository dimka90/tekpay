import { parseMeBridgeDestination } from '@/lib/me-bridge';

export interface PreparedMeWithdrawIntent {
  switchReference: string;
  ownerKey: string;
  senderMeAddress: string;
  memo: string;
  amountUsdt: number;
  netUsdt: number;
  bridgeFeeUsdt: number;
  estimatedNgn: number;
  rate: number;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  switchDepositAddress: string;
  createdAtMs: number;
  expiresAtMs: number;
  consumed: boolean;
}

const INTENT_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_GAS_SPONSORS_PER_DAY = 3;

const intents = new Map<string, PreparedMeWithdrawIntent>();
const gasSponsorLog = new Map<string, number[]>();

function pruneExpiredIntents(now: number) {
  for (const [k, v] of intents.entries()) {
    if (v.expiresAtMs < now) intents.delete(k);
  }
}

export function savePreparedWithdrawIntent(
  intent: Omit<PreparedMeWithdrawIntent, 'createdAtMs' | 'expiresAtMs' | 'consumed'>
): PreparedMeWithdrawIntent {
  const now = Date.now();
  pruneExpiredIntents(now);
  const full: PreparedMeWithdrawIntent = {
    ...intent,
    createdAtMs: now,
    expiresAtMs: now + INTENT_TTL_MS,
    consumed: false,
  };
  intents.set(intent.switchReference, full);
  return full;
}

export function peekPreparedWithdrawIntent(
  switchReference: string
): PreparedMeWithdrawIntent | null {
  const now = Date.now();
  const item = intents.get(switchReference);
  if (!item) return null;
  if (item.expiresAtMs < now) {
    intents.delete(switchReference);
    return null;
  }
  return item;
}

export function markPreparedWithdrawIntentConsumed(switchReference: string): void {
  const item = intents.get(switchReference);
  if (item) item.consumed = true;
}

export function canSponsorGasForOwner(ownerKey: string): boolean {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const recent = (gasSponsorLog.get(ownerKey) || []).filter((ts) => ts >= cutoff);
  gasSponsorLog.set(ownerKey, recent);
  return recent.length < MAX_GAS_SPONSORS_PER_DAY;
}

export function recordGasSponsorForOwner(ownerKey: string): void {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const recent = (gasSponsorLog.get(ownerKey) || []).filter((ts) => ts >= cutoff);
  recent.push(Date.now());
  gasSponsorLog.set(ownerKey, recent);
}

/**
 * Normalizes both `0x...` EVM addresses and `me1...` Cosmos bech32 addresses
 * to a single canonical lowercase hex key so Admin never double-counts the same wallet.
 */
export function canonicalWalletKey(rawAddr: string | null | undefined): string | null {
  const trimmed = String(rawAddr || '').trim();
  if (!trimmed) return null;
  const parsed = parseMeBridgeDestination(trimmed);
  if (parsed.ok) {
    return parsed.dest.hexAddress.toLowerCase();
  }
  return trimmed.toLowerCase();
}
