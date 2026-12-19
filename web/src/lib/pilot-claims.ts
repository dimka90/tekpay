import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getTekPayDataDir } from '@/lib/data-dir';
import type { MeNetworkKind } from './me-network';

export interface PilotClaimRecord {
  id: string;
  meId: string;
  meAddress: string | null;
  payoutWallet: string | null;
  handle: string | null;
  network: MeNetworkKind;
  rewardAmount: string;
  rewardToken: 'USDT' | 'MEC' | 'tUSDT';
  rewardLabel: string;
  status: 'pending' | 'settled_onchain' | 'verified_queued';
  txHash: string | null;
  kycLevel?: string;
  regionId?: string;
  claimedAt: string;
}

export interface PublicPilotClaimItem {
  id: string;
  meIdMasked: string;
  meAddressMasked: string | null;
  handle: string | null;
  network: MeNetworkKind;
  rewardAmount: string;
  rewardToken: 'USDT' | 'MEC' | 'tUSDT';
  rewardLabel: string;
  status: 'pending' | 'settled_onchain' | 'verified_queued';
  txHash: string | null;
  claimedAt: string;
}

const DATA_DIR = getTekPayDataDir();
const CLAIMS_FILE = path.join(DATA_DIR, 'pilot-claims.json');

let memoryClaims: PilotClaimRecord[] | null = null;
const inFlightKeys = new Set<string>();

function claimKey(network: MeNetworkKind, meId: string): string {
  return `${network}:${meId.trim().toLowerCase()}`;
}

function ensureLoaded(): PilotClaimRecord[] {
  if (memoryClaims) return memoryClaims;
  let loaded: PilotClaimRecord[] = [];
  try {
    if (fs.existsSync(CLAIMS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CLAIMS_FILE, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        loaded = parsed as PilotClaimRecord[];
      }
    }
  } catch {
    loaded = [];
  }
  memoryClaims = loaded;
  return loaded;
}

function persist(records: PilotClaimRecord[]) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${CLAIMS_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(records, null, 2), 'utf8');
    fs.renameSync(tmp, CLAIMS_FILE);
  } catch {
    // Keep atomic in-memory guard active if filesystem is read-only
  }
}

export function getPilotConfig() {
  const maxClaims = Math.max(
    1,
    Number.parseInt(process.env.PILOT_MAX_CLAIMS || '5', 10) || 5
  );
  const mainnetRewardMec = process.env.PILOT_MAINNET_REWARD_MEC || '0.1';
  const mainnetRelayerConfigured = Boolean(
    process.env.MAINNET_PILOT_PRIVATE_KEY?.trim()
  );
  const testnetRelayerConfigured = Boolean(
    process.env.TESTNET_MINTER_PRIVATE_KEY?.trim()
  );
  const rewardLabel =
    process.env.PILOT_REWARD_LABEL ||
    (mainnetRelayerConfigured ? `${mainnetRewardMec} MEC` : '0.5 USDT / 0.1 MEC');

  return {
    maxClaims,
    rewardLabel,
    mainnetRewardMec,
    mainnetRelayerConfigured,
    testnetRelayerConfigured,
  };
}

