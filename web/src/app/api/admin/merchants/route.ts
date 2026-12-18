import { NextRequest, NextResponse } from 'next/server';
import { requireAdminAuth } from '@/lib/admin';
import { listAllHandles, maskIdentifier } from '@/lib/handles';
import { listAllShopOrders } from '@/lib/orders';
import { listAllMerchantShops } from '@/lib/shops';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = requireAdminAuth(req);
  if (denied) return denied;

  const shops = listAllMerchantShops();
  const handles = listAllHandles();
  const orders = listAllShopOrders();

  const ordersByWallet = new Map<string, { count: number; volumeUsd: number }>();
  for (const ord of orders) {
    const key = ord.merchantWallet.toLowerCase();
    const prev = ordersByWallet.get(key) || { count: 0, volumeUsd: 0 };
    prev.count += 1;
    prev.volumeUsd += ord.amountUsd || 0;
    ordersByWallet.set(key, prev);
  }

  return NextResponse.json({
    ok: true,
    shops: shops.map((s) => {
      const stats = ordersByWallet.get(s.ownerWallet.toLowerCase()) || {
        count: 0,
        volumeUsd: 0,
      };
      return {
        id: s.id,
        slug: s.slug,
        name: s.name,
        category: s.category,
        ownerWallet: s.ownerWallet,
        ownerHandle: s.ownerHandle || null,
        defaultToken: s.defaultToken,
        productsCount: s.products.length,
        ordersCount: stats.count,
        volumeUsd: Number(stats.volumeUsd.toFixed(2)),
        createdAt: s.createdAt,
      };
    }),
    handles: handles.map((h) => ({
      handle: h.handle,
      displayName: h.displayName,
      kind: h.kind,
      wallet: h.wallet,
      meIdMasked: maskIdentifier(h.meId),
      verified: h.verified,
      network: h.verifiedNetwork || '—',
      createdAt: h.createdAt,
    })),
  });
}
