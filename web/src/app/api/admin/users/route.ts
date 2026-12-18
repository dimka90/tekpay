import { NextRequest, NextResponse } from 'next/server';
import { requireAdminAuth } from '@/lib/admin';
import { listAllHandles } from '@/lib/handles';
import { explorerTxUrl, ME_MAINNET_EXPLORER_URL } from '@/lib/me-network';
import { listAllShopOrders } from '@/lib/orders';
import { listAllPilotClaims, sanitizePublicClaim } from '@/lib/pilot-claims';
import { listAllMerchantShops } from '@/lib/shops';
import { sanitizeTrustedExplorerUrl } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = requireAdminAuth(req);
  if (denied) return denied;

  const q = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase();

  const claims = listAllPilotClaims()
    .map((c) => {
      const pub = sanitizePublicClaim(c);
      const rawUrl = c.txHash
        ? c.network === 'mainnet'
          ? `${ME_MAINNET_EXPLORER_URL}/tx/${c.txHash}`
          : explorerTxUrl(c.txHash)
        : null;
      return {
        ...pub,
        payoutWallet: c.payoutWallet,
        kycLevel: c.kycLevel || null,
        explorerUrl: sanitizeTrustedExplorerUrl(rawUrl),
      };
    })
    .filter((c) => {
      if (!q) return true;
      return [c.handle || '', c.meIdMasked, c.payoutWallet || '', c.network, c.status]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });

  // Aggregate unique active wallets across handles, shops, and orders
  const walletMap = new Map<
    string,
    {
      wallet: string;
      handle: string | null;
      displayName: string | null;
      verified: boolean;
      shops: number;
      ordersReceived: number;
      volumeUsd: number;
      firstSeen: string;
    }
  >();

  const ensureWallet = (addr: string, createdAt: string) => {
    const key = addr.toLowerCase();
    let row = walletMap.get(key);
    if (!row) {
      row = {
        wallet: addr,
        handle: null,
        displayName: null,
        verified: false,
        shops: 0,
        ordersReceived: 0,
        volumeUsd: 0,
        firstSeen: createdAt,
      };
      walletMap.set(key, row);
    }
    return row;
  };

  for (const h of listAllHandles()) {
    if (!h.wallet) continue;
    const row = ensureWallet(h.wallet, h.createdAt);
    row.handle = row.handle || `@${h.handle}`;
    row.displayName = row.displayName || h.displayName;
    row.verified = row.verified || h.verified;
  }
  for (const s of listAllMerchantShops()) {
    const row = ensureWallet(s.ownerWallet, s.createdAt);
    row.shops += 1;
    if (s.ownerHandle && !row.handle) row.handle = `@${s.ownerHandle}`;
  }
  for (const o of listAllShopOrders()) {
    const row = ensureWallet(o.merchantWallet, o.createdAt);
    row.ordersReceived += 1;
    row.volumeUsd += o.amountUsd || 0;
  }

  const wallets = [...walletMap.values()]
    .map((w) => ({ ...w, volumeUsd: Number(w.volumeUsd.toFixed(2)) }))
    .filter((w) => {
      if (!q) return true;
      return [w.wallet, w.handle || '', w.displayName || '']
        .join(' ')
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => Date.parse(b.firstSeen) - Date.parse(a.firstSeen));

  return NextResponse.json({
    ok: true,
    claims,
    wallets,
  });
}
