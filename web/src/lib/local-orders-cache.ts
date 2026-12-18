import type { ShopOrderRecord } from './orders';

const ORDERS_CACHE_KEY = 'tekpay.merchant.orders.v1';
const MAX_LOCAL_ORDERS = 100;

export function readLocalMerchantOrders(wallet: string): ShopOrderRecord[] {
  if (typeof window === 'undefined' || !wallet) return [];
  try {
    const raw = window.localStorage.getItem(ORDERS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const norm = wallet.toLowerCase();
    return (parsed as ShopOrderRecord[])
      .filter(
        (o) =>
          o &&
          typeof o.merchantWallet === 'string' &&
          o.merchantWallet.toLowerCase() === norm
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } catch {
    return [];
  }
}

export function saveLocalMerchantOrder(order: ShopOrderRecord) {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(ORDERS_CACHE_KEY);
    const prev: ShopOrderRecord[] = raw ? JSON.parse(raw) : [];
    const next = [
      order,
      ...prev.filter(
        (o) =>
          !(
            o.merchantWallet.toLowerCase() === order.merchantWallet.toLowerCase() &&
            (o.orderId === order.orderId ||
              (order.txHash &&
                o.txHash &&
                o.txHash.toLowerCase() === order.txHash.toLowerCase()))
          )
      ),
    ].slice(0, MAX_LOCAL_ORDERS);
    window.localStorage.setItem(ORDERS_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeMerchantOrders(
  serverOrders: ShopOrderRecord[],
  localOrders: ShopOrderRecord[]
): ShopOrderRecord[] {
  const byKey = new Map<string, ShopOrderRecord>();
  for (const o of [...serverOrders, ...localOrders]) {
    const key = o.txHash
      ? `tx:${o.txHash.toLowerCase()}`
      : `ord:${o.merchantWallet.toLowerCase()}:${o.orderId}`;
    const existing = byKey.get(key);
    // Prefer recorded metadata (itemName, shopName) over bare onchain log entries
    if (!existing || (existing.source === 'onchain' && o.source !== 'onchain')) {
      byKey.set(key, o);
    }
  }
  return [...byKey.values()].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
}
