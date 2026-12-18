import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface ShopProductItem {
  id: string;
  name: string;
  description: string;
  usdPrice: number;
  category: string;
  imageUrl?: string | null;
}

export interface MerchantShop {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  category: string;
  ownerWallet: string;
  ownerHandle?: string | null;
  defaultToken: 'tUSDT' | 'MEC';
  products: ShopProductItem[];
  createdAt: string;
  updatedAt: string;
}

const RESERVED_SLUGS = new Set([
  'new',
  'create',
  'edit',
  'admin',
  'api',
  'demo',
  'demo-shop',
  'kola',
  'tekpay',
  'settings',
]);

const DATA_DIR = path.join(process.cwd(), '.tekpay-data');
const SHOPS_FILE = path.join(DATA_DIR, 'shops.json');

let memoryShops: Map<string, MerchantShop> | null = null;

function ensureLoaded(): Map<string, MerchantShop> {
  if (memoryShops) return memoryShops;
  const map = new Map<string, MerchantShop>();
  try {
    if (fs.existsSync(SHOPS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SHOPS_FILE, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (
            item &&
            typeof item === 'object' &&
            typeof (item as MerchantShop).slug === 'string'
          ) {
            const shop = item as MerchantShop;
            map.set(shop.slug.toLowerCase(), shop);
          }
        }
      }
    }
  } catch {
    // Graceful fallback if filesystem unavailable
  }
  memoryShops = map;
  return map;
}

function persist(map: Map<string, MerchantShop>) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${SHOPS_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify([...map.values()], null, 2), 'utf8');
    fs.renameSync(tmp, SHOPS_FILE);
  } catch {
    // Graceful fallback on read-only containers
  }
}

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
}

export function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Allow only HTTPS URLs or safe local public paths (zero javascript:/data: XSS)
  if (/^https:\/\/[^\s"'<>]+$/i.test(trimmed)) return trimmed;
  if (/^\/[a-zA-Z0-9/_\-.]+$/.test(trimmed)) return trimmed;
  return null;
}

export function getShopBySlug(slug: string): MerchantShop | null {
  const norm = normalizeSlug(slug);
  if (!norm) return null;
  return ensureLoaded().get(norm) || null;
}

export function getShopByOwner(ownerWallet: string): MerchantShop | null {
  const lower = ownerWallet.trim().toLowerCase();
  if (!lower) return null;
  for (const shop of ensureLoaded().values()) {
    if (shop.ownerWallet.toLowerCase() === lower) return shop;
  }
  return null;
}

export function upsertMerchantShop(input: {
  slug: string;
  name: string;
  tagline?: string;
  category?: string;
  ownerWallet: string;
  ownerHandle?: string | null;
  defaultToken?: 'tUSDT' | 'MEC';
  products: Array<{
    id?: string;
    name: string;
    description?: string;
    usdPrice: number;
    category?: string;
    imageUrl?: string | null;
  }>;
}):
  | { ok: true; shop: MerchantShop }
  | { ok: false; error: string; status: number } {
  const slug = normalizeSlug(input.slug || input.name);
  if (!/^[a-z0-9-]{3,32}$/.test(slug)) {
    return {
      ok: false,
      error: 'Shop URL slug must be 3–32 lowercase letters, numbers, or hyphens.',
      status: 400,
    };
  }
  if (RESERVED_SLUGS.has(slug)) {
    return {
      ok: false,
      error: `"${slug}" is a reserved shop URL. Choose a different name.`,
      status: 400,
    };
  }

  const name = (input.name || '').trim();
  if (name.length < 2 || name.length > 60) {
    return {
      ok: false,
      error: 'Shop name must be between 2 and 60 characters.',
      status: 400,
    };
  }

  if (!/^0x[a-fA-F0-9]{40}$/.test(input.ownerWallet)) {
    return { ok: false, error: 'Valid merchant wallet required.', status: 400 };
  }

  const map = ensureLoaded();
  const existing = map.get(slug);
  if (
    existing &&
    existing.ownerWallet.toLowerCase() !== input.ownerWallet.toLowerCase()
  ) {
    return {
      ok: false,
      error: `The shop URL "/shop/${slug}" is already taken by another merchant.`,
      status: 409,
    };
  }

  if (!Array.isArray(input.products) || input.products.length === 0) {
    return {
      ok: false,
      error: 'Add at least 1 product to publish your shop.',
      status: 400,
    };
  }

  const cleanProducts: ShopProductItem[] = [];
  for (const raw of input.products.slice(0, 24)) {
    const pName = (raw.name || '').trim();
    const price = Number(raw.usdPrice);
    if (!pName || pName.length > 80) {
      return {
        ok: false,
        error: 'Each product needs a name (1–80 characters).',
        status: 400,
      };
    }
    if (!Number.isFinite(price) || price < 0.5 || price > 100_000) {
      return {
        ok: false,
        error: `Product "${pName}" must have a price between $0.50 and $100,000.`,
        status: 400,
      };
    }
    cleanProducts.push({
      id:
        raw.id && /^[a-zA-Z0-9_-]{2,36}$/.test(raw.id)
          ? raw.id
          : `prod_${crypto.randomUUID().slice(0, 8)}`,
      name: pName,
      description: (raw.description || '').trim().slice(0, 160),
      usdPrice: Number(price.toFixed(2)),
      category: (raw.category || 'General').trim().slice(0, 28) || 'General',
      imageUrl: sanitizeImageUrl(raw.imageUrl),
    });
  }

  // If this merchant previously used a different slug, migrate cleanly so they own 1 active storefront
  const previousOwn = getShopByOwner(input.ownerWallet);
  if (previousOwn && previousOwn.slug !== slug) {
    map.delete(previousOwn.slug);
  }

  const now = new Date().toISOString();
  const shop: MerchantShop = {
    id: existing?.id || previousOwn?.id || `shop_${crypto.randomUUID().slice(0, 8)}`,
    slug,
    name,
    tagline:
      (input.tagline || '').trim().slice(0, 140) ||
      'Verified ME Network storefront powered by TekPay.',
    category: (input.category || 'Commerce').trim().slice(0, 32) || 'Commerce',
    ownerWallet: input.ownerWallet,
    ownerHandle: input.ownerHandle || existing?.ownerHandle || null,
    defaultToken: input.defaultToken === 'MEC' ? 'MEC' : 'tUSDT',
    products: cleanProducts,
    createdAt: existing?.createdAt || previousOwn?.createdAt || now,
    updatedAt: now,
  };

  map.set(slug, shop);
  persist(map);
  return { ok: true, shop };
}
