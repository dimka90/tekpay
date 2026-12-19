import fs from 'node:fs';
import path from 'node:path';
import { getTekPayDataDir } from '@/lib/data-dir';
import { VERIFIED_MERCHANTS, type MeNetworkKind } from './me-network';

export interface TekPayHandleRecord {
  handle: string; // normalized lowercase without '@'
  displayName: string;
  wallet: string | null; // EVM 0x address
  meAddress: string | null; // ME Hub me1... address
  meId: string | null; // ME ID / DID
  verified: boolean;
  verifiedNetwork: MeNetworkKind | 'registry' | null;
  kind: 'merchant' | 'personal';
  immutable?: boolean;
  createdBy?: string | null;
  createdAt: string;
}

export interface PublicHandleRecord {
  handle: string;
  displayName: string;
  wallet: string | null;
  meAddress: string | null;
  meIdMasked: string | null;
  verified: boolean;
  verifiedNetwork: MeNetworkKind | 'registry' | null;
  kind: 'merchant' | 'personal';
}

const RESERVED_HANDLES = new Set([
  'admin',
  'administrator',
  'tekpay',
  'metaearth',
  'support',
  'help',
  'system',
  'root',
  'official',
  'security',
  'verify',
  'claim',
  'pay',
  'amina',
  'shaaibu',
  'boss',
]);

const DATA_DIR = getTekPayDataDir();
const HANDLES_FILE = path.join(DATA_DIR, 'handles.json');

const SEED_HANDLES: TekPayHandleRecord[] = [
  ...VERIFIED_MERCHANTS.map((m) => ({
    handle: m.handle,
    displayName: m.name,
    wallet: m.wallet,
    meAddress: m.meAddress,
    meId: m.meId,
    verified: m.verified,
    verifiedNetwork: 'registry' as const,
    kind: 'merchant' as const,
    immutable: true,
    createdAt: '2026-12-14T10:00:00.000Z',
  })),
  {
    handle: 'dimka',
    displayName: 'Dimka (Team Tekfir)',
    wallet: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
    meAddress: 'me1ge82qph36a48xld9ddtkzsa2ajt5gqyf9kwn3s',
    meId: '2612149475788',
    verified: true,
    verifiedNetwork: 'testnet',
    kind: 'personal',
    immutable: true,
    createdAt: '2026-12-14T10:05:00.000Z',
  },
];

/**
 * Personal user handles registered prior to mounting the `/data` persistent
 * volume. Kept non-immutable so owners can still update their profile or
 * verify their ME ID later, and persisted `/data/handles.json` takes precedence.
 */
const RESTORED_USER_HANDLES: TekPayHandleRecord[] = [
  {
    handle: 'seacar',
    displayName: '@seacar',
    wallet: '0xBBa99d499Af6df2d70413e6376aE3F304339Eb2D',
    meAddress: null,
    meId: null,
    verified: false,
    verifiedNetwork: null,
    kind: 'personal',
    immutable: false,
    createdBy: '0xBBa99d499Af6df2d70413e6376aE3F304339Eb2D',
    createdAt: '2026-12-19T15:15:00.000Z',
  },
];

let memoryHandles: Map<string, TekPayHandleRecord> | null = null;

function ensureLoaded(): Map<string, TekPayHandleRecord> {
  if (memoryHandles) return memoryHandles;
  const map = new Map<string, TekPayHandleRecord>();
  for (const seed of SEED_HANDLES) {
    map.set(seed.handle, seed);
  }
  for (const restored of RESTORED_USER_HANDLES) {
    if (!map.has(restored.handle)) {
      map.set(restored.handle, restored);
    }
  }
  try {
    if (fs.existsSync(HANDLES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(HANDLES_FILE, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (
            item &&
            typeof item === 'object' &&
            typeof (item as TekPayHandleRecord).handle === 'string'
          ) {
            const rec = item as TekPayHandleRecord;
            const key = rec.handle.toLowerCase();
            // Never allow persisted file to overwrite immutable seeded records
            if (map.get(key)?.immutable) continue;
            map.set(key, rec);
          }
        }
      }
    }
  } catch {
    // Keep seeded defaults if disk storage is unavailable
  }
  memoryHandles = map;
  return map;
}

function persist(map: Map<string, TekPayHandleRecord>) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${HANDLES_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify([...map.values()], null, 2), 'utf8');
    fs.renameSync(tmp, HANDLES_FILE);
  } catch {
    // Graceful fallback to in-memory store on read-only containers
  }
}

export function maskIdentifier(val: string | null | undefined): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (trimmed.length <= 6) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

export function sanitizePublicHandle(rec: TekPayHandleRecord): PublicHandleRecord {
  return {
    handle: rec.handle,
    displayName: rec.displayName,
    wallet: rec.wallet,
    meAddress: rec.meAddress,
    meIdMasked: maskIdentifier(rec.meId),
    verified: rec.verified,
    verifiedNetwork: rec.verifiedNetwork,
    kind: rec.kind,
  };
}

export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function validateHandle(
  raw: string
): { ok: true; handle: string } | { ok: false; error: string } {
  const handle = normalizeHandle(raw);
  if (!/^[a-z0-9_]{3,20}$/.test(handle)) {
    return {
      ok: false,
      error:
        'Handles must be 3–20 characters using only lowercase letters, numbers, or underscores.',
    };
  }
  if (RESERVED_HANDLES.has(handle)) {
    return {
      ok: false,
      error: `@${handle} is a reserved TekPay handle. Try another name.`,
    };
  }
  return { ok: true, handle };
}

