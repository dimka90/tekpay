import { NextRequest, NextResponse } from 'next/server';
import {
  getAllAdminSwitches,
  maskAccountNumber,
  requireAdminAuth,
} from '@/lib/admin';
import {
  getBscRelayerFullHealth,
  listAllSwitchOnrampOrders,
} from '@/lib/bsc-auto-bridge';
import { listAllHandles } from '@/lib/handles';
import { listAllMeWithdrawOrders } from '@/lib/me-cosmos-withdraw';
import { listAllShopOrders } from '@/lib/orders';
import { getPilotConfig, listAllPilotClaims } from '@/lib/pilot-claims';
import { isSwitchConfigured } from '@/lib/switch';
import {
  formatSwitchCurrency,
  getSwitchCountry,
  SWITCH_AFRICAN_COUNTRIES,
} from '@/lib/switch-countries';
import { sanitizeTrustedExplorerUrl } from '@/lib/switch-guard';
import { listAllMerchantShops } from '@/lib/shops';
import { getTestnetRelayerHealth } from '@/lib/testnet-relayer';
import { listAllRegisteredUsers } from '@/lib/users';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function lagosDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function buildLast14Days(): string[] {
  const days: string[] = [];
  const now = Date.now();
  for (let i = 13; i >= 0; i--) {
    days.push(lagosDateKey(new Date(now - i * 86_400_000)));
  }
  return days;
}

