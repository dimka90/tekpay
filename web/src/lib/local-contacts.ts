/**
 * Private per-user TekPay contact aliases stored strictly in browser localStorage.
 * Keeps personal nicknames (`@shaaibu`, `@landlord`, etc.) private to the user's
 * own device so nobody can squat common names in the global @handle directory.
 */

export interface SavedLocalContact {
  alias: string; // normalized lowercase without '@'
  displayName: string;
  wallet: string;
  meAddress?: string | null;
  meId?: string | null;
  savedAt: string;
}

const STORAGE_PREFIX = 'tekpay.contacts.v1.';

function keyFor(ownerWallet?: string | null): string {
  return `${STORAGE_PREFIX}${(ownerWallet || 'guest').toLowerCase()}`;
}

export function normalizeAlias(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function loadLocalContacts(ownerWallet?: string | null): SavedLocalContact[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(keyFor(ownerWallet));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedLocalContact[]) : [];
  } catch {
    return [];
  }
}

export function findLocalContact(
  ownerWallet: string | null | undefined,
  query: string
): SavedLocalContact | null {
  const clean = normalizeAlias(query);
  if (!clean) return null;
  const list = loadLocalContacts(ownerWallet);
  return (
    list.find(
      (c) =>
        c.alias === clean ||
        c.wallet.toLowerCase() === query.trim().toLowerCase()
    ) || null
  );
}

export function saveLocalContact(
  ownerWallet: string | null | undefined,
  input: {
    alias: string;
    displayName?: string;
    wallet: string;
    meAddress?: string | null;
    meId?: string | null;
  }
): { ok: true; contact: SavedLocalContact } | { ok: false; error: string } {
  const alias = normalizeAlias(input.alias);
  if (!/^[a-z0-9_]{2,20}$/.test(alias)) {
    return {
      ok: false,
      error: 'Use 2–20 lowercase letters, numbers, or underscores for a saved @tag.',
    };
  }
  if (!/^0x[a-fA-F0-9]{40}$/.test(input.wallet)) {
    return { ok: false, error: 'Valid 0x wallet address required.' };
  }

  const list = loadLocalContacts(ownerWallet).filter((c) => c.alias !== alias);
  const contact: SavedLocalContact = {
    alias,
    displayName: (input.displayName || `@${alias}`).trim(),
    wallet: input.wallet,
    meAddress: input.meAddress || null,
    meId: input.meId || null,
    savedAt: new Date().toISOString(),
  };
  const next = [contact, ...list].slice(0, 50);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(keyFor(ownerWallet), JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return { ok: true, contact };
}
