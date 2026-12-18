import type { MerchantShop } from './shops';

const STORAGE_PREFIX = 'tekpay_my_shops_v1:';

function storageKey(wallet: string): string {
  return `${STORAGE_PREFIX}${wallet.trim().toLowerCase()}`;
}

export function loadCachedShops(wallet: string | null | undefined): MerchantShop[] {
  if (!wallet || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey(wallet));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as MerchantShop[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedShops(
  wallet: string | null | undefined,
  shops: MerchantShop[]
): void {
  if (!wallet || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(wallet), JSON.stringify(shops));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Loads the signed-in user's shops from `/api/shops?mine=1`.
 * If the server restarted (ephemeral container redeploy) and has 0 shops while
 * the user's browser still has their published shops cached, automatically
 * re-hydrates them on the server so their shops & public URLs never vanish.
 */
export async function fetchAndSyncMyShops(
  wallet: string
): Promise<MerchantShop[]> {
  try {
    const res = await fetch('/api/shops?mine=1', { cache: 'no-store' });
    const data = await res.json();
    const serverShops: MerchantShop[] = Array.isArray(data?.shops)
      ? data.shops
      : data?.shop
        ? [data.shop]
        : [];

    if (serverShops.length > 0) {
      saveCachedShops(wallet, serverShops);
      return serverShops;
    }

    const cached = loadCachedShops(wallet);
    if (cached.length === 0) return [];

    // Re-hydrate cached shops onto the fresh server instance
    let latest: MerchantShop[] = [];
    for (const s of cached) {
      const syncRes = await fetch('/api/shops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopId: s.id,
          name: s.name,
          slug: s.slug,
          tagline: s.tagline,
          category: s.category,
          defaultToken: s.defaultToken,
          products: s.products,
        }),
      });
      if (syncRes.ok) {
        const syncData = await syncRes.json();
        if (Array.isArray(syncData?.shops)) {
          latest = syncData.shops as MerchantShop[];
        }
      }
    }
    if (latest.length > 0) {
      saveCachedShops(wallet, latest);
      return latest;
    }
    return cached;
  } catch {
    return loadCachedShops(wallet);
  }
}