function maskMeId(meId: string): string {
  const clean = meId.trim();
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

function maskBech32(addr: string | null): string | null {
  if (!addr) return null;
  if (addr.length <= 12) return `${addr.slice(0, 4)}…`;
  return `${addr.slice(0, 8)}…${addr.slice(-4)}`;
}

export function sanitizePublicClaim(c: PilotClaimRecord): PublicPilotClaimItem {
  return {
    id: c.id,
    meIdMasked: maskMeId(c.meId),
    meAddressMasked: maskBech32(c.meAddress),
    handle: c.handle,
    network: c.network,
    rewardAmount: c.rewardAmount,
    rewardToken: c.rewardToken,
    rewardLabel: c.rewardLabel,
    status: c.status,
    txHash: c.txHash,
    claimedAt: c.claimedAt,
  };
}

export function listAllPilotClaims(): PilotClaimRecord[] {
  return [...ensureLoaded()].sort(
    (a, b) => Date.parse(b.claimedAt) - Date.parse(a.claimedAt)
  );
}

export function listPublicPilotClaims(): PublicPilotClaimItem[] {
  return ensureLoaded()
    .filter((c) => c.status !== 'pending')
    .sort((a, b) => b.claimedAt.localeCompare(a.claimedAt))
    .map(sanitizePublicClaim);
}

export function countMainnetClaims(): number {
  return ensureLoaded().filter((c) => c.network === 'mainnet').length;
}

export function countTestnetClaims(): number {
  return ensureLoaded().filter((c) => c.network === 'testnet').length;
}

/**
 * Synchronously reserves a 1-per-ME-ID claim slot BEFORE any async on-chain call
 * to prevent TOCTOU double-claims and pool over-allocation under concurrent requests.
 */
export function reservePilotClaimSlot(input: {
  meId: string;
  meAddress: string | null;
  payoutWallet: string | null;
  handle: string | null;
  network: MeNetworkKind;
  rewardAmount: string;
  rewardToken: 'USDT' | 'MEC' | 'tUSDT';
  rewardLabel: string;
  maxClaims: number;
  kycLevel?: string;
  regionId?: string;
}):
  | { ok: true; record: PilotClaimRecord }
  | { ok: false; code: 'ALREADY_CLAIMED' | 'POOL_EXHAUSTED'; error: string; existing?: PublicPilotClaimItem } {
  const list = ensureLoaded();
  const key = claimKey(input.network, input.meId);

  const existing = list.find(
    (c) =>
      c.meId.toLowerCase() === input.meId.trim().toLowerCase() &&
      c.network === input.network
  );
  if (existing || inFlightKeys.has(key)) {
    return {
      ok: false,
      code: 'ALREADY_CLAIMED',
      error: `This verified ME ID has already claimed this 1-per-person pilot reward${existing ? ` (${existing.id})` : ''}. Duplicate claims are blocked on TekPay.`,
      existing: existing ? sanitizePublicClaim(existing) : undefined,
    };
  }

  if (input.network === 'mainnet') {
    const activeMainnetCount = list.filter((c) => c.network === 'mainnet').length;
    if (activeMainnetCount >= input.maxClaims) {
      return {
        ok: false,
        code: 'POOL_EXHAUSTED',
        error: `All ${input.maxClaims} verified ME ID slots in this public pilot batch have been claimed.`,
      };
    }
  }

  const record: PilotClaimRecord = {
    id: `PILOT-${input.network === 'mainnet' ? 'MN' : 'TN'}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    meId: input.meId.trim(),
    meAddress: input.meAddress,
    payoutWallet: input.payoutWallet,
    handle: input.handle,
    network: input.network,
    rewardAmount: input.rewardAmount,
    rewardToken: input.rewardToken,
    rewardLabel: input.rewardLabel,
    status: 'pending',
    txHash: null,
    kycLevel: input.kycLevel,
    regionId: input.regionId,
    claimedAt: new Date().toISOString(),
  };

  inFlightKeys.add(key);
  list.unshift(record);
  persist(list);
  return { ok: true, record };
}

export function finalizePilotClaimSlot(
  id: string,
  patch: Partial<Pick<PilotClaimRecord, 'status' | 'txHash' | 'rewardAmount' | 'rewardToken' | 'rewardLabel' | 'handle'>>
): PilotClaimRecord | null {
  const list = ensureLoaded();
  const idx = list.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  const updated: PilotClaimRecord = { ...list[idx], ...patch };
  list[idx] = updated;
  inFlightKeys.delete(claimKey(updated.network, updated.meId));
  persist(list);
  return updated;
}

export function releasePilotClaimSlot(id: string): void {
  const list = ensureLoaded();
  const idx = list.findIndex((c) => c.id === id);
  if (idx === -1) return;
  const [removed] = list.splice(idx, 1);
  if (removed) {
    inFlightKeys.delete(claimKey(removed.network, removed.meId));
  }
  persist(list);
}
