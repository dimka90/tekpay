import fs from 'node:fs';
import path from 'node:path';
import { getTekPayDataDir } from '@/lib/data-dir';

export interface RegisteredUserRecord {
  address: string;
  email: string | null;
  provider: 'privy' | 'wallet' | 'email';
  meId: string | null;
  verified: boolean;
  signInCount: number;
  firstSeen: string;
  lastSeen: string;
}

const USERS_FILE = path.join(getTekPayDataDir(), 'users.json');

function readUsersFile(): Map<string, RegisteredUserRecord> {
  const map = new Map<string, RegisteredUserRecord>();
  try {
    if (!fs.existsSync(USERS_FILE)) return map;
    const parsed = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item?.address) {
          map.set(String(item.address).toLowerCase(), item as RegisteredUserRecord);
        }
      }
    }
  } catch {
    // Ignore corrupted file and recover cleanly
  }
  return map;
}

function writeUsersFile(map: Map<string, RegisteredUserRecord>): void {
  try {
    fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
    const tmp = `${USERS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify([...map.values()], null, 2), { mode: 0o600 });
    fs.renameSync(tmp, USERS_FILE);
  } catch {
    // Never block login on disk write error
  }
}

export function recordUserSignIn(params: {
  address: string;
  email?: string | null;
  provider: 'privy' | 'wallet' | 'email';
  meId?: string | null;
  verified?: boolean;
}): RegisteredUserRecord {
  const key = params.address.trim().toLowerCase();
  const now = new Date().toISOString();
  const map = readUsersFile();
  const existing = map.get(key);

  const next: RegisteredUserRecord = existing
    ? {
        ...existing,
        email: params.email?.trim() || existing.email,
        provider: params.provider || existing.provider,
        meId: params.meId || existing.meId,
        verified: Boolean(existing.verified || params.verified),
        signInCount: (existing.signInCount || 1) + 1,
        lastSeen: now,
      }
    : {
        address: params.address.trim(),
        email: params.email?.trim() || null,
        provider: params.provider,
        meId: params.meId || null,
        verified: Boolean(params.verified),
        signInCount: 1,
        firstSeen: now,
        lastSeen: now,
      };

  map.set(key, next);
  writeUsersFile(map);
  return next;
}

export function listAllRegisteredUsers(): RegisteredUserRecord[] {
  return [...readUsersFile().values()].sort(
    (a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen)
  );
}
