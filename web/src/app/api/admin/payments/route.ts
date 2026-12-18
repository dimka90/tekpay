import { NextRequest, NextResponse } from 'next/server';
import { maskAccountNumber, requireAdminAuth } from '@/lib/admin';
import { listAllSwitchOnrampOrders } from '@/lib/bsc-auto-bridge';
import { explorerTxUrl } from '@/lib/me-network';
import { listAllShopOrders } from '@/lib/orders';
import { formatSwitchCurrency, getSwitchCountry } from '@/lib/switch-countries';
import { sanitizeTrustedExplorerUrl } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function formatSafeFixed(value: unknown, decimals = 2): string {
  const n = Number(value);
  return (Number.isFinite(n) ? n : 0).toFixed(decimals);
}

export async function GET(req: NextRequest) {
  const denied = requireAdminAuth(req);
  if (denied) return denied;

  const q = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase();
  const kindFilter = (req.nextUrl.searchParams.get('kind') || '').trim();
  const statusFilter = (req.nextUrl.searchParams.get('status') || '').trim().toLowerCase();

  const switchOrders = listAllSwitchOnrampOrders();
  const switchKeys = new Set<string>();
  for (const o of switchOrders) {
    if (o.reference) switchKeys.add(o.reference.toLowerCase());
    if (o.bridgeTxHash) switchKeys.add(o.bridgeTxHash.toLowerCase());
  }

  const switchRows = switchOrders.map((o) => {
    const cfg = getSwitchCountry(o.country || 'NG');
    const unifiedStatus =
      o.bridgeStatus === 'bridged'
        ? 'completed'
        : o.bridgeStatus === 'failed'
          ? 'failed'
          : o.bridgeStatus === 'submitted'
            ? 'submitted'
            : o.deliveryMode === 'direct-bsc' && o.switchStatus === 'completed'
              ? 'completed'
              : o.switchStatus;

    const bridgedNum = Number(o.bridgedUsdt);
    const usdVal =
      Number.isFinite(bridgedNum) && bridgedNum > 0
        ? bridgedNum
        : o.expectedUsdt;

    return {
      id: o.reference,
      kind: 'switch_deposit',
      channel: `${cfg.name} · ${cfg.channelLabel}`,
      status: unifiedStatus,
      detailStatus: `${o.switchStatus} / ${o.bridgeStatus}${
        o.manuallyResolvedAt ? ' (manual)' : ''
      }`,
      amountLocal: formatSwitchCurrency(o.sourceAmount ?? o.amountNgn, cfg),
      amountUsd: `${formatSafeFixed(usdVal)} USDT`,
      to: o.userDestMe,
      from: `${o.bankName}${maskAccountNumber(o.accountNumber) ? ` ${maskAccountNumber(o.accountNumber)}` : ''}`,
      txHash: o.bridgeTxHash,
      explorerUrl: sanitizeTrustedExplorerUrl(o.bridgeExplorerUrl),
      reason: o.bridgeError || o.manualResolutionNote || null,
      createdAt: o.createdAt,
    };
  });

  const shopRows = listAllShopOrders()
    .filter((o) => {
      // Avoid duplicating live Switch shop checkouts already listed under switch_deposit
      const tx = (o.txHash || '').trim().toLowerCase();
      return !tx || !switchKeys.has(tx);
    })
    .map((o) => {
      const unifiedStatus =
        o.status === 'Paid' || o.status === 'Escrow Protected'
          ? 'completed'
          : o.status === 'Pending'
            ? 'processing'
            : 'sandbox';
      const fallbackUrl =
        o.txHash && o.txHash.startsWith('0x') ? explorerTxUrl(o.txHash) : null;
      return {
        id: o.orderId || o.id,
        kind: 'shop_order',
        channel: `${o.method} · ${o.channel}`,
        status: unifiedStatus,
        detailStatus: o.status,
        amountLocal: o.amountLabel,
        amountUsd: `$${formatSafeFixed(o.amountUsd)}`,
        to: `${o.shopName} (${o.itemName})`,
        from: o.payerWallet || 'Guest shopper',
        txHash: o.txHash || null,
        explorerUrl: sanitizeTrustedExplorerUrl(o.explorerUrl || fallbackUrl),
        reason: null,
        createdAt: o.createdAt,
      };
    });

  const merged = [...switchRows, ...shopRows]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .filter((row) => {
      if (kindFilter && row.kind !== kindFilter) return false;
      if (statusFilter && row.status !== statusFilter) return false;
      if (!q) return true;
      const hay = [
        row.id,
        row.channel,
        row.to,
        row.from,
        row.amountLocal,
        row.txHash || '',
        row.status,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    })
    .slice(0, 300);

  return NextResponse.json({
    ok: true,
    payments: merged,
  });
}
