import fs from 'node:fs';
import path from 'node:path';
import { getTekPayDataDir } from '@/lib/data-dir';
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

const INTENTS_FILE = path.join(getTekPayDataDir(), 'me-tx-intents.json');
const gasSponsorLog = new Map<string, number[]>();

function readIntents(): Record<string, PreparedMeWithdrawIntent> {
  try {
    if (!fs.existsSync(INTENTS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(INTENTS_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeIntents(map: Record<string, PreparedMeWithdrawIntent>): void {
  const now = Date.now();
  const pruned: Record<string, PreparedMeWithdrawIntent> = {};
  for (const [k, v] of Object.entries(map)) {
    if (v && v.expiresAtMs >= now) {
      pruned[k] = v;
    }
  }
  fs.mkdirSync(path.dirname(INTENTS_FILE), { recursive: true });
  const tmp = `${INTENTS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(pruned, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, INTENTS_FILE);
}

export function savePreparedWithdrawIntent(
  intent: Omit<PreparedMeWithdrawIntent, 'createdAtMs' | 'expiresAtMs' | 'consumed'>
): PreparedMeWithdrawIntent {
  const now = Date.now();
  const map = readIntents();
  const full: PreparedMeWithdrawIntent = {
    ...intent,
    createdAtMs: now,
    expiresAtMs: now + INTENT_TTL_MS,
    consumed: false,
  };
  map[intent.switchReference] = full;
  writeIntents(map);
  return full;
}

export function peekPreparedWithdrawIntent(
  switchReference: string
): PreparedMeWithdrawIntent | null {
  const now = Date.now();
  const map = readIntents();
  const item = map[switchReference];
  if (!item) return null;
  if (item.expiresAtMs < now) {
    delete map[switchReference];
    writeIntents(map);
    return null;
  }
  return item;
}

export function markPreparedWithdrawIntentConsumed(switchReference: string): void {
  const map = readIntents();
  const item = map[switchReference];
  if (item) {
    item.consumed = true;
    writeIntents(map);
  }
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