export async function GET(req: NextRequest) {
  const denied = requireAdminAuth(req);
  if (denied) return denied;

  const [bscRelayer, testnetRelayer] = await Promise.all([
    getBscRelayerFullHealth(),
    getTestnetRelayerHealth(),
  ]);

  const switchOrders = listAllSwitchOnrampOrders();
  const shopOrders = listAllShopOrders();
  const shops = listAllMerchantShops();
  const handles = listAllHandles();
  const claims = listAllPilotClaims();
  const pilotCfg = getPilotConfig();
  const switches = getAllAdminSwitches();

  const nowMs = Date.now();
  const dayMs = 86_400_000;

  // Deduplicate live Switch shop checkouts so a checkout that creates both a
  // SwitchOnrampOrder and a ShopOrderRecord is NEVER double-counted in totals/charts.
  const switchKeys = new Set<string>();
  for (const o of switchOrders) {
    if (o.reference) switchKeys.add(o.reference.toLowerCase());
    if (o.bridgeTxHash) switchKeys.add(o.bridgeTxHash.toLowerCase());
  }
  const dedupedShopOrders = shopOrders.filter((o) => {
    const tx = (o.txHash || '').trim().toLowerCase();
    return !tx || !switchKeys.has(tx);
  });

  // Only count genuine on-chain/settled Switch orders in volume metrics
  // (manual resolutions without a txHash do not inflate settled volume).
  const completedSwitch = switchOrders.filter(
    (o) =>
      (o.bridgeStatus === 'bridged' && Boolean(o.bridgeTxHash)) ||
      (o.deliveryMode === 'direct-bsc' && o.switchStatus === 'completed')
  );
  const completedShop = dedupedShopOrders.filter(
    (o) => o.status === 'Paid' || o.status === 'Escrow Protected'
  );

  const safeNum = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  const switchVolUsd = completedSwitch.reduce(
    (sum, o) => sum + (safeNum(o.bridgedUsdt) || safeNum(o.expectedUsdt)),
    0
  );
  const shopVolUsd = completedShop.reduce(
    (sum, o) => sum + safeNum(o.amountUsd),
    0
  );

  const isWithinLast24h = (iso: string) => {
    const age = nowMs - Date.parse(iso);
    return Number.isFinite(age) && age >= 0 && age <= dayMs;
  };

  const last24hSwitch = completedSwitch.filter((o) => isWithinLast24h(o.createdAt));
  const last24hShop = completedShop.filter((o) => isWithinLast24h(o.createdAt));
  const last24hCount = last24hSwitch.length + last24hShop.length;
  const last24hUsd =
    last24hSwitch.reduce(
      (s, o) => s + (safeNum(o.bridgedUsdt) || safeNum(o.expectedUsdt)),
      0
    ) + last24hShop.reduce((s, o) => s + safeNum(o.amountUsd), 0);

  const openOrders = switchOrders
    .filter(
      (o) =>
        !o.manuallyResolvedAt &&
        (o.bridgeStatus === 'failed' ||
          o.bridgeStatus === 'submitted' ||
          o.bridgeStatus === 'bridging' ||
          (o.switchStatus !== 'failed' &&
            o.switchStatus !== 'expired' &&
            o.bridgeStatus !== 'bridged' &&
            !(o.deliveryMode === 'direct-bsc' && o.switchStatus === 'completed')))
    )
    .slice(0, 100);

  const needsAttention = switchOrders.filter(
    (o) =>
      !o.manuallyResolvedAt &&
      (o.bridgeStatus === 'failed' ||
        (o.switchStatus === 'completed' &&
          o.deliveryMode === 'auto-bridge' &&
          o.bridgeStatus !== 'bridged'))
  ).length;

  // Build 14-day Lagos-time bar chart series (exact 10kobo pattern)
  const dayKeys = buildLast14Days();
  const dailyMap = new Map<
    string,
    { day: string; orders: number; volumeUsd: number; shopsAndTags: number }
  >(
    dayKeys.map((day) => [day, { day, orders: 0, volumeUsd: 0, shopsAndTags: 0 }])
  );

  for (const o of completedSwitch) {
    const slot = dailyMap.get(lagosDateKey(o.createdAt));
    if (slot) {
      slot.orders += 1;
      slot.volumeUsd += Number(o.bridgedUsdt) || o.expectedUsdt || 0;
    }
  }
  for (const o of completedShop) {
    const slot = dailyMap.get(lagosDateKey(o.createdAt));
    if (slot) {
      slot.orders += 1;
      slot.volumeUsd += o.amountUsd || 0;
    }
  }
  for (const s of shops) {
    const slot = dailyMap.get(lagosDateKey(s.createdAt));
    if (slot) slot.shopsAndTags += 1;
  }
  for (const h of handles) {
    if (!h.immutable) {
      const slot = dailyMap.get(lagosDateKey(h.createdAt));
      if (slot) slot.shopsAndTags += 1;
    }
  }

  const uniqueUsers = new Set<string>();
  for (const u of listAllRegisteredUsers()) uniqueUsers.add(u.address.toLowerCase());
  for (const h of handles) if (h.wallet) uniqueUsers.add(h.wallet.toLowerCase());
  for (const s of shops) if (s.ownerWallet) uniqueUsers.add(s.ownerWallet.toLowerCase());
  for (const o of switchOrders) {
    const w = o.userDestHex || o.userDestMe;
    if (w) uniqueUsers.add(w.toLowerCase());
  }
  for (const o of shopOrders) {
    if (o.merchantWallet) uniqueUsers.add(o.merchantWallet.toLowerCase());
    if (o.payerWallet) uniqueUsers.add(o.payerWallet.toLowerCase());
  }
  for (const c of claims) if (c.payoutWallet) uniqueUsers.add(c.payoutWallet.toLowerCase());
  for (const w of listAllMeWithdrawOrders()) {
    if (w.treasuryMeAddress) uniqueUsers.add(w.treasuryMeAddress.toLowerCase());
  }

  return NextResponse.json({
    ok: true,
    mode: isSwitchConfigured() ? 'live+testnet' : 'testnet',
    switches,
    totals: {
      usersCount: uniqueUsers.size,
      totalCompletedOrders: completedSwitch.length + completedShop.length,
      totalVolumeUsd: Number((switchVolUsd + shopVolUsd).toFixed(2)),
      switchOrdersCount: switchOrders.length,
      shopOrdersCount: shopOrders.length,
      shopsCount: shops.length,
      handlesCount: handles.length,
      pilotClaimsCount: claims.length,
      pilotMaxClaims: pilotCfg.maxClaims,
      needsAttention,
      countriesCount: SWITCH_AFRICAN_COUNTRIES.length,
      last24hOrders: last24hCount,
      last24hUsd: Number(last24hUsd.toFixed(2)),
    },
    relayers: {
      switchConfigured: isSwitchConfigured(),
      bscAutoBridge: bscRelayer,
      testnetMinter: testnetRelayer,
    },
    days: [...dailyMap.values()].map((d) => ({
      ...d,
      volumeUsd: Number(d.volumeUsd.toFixed(2)),
    })),
    openOrders: openOrders.map((o) => {
      const cfg = getSwitchCountry(o.country || 'NG');
      return {
        reference: o.reference,
        country: cfg.name,
        countryCode: cfg.code,
        channel: cfg.channelLabel,
        localAmount: formatSwitchCurrency(o.sourceAmount ?? o.amountNgn, cfg),
        expectedUsdt: o.expectedUsdt,
        bridgedUsdt: o.bridgedUsdt,
        userDestMe: o.userDestMe,
        deliveryMode: o.deliveryMode,
        bankName: o.bankName,
        accountMasked: maskAccountNumber(o.accountNumber),
        switchStatus: o.switchStatus,
        bridgeStatus: o.bridgeStatus,
        bridgeTxHash: o.bridgeTxHash,
        bridgeExplorerUrl: sanitizeTrustedExplorerUrl(o.bridgeExplorerUrl),
        bridgeError: o.bridgeError,
        bridgeAttempts: o.bridgeAttempts ?? 0,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
      };
    }),
  });
}