/**
 * Returns only official seeded / merchant handles for public directory discovery
 * (never dumps all personal user handles to prevent identity scraping).
 */
export function listAllHandles(): TekPayHandleRecord[] {
  return [...ensureLoaded().values()].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
}

export function listPublicMerchantHandles(): PublicHandleRecord[] {
  return [...ensureLoaded().values()]
    .filter((r) => r.kind === 'merchant' || r.immutable)
    .map(sanitizePublicHandle);
}

/**
 * Privacy-safe prefix/substring search for live recipient autocomplete.
 * Requires at least 2 characters so the full directory cannot be scraped,
 * ranks handle prefix matches first, and caps at `limit` sanitized records.
 */
export function searchPublicHandles(
  rawQuery: string,
  limit = 6
): PublicHandleRecord[] {
  const q = normalizeHandle(rawQuery);
  if (q.length < 2) return [];
  const cap = Math.min(Math.max(1, limit), 10);
  const all = [...ensureLoaded().values()].filter((rec) => Boolean(rec.wallet));

  const prefixMatches: TekPayHandleRecord[] = [];
  const otherMatches: TekPayHandleRecord[] = [];

  for (const rec of all) {
    const h = rec.handle.toLowerCase();
    const d = rec.displayName.toLowerCase();
    if (h.startsWith(q)) {
      prefixMatches.push(rec);
    } else if (h.includes(q) || d.includes(q)) {
      otherMatches.push(rec);
    }
  }

  return [...prefixMatches, ...otherMatches]
    .slice(0, cap)
    .map(sanitizePublicHandle);
}

export function findHandleRecord(query: string): TekPayHandleRecord | null {
  const raw = query.trim();
  if (!raw || raw === '@') return null;
  const map = ensureLoaded();

  const normalized = normalizeHandle(raw);
  if (normalized.length >= 3) {
    const direct = map.get(normalized);
    if (direct) return direct;
  }

  const lower = raw.toLowerCase();
  for (const rec of map.values()) {
    if (rec.wallet && rec.wallet.toLowerCase() === lower) return rec;
    if (rec.meAddress && rec.meAddress.toLowerCase() === lower) return rec;
    if (rec.meId && rec.meId.toLowerCase() === lower) return rec;
  }
  return null;
}

export function findHandleByWallet(wallet: string): TekPayHandleRecord | null {
  const lower = wallet.trim().toLowerCase();
  if (!lower) return null;
  const map = ensureLoaded();
  let fallback: TekPayHandleRecord | null = null;
  for (const rec of map.values()) {
    if (rec.wallet && rec.wallet.toLowerCase() === lower) {
      if (rec.kind === 'personal') return rec;
      if (!fallback) fallback = rec;
    }
  }
  return fallback;
}

export function upsertHandleRecord(input: {
  handle: string;
  displayName?: string;
  wallet?: string | null;
  meAddress?: string | null;
  meId?: string | null;
  verified?: boolean;
  verifiedNetwork?: MeNetworkKind | 'registry' | null;
  ownerWallet: string | null; // Authenticated owner wallet (must match existing.wallet to update)
  allowOverwrite?: boolean;
}):
  | { ok: true; record: TekPayHandleRecord }
  | { ok: false; error: string; status: number } {
  const check = validateHandle(input.handle);
  if (!check.ok) {
    return { ok: false, error: check.error, status: 400 };
  }

  const handle = check.handle;
  const wallet = input.wallet?.trim() || null;
  const meAddress = input.meAddress?.trim() || null;
  const meId = input.meId?.trim() || null;

  if (!wallet && !meAddress && !meId) {
    return {
      ok: false,
      error:
        'Provide a connected wallet address (0x…) or verified ME Pass address (me1…) to bind this handle.',
      status: 400,
    };
  }

  if (wallet && !/^0x[a-fA-F0-9]{40}$/.test(wallet)) {
    return { ok: false, error: 'Invalid 0x wallet address format.', status: 400 };
  }

  const map = ensureLoaded();
  const existing = map.get(handle);

  if (existing) {
    // Seeded & merchant handles are strictly immutable
    if (existing.immutable || existing.kind === 'merchant') {
      return {
        ok: false,
        error: `@${handle} is a protected official TekPay handle and cannot be modified.`,
        status: 409,
      };
    }

    // Only the authenticated owner wallet that originally bound the handle may update it
    const ownerMatches = Boolean(
      input.allowOverwrite &&
        input.ownerWallet &&
        existing.wallet &&
        existing.wallet.toLowerCase() === input.ownerWallet.toLowerCase()
    );

    if (!ownerMatches) {
      return {
        ok: false,
        error: `@${handle} is already claimed by another TekPay identity. Choose a different tag.`,
        status: 409,
      };
    }
  }

  const record: TekPayHandleRecord = {
    handle,
    displayName: (input.displayName || existing?.displayName || `@${handle}`).trim(),
    wallet: wallet || existing?.wallet || null,
    meAddress: meAddress || existing?.meAddress || null,
    meId: meId || existing?.meId || null,
    verified: Boolean(input.verified),
    verifiedNetwork: input.verified ? input.verifiedNetwork ?? null : null,
    kind: 'personal',
    createdBy: input.ownerWallet || existing?.createdBy || null,
    createdAt: existing?.createdAt || new Date().toISOString(),
  };

  map.set(handle, record);
  persist(map);
  return { ok: true, record };
}
