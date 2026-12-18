import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { checkSwitchRateLimit } from './switch-guard';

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

const DATA_DIR = path.join(process.cwd(), '.tekpay-data');
const CONTROLS_FILE = path.join(DATA_DIR, 'admin-controls.json');
const AUDIT_FILE = path.join(DATA_DIR, 'admin-audit.json');
const MAX_AUDIT_ENTRIES = 200;

let memorySwitches: Record<AdminSwitchName, boolean> | null = null;
let memoryAudit: AdminAuditEntry[] | null = null;

function defaultSwitches(): Record<AdminSwitchName, boolean> {
  return {
    switch_onramp: false,
    switch_offramp: false,
    auto_bridge: false,
    paystack_testnet: false,
  };
}

function loadSwitches(): Record<AdminSwitchName, boolean> {
  if (memorySwitches) return memorySwitches;
  const base = defaultSwitches();
  try {
    if (fs.existsSync(CONTROLS_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(CONTROLS_FILE, 'utf8')
      ) as Record<string, unknown>;
      for (const name of ADMIN_SWITCH_NAMES) {
        if (typeof parsed?.[name] === 'boolean') {
          base[name] = parsed[name] as boolean;
        }
      }
    }
  } catch {
    // Graceful fallback
  }
  memorySwitches = base;
  return base;
}

function persistSwitches(state: Record<AdminSwitchName, boolean>) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${CONTROLS_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, CONTROLS_FILE);
  } catch {
    // Graceful fallback
  }
}

export function getAllAdminSwitches(): Record<AdminSwitchName, boolean> {
  return { ...loadSwitches() };
}

export function isRailPaused(name: AdminSwitchName): boolean {
  return Boolean(loadSwitches()[name]);
}

export function setAdminSwitch(
  name: AdminSwitchName,
  paused: boolean
): Record<AdminSwitchName, boolean> {
  const current = loadSwitches();
  current[name] = paused;
  persistSwitches(current);
  return { ...current };
}

function loadAudit(): AdminAuditEntry[] {
  if (memoryAudit) return memoryAudit;
  let entries: AdminAuditEntry[] = [];
  try {
    if (fs.existsSync(AUDIT_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        entries = parsed as AdminAuditEntry[];
      }
    }
  } catch {
    entries = [];
  }
  memoryAudit = entries;
  return entries;
}

function persistAudit(entries: AdminAuditEntry[]) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${AUDIT_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify(entries.slice(0, MAX_AUDIT_ENTRIES), null, 2),
      'utf8'
    );
    fs.renameSync(tmp, AUDIT_FILE);
  } catch {
    // Graceful fallback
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
  const list = loadAudit();
  list.unshift(entry);
  if (list.length > MAX_AUDIT_ENTRIES) list.length = MAX_AUDIT_ENTRIES;
  persistAudit(list);
  return entry;
}

export function listAdminAudit(): AdminAuditEntry[] {
  return [...loadAudit()];
}

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Shared Bearer admin token guard (identical fail-closed pattern to 10kobo).
 * Refuses everyone when ADMIN_TOKEN is unset.
 */
export function requireAdminAuth(req: NextRequest): NextResponse | null {
  const limited = checkSwitchRateLimit(req, 'config', 30);
  if (limited) return limited;

  const expected = (process.env.ADMIN_TOKEN || '').trim();
  if (!expected) {
    return NextResponse.json(
      { ok: false, error: 'Admin console is disabled (ADMIN_TOKEN not set).' },
      { status: 503 }
    );
  }

  const header = req.headers.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (
    scheme !== 'Bearer' ||
    !token ||
    !crypto.timingSafeEqual(sha256(token), sha256(expected))
  ) {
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
