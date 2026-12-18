import { NextRequest, NextResponse } from 'next/server';
import { maskAccountNumber, requireAdminAuth } from '@/lib/admin';
import { listAllSwitchOnrampOrders } from '@/lib/bsc-auto-bridge';
import { explorerTxUrl } from '@/lib/me-network';
import { listAllShopOrders } from '@/lib/orders';
import { formatSwitchCurrency, getSwitchCountry } from '@/lib/switch-countries';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = requireAdminAuth(req);
  if (denied) return denied;

  const q = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase();
  const kindFilter = (req.nextUrl.searchParams.get('kind') || '').trim();
  const statusFilter = (req.nextUrl.searchParams.get('status') || '').trim().toLowerCase();

  const switchRows = listAllSwitchOnrampOrders().map((o) => {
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

    return {
      id: o.reference,
      kind: 'switch_deposit',
      channel: `${cfg.name} · ${cfg.channelLabel}`,
      status: unifiedStatus,
      detailStatus: `${o.switchStatus} / ${o.bridgeStatus}`,
      amountLocal: formatSwitchCurrency(o.sourceAmount ?? o.amountNgn, cfg),
      amountUsd: `${(Number(o.bridgedUsdt) || o.expectedUsdt).toFixed(2)} USDT`,
      to: o.userDestMe,
      from: `${o.bankName}${maskAccountNumber(o.accountNumber) ? ` ${maskAccountNumber(o.accountNumber)}` : ''}`,
      txHash: o.bridgeTxHash,
      explorerUrl: o.bridgeExplorerUrl,
      reason: o.bridgeError,
      createdAt: o.createdAt,
    };
  });

  const shopRows = listAllShopOrders().map((o) => {
    const unifiedStatus =
      o.status === 'Paid' || o.status === 'Escrow Protected'
        ? 'completed'
        : o.status === 'Pending'
          ? 'processing'
          : 'sandbox';
    return {
      id: o.orderId || o.id,
      kind: 'shop_order',
      channel: `${o.method} · ${o.channel}`,
      status: unifiedStatus,
      detailStatus: o.status,
      amountLocal: o.amountLabel,
      amountUsd: `$${o.amountUsd.toFixed(2)}`,
      to: `${o.shopName} (${o.itemName})`,
      from: o.payerWallet || 'Guest shopper',
      txHash: o.txHash || null,
      explorerUrl:
        o.explorerUrl ||
        (o.txHash && o.txHash.startsWith('0x') ? explorerTxUrl(o.txHash) : null),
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
