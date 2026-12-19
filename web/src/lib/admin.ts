import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getTekPayDataDir } from '@/lib/data-dir';
import { NextRequest, NextResponse } from 'next/server';
import { checkSwitchRateLimit, getClientIpForLog } from './switch-guard';

export const ADMIN_SWITCH_NAMES = [
  'switch_onramp',
  'switch_offramp',
  'auto_bridge',
  'paystack_testnet',
] as const;

export type AdminSwitchName = (typeof ADMIN_SWITCH_NAMES)[number];

export interface AdminAuditEntry {
  id: string;
  actor: string;
  action: string;
  subject: string | null;
  note: string | null;
  createdAt: string;
}

const DATA_DIR = getTekPayDataDir();
const CONTROLS_FILE = path.join(DATA_DIR, 'admin-controls.json');
const AUDIT_FILE = path.join(DATA_DIR, 'admin-audit.json');
const MAX_AUDIT_ENTRIES = 1000;
const MIN_ADMIN_TOKEN_LEN = 16;

const ENV_PAUSE_KEYS: Record<AdminSwitchName, string> = {
  switch_onramp: 'PAUSE_SWITCH_ONRAMP',
  switch_offramp: 'PAUSE_SWITCH_OFFRAMP',
  auto_bridge: 'PAUSE_AUTO_BRIDGE',
  paystack_testnet: 'PAUSE_PAYSTACK_TESTNET',
};

let cachedSwitches: {
  state: Record<AdminSwitchName, boolean>;
  mtimeMs: number;
} | null = null;

let cachedAudit: {
  entries: AdminAuditEntry[];
  mtimeMs: number;
} | null = null;

function defaultSwitches(): Record<AdminSwitchName, boolean> {
  return {
    switch_onramp: false,
    switch_offramp: false,
    auto_bridge: false,
    paystack_testnet: false,
  };
}

function applyEnvPauseOverrides(
  base: Record<AdminSwitchName, boolean>
): Record<AdminSwitchName, boolean> {
  const out = { ...base };
  for (const name of ADMIN_SWITCH_NAMES) {
    const val = (process.env[ENV_PAUSE_KEYS[name]] || '').trim().toLowerCase();
    if (val === '1' || val === 'true' || val === 'yes') {
      out[name] = true;
    }
  }
  return out;
}

function getFileMtimeMs(filePath: string): number {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return 0;
  }
}

/**
 * Reads kill-switch state with mtime-based invalidation so separate Next.js
 * route bundles always observe updates. Preserves last-known state on corrupt
 * JSON rather than silently failing open, and applies env hard-pause overrides.
 */
function loadPersistedSwitches(): Record<AdminSwitchName, boolean> {
  const mtime = getFileMtimeMs(CONTROLS_FILE);
  if (cachedSwitches && cachedSwitches.mtimeMs === mtime) {
    return { ...cachedSwitches.state };
  }

  const base = cachedSwitches ? { ...cachedSwitches.state } : defaultSwitches();
  if (mtime > 0) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(CONTROLS_FILE, 'utf8')
      ) as Record<string, unknown>;
      for (const name of ADMIN_SWITCH_NAMES) {
        if (typeof parsed?.[name] === 'boolean') {
          base[name] = parsed[name] as boolean;
        }
      }
    } catch (err) {
      console.error('[admin] Failed to parse admin-controls.json:', err);
    }
  }

  cachedSwitches = { state: base, mtimeMs: mtime };
  return { ...base };
}

function loadSwitches(): Record<AdminSwitchName, boolean> {
  return applyEnvPauseOverrides(loadPersistedSwitches());
}

function persistSwitchesOrThrow(state: Record<AdminSwitchName, boolean>) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${CONTROLS_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, CONTROLS_FILE);
  cachedSwitches = {
    state: { ...state },
    mtimeMs: getFileMtimeMs(CONTROLS_FILE),
  };
}

export function getAllAdminSwitches(): Record<AdminSwitchName, boolean> {
  return loadSwitches();
}

export function isRailPaused(name: AdminSwitchName): boolean {
  return Boolean(loadSwitches()[name]);
}

