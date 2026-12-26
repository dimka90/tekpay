import { NextRequest, NextResponse } from 'next/server';
import { requireAdminAuth } from '@/lib/admin';
import { listAllSwitchOnrampOrders } from '@/lib/bsc-auto-bridge';
import { listAllHandles } from '@/lib/handles';
import { listAllMeWithdrawOrders } from '@/lib/me-cosmos-withdraw';
import { canonicalWalletKey } from '@/lib/me-tx-intents';
import { explorerTxUrl } from '@/lib/me-network';
import { listAllShopOrders } from '@/lib/orders';
import { listAllPilotClaims, sanitizePublicClaim } from '@/lib/pilot-claims';
import { listAllMerchantShops } from '@/lib/shops';
import { sanitizeTrustedExplorerUrl } from '@/lib/switch-guard';
import { listAllRegisteredUsers } from '@/lib/users';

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
        ? explorerTxUrl(c.txHash, c.network === 'mainnet' ? 'mainnet' : 'testnet')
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

  // Aggregate ALL unique users across logins, handles, shops, deposits, withdrawals, shop orders, and pilot claims
  const walletMap = new Map<
    string,
    {
      wallet: string;
      email: string | null;
      provider: string | null;
      handle: string | null;
      displayName: string | null;
      verified: boolean;
      shops: number;
      ordersReceived: number;
      volumeUsd: number;
      signInCount: number;
      firstSeen: string;
      lastSeen: string;
    }
  >();

  const ensureWallet = (addr: string, createdAt: string) => {
    const key = canonicalWalletKey(addr) || addr.trim().toLowerCase();
    let row = walletMap.get(key);
    if (!row) {
      row = {
        wallet: addr.trim(),
        email: null,
        provider: null,
        handle: null,
        displayName: null,
        verified: false,
        shops: 0,
        ordersReceived: 0,
        volumeUsd: 0,
        signInCount: 0,
        firstSeen: createdAt,
        lastSeen: createdAt,
      };
      walletMap.set(key, row);
    } else {
      if (Date.parse(createdAt) < Date.parse(row.firstSeen)) {
        row.firstSeen = createdAt;
      }
      if (Date.parse(createdAt) > Date.parse(row.lastSeen)) {
        row.lastSeen = createdAt;
      }
    }
    return row;
  };

  for (const u of listAllRegisteredUsers()) {
    if (!u.address) continue;
    const row = ensureWallet(u.address, u.firstSeen);
    row.email = row.email || u.email;
    row.provider = row.provider || u.provider;
    row.displayName = row.displayName || u.email;
    row.verified = row.verified || u.verified;
    row.signInCount = Math.max(row.signInCount, u.signInCount || 1);
    if (Date.parse(u.lastSeen) > Date.parse(row.lastSeen)) {
      row.lastSeen = u.lastSeen;
    }
  }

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

  for (const c of listAllPilotClaims()) {
    if (!c.payoutWallet) continue;
    const row = ensureWallet(c.payoutWallet, c.claimedAt);
    if (c.handle && !row.handle) row.handle = `@${c.handle}`;
    row.verified = row.verified || c.status === 'settled_onchain';
  }

  const switchOrders = listAllSwitchOnrampOrders();
  const switchKeys = new Set<string>();
  for (const o of switchOrders) {
    if (o.reference) switchKeys.add(o.reference.toLowerCase());
    if (o.bridgeTxHash) switchKeys.add(o.bridgeTxHash.toLowerCase());
    const destWallet = o.userDestHex || o.userDestMe;
    if (!destWallet) continue;
    const row = ensureWallet(destWallet, o.createdAt);
    const settled =
      (o.bridgeStatus === 'bridged' && Boolean(o.bridgeTxHash)) ||
      (o.deliveryMode === 'direct-bsc' && o.switchStatus === 'completed');
    if (settled) {
      row.ordersReceived += 1;
      const usdVal = Number(o.bridgedUsdt) || Number(o.expectedUsdt) || 0;
      if (Number.isFinite(usdVal) && usdVal > 0) {
        row.volumeUsd += usdVal;
      }
    }
  }

  for (const w of listAllMeWithdrawOrders()) {
    if (!w.treasuryMeAddress) continue;
    const row = ensureWallet(w.treasuryMeAddress, w.createdAt);
    if (w.status === 'completed') {
      row.ordersReceived += 1;
      row.volumeUsd += Number(w.amountUsdt) || 0;
    }
  }

  for (const o of listAllShopOrders()) {
    const tx = (o.txHash || '').trim().toLowerCase();
    if (tx && switchKeys.has(tx)) continue;
    if (o.merchantWallet) {
      const row = ensureWallet(o.merchantWallet, o.createdAt);
      row.ordersReceived += 1;
      row.volumeUsd += o.amountUsd || 0;
    }
    if (o.payerWallet) {
      ensureWallet(o.payerWallet, o.createdAt);
    }
  }

  const wallets = [...walletMap.values()]
    .map((w) => ({ ...w, volumeUsd: Number(w.volumeUsd.toFixed(2)) }))
    .filter((w) => {
      if (!q) return true;
      return [w.wallet, w.email || '', w.provider || '', w.handle || '', w.displayName || '']
        .join(' ')
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen));

  return NextResponse.json({
    ok: true,
    claims,
    wallets,
  });
}