export function setAdminSwitch(
  name: AdminSwitchName,
  paused: boolean
): Record<AdminSwitchName, boolean> {
  const next = { ...loadPersistedSwitches(), [name]: paused };
  // Persist BEFORE committing to memory so disk failures propagate cleanly
  persistSwitchesOrThrow(next);
  return applyEnvPauseOverrides(next);
}

function loadAudit(): AdminAuditEntry[] {
  const mtime = getFileMtimeMs(AUDIT_FILE);
  if (cachedAudit && cachedAudit.mtimeMs === mtime) {
    return cachedAudit.entries;
  }
  let entries: AdminAuditEntry[] = cachedAudit ? [...cachedAudit.entries] : [];
  if (mtime > 0) {
    try {
      const parsed = JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        entries = parsed as AdminAuditEntry[];
      }
    } catch (err) {
      console.error('[admin] Failed to parse admin-audit.json:', err);
    }
  }
  cachedAudit = { entries, mtimeMs: mtime };
  return entries;
}

function persistAudit(entries: AdminAuditEntry[]): boolean {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${AUDIT_FILE}.${process.pid}.${Date.now()}.tmp`;
    const trimmed = entries.slice(0, MAX_AUDIT_ENTRIES);
    fs.writeFileSync(tmp, JSON.stringify(trimmed, null, 2), 'utf8');
    fs.renameSync(tmp, AUDIT_FILE);
    cachedAudit = {
      entries: trimmed,
      mtimeMs: getFileMtimeMs(AUDIT_FILE),
    };
    return true;
  } catch (err) {
    console.error('[admin] Failed to persist admin-audit.json:', err);
    return false;
  }
}

export function recordAdminAudit(
  actor: string,
  action: string,
  subject: string | null = null,
  note: string | null = null
): AdminAuditEntry {
  const entry: AdminAuditEntry = {
    id: `aud_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    actor,
    action,
    subject,
    note,
    createdAt: new Date().toISOString(),
  };
  const next = [entry, ...loadAudit()].slice(0, MAX_AUDIT_ENTRIES);
  persistAudit(next);
  return entry;
}

export function listAdminAudit(): AdminAuditEntry[] {
  return [...loadAudit()];
}

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

const BEARER_HEADER_RE = /^Bearer ([^\s]+)$/;

/**
 * Shared Bearer admin token guard (fail-closed when ADMIN_TOKEN is unset or
 * shorter than 16 chars). Uses a dedicated admin rate-limit bucket plus a
 * 5-minute lockout on repeated 401 failures, and logs denied attempts.
 */
export function requireAdminAuth(req: NextRequest): NextResponse | null {
  const limited = checkSwitchRateLimit(req, 'admin', 30, 60_000);
  if (limited) return limited;

  const expected = (process.env.ADMIN_TOKEN || '').trim();
  if (expected.length < MIN_ADMIN_TOKEN_LEN) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'Admin console is disabled (set ADMIN_TOKEN with at least 16 characters).',
      },
      { status: 503 }
    );
  }

  const header = (req.headers.get('authorization') || '').trim();
  const match = header.match(BEARER_HEADER_RE);
  const token = match?.[1] || '';

  const valid =
    Boolean(token) &&
    crypto.timingSafeEqual(sha256(token), sha256(expected));

  if (!valid) {
    // Track failed attempts in a stricter 5-minute lockout window
    const lockedOut = checkSwitchRateLimit(req, 'admin_fail', 6, 5 * 60_000);
    recordAdminAudit(
      'system',
      'auth.denied',
      getClientIpForLog(req),
      lockedOut ? 'Rate-limited after repeated failed admin auth attempts' : 'Invalid admin token'
    );
    if (lockedOut) return lockedOut;
    return NextResponse.json(
      { ok: false, error: 'Not allowed' },
      { status: 401 }
    );
  }

  return null;
}

export function maskAccountNumber(acct: string | null | undefined): string | null {
  const clean = (acct || '').trim();
  if (!clean) return null;
  if (clean.length <= 4) return '****';
  return `****${clean.slice(-4)}`;
}
