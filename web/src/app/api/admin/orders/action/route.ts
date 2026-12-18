import { NextRequest, NextResponse } from 'next/server';
import { isRailPaused, recordAdminAudit, requireAdminAuth } from '@/lib/admin';
import {
  advanceSwitchStatus,
  getSwitchOnrampOrder,
  patchSwitchOnrampOrder,
  triggerAutoBridgeForOrder,
} from '@/lib/bsc-auto-bridge';
import { bscScanTxUrl } from '@/lib/me-bridge';
import { getSwitchPaymentStatus, isSwitchConfigured } from '@/lib/switch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

export async function POST(req: NextRequest) {
  const denied = requireAdminAuth(req);
  if (denied) return denied;

  let body: {
    reference?: string;
    action?: 'reconcile' | 'resolve';
    status?: 'bridged' | 'failed';
    note?: string;
    txHash?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  try {
    const reference = String(body.reference || '').trim();
    const existing = getSwitchOnrampOrder(reference);
    if (!existing) {
      return NextResponse.json(
        { ok: false, error: 'Switch deposit order not found.' },
        { status: 404 }
      );
    }

    if (body.action === 'reconcile') {
      if (!isSwitchConfigured()) {
        return NextResponse.json(
          { ok: false, error: 'Switch API key is not configured.' },
          { status: 503 }
        );
      }
      const status = await getSwitchPaymentStatus(reference);

      // Reload freshest persisted order AFTER await so concurrent submitted/bridgeTxHash
      // updates from the relayer or webhook are NEVER clobbered.
      let updated = patchSwitchOnrampOrder(reference, (fresh) => ({
        ...fresh,
        switchStatus: advanceSwitchStatus(fresh.switchStatus, status.normalized),
        updatedAt: new Date().toISOString(),
      }));
      if (!updated) {
        return NextResponse.json(
          { ok: false, error: 'Switch deposit order not found.' },
          { status: 404 }
        );
      }

      const autoBridgePaused = isRailPaused('auto_bridge');
      if (
        updated.switchStatus === 'completed' &&
        updated.deliveryMode === 'auto-bridge' &&
        !updated.manuallyResolvedAt &&
        updated.bridgeStatus !== 'bridged'
      ) {
        // triggerAutoBridgeForOrder reconciles submitted receipts safely and
        // ALWAYS enforces the auto_bridge emergency kill-switch before sending.
        const bridged = await triggerAutoBridgeForOrder(
          reference,
          status.destinationAmount,
          { forceRetry: true }
        );
        if (bridged) updated = bridged;
      }

      recordAdminAudit(
        'admin',
        'order.reconciled',
        reference,
        `Switch: ${updated.switchStatus}, Bridge: ${updated.bridgeStatus}${
          autoBridgePaused && updated.bridgeStatus !== 'bridged'
            ? ' (auto_bridge paused)'
            : ''
        }`
      );
      return NextResponse.json({
        ok: true,
        reference,
        switchStatus: updated.switchStatus,
        bridgeStatus: updated.bridgeStatus,
        bridgeTxHash: updated.bridgeTxHash,
        autoBridgePaused,
      });
    }

    if (body.action === 'resolve') {
      const targetStatus = body.status;
      const note = String(body.note || '').trim().slice(0, 300);
      const rawTxHash = typeof body.txHash === 'string' ? body.txHash.trim() : '';
      if (
        (targetStatus !== 'bridged' && targetStatus !== 'failed') ||
        note.length < 3
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Provide a valid resolution status and a short note (3+ chars).',
          },
          { status: 400 }
        );
      }
      if (rawTxHash && !TX_HASH_RE.test(rawTxHash)) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Optional transaction hash must be a valid 0x 64-hex hash.',
          },
          { status: 400 }
        );
      }

      const current = getSwitchOnrampOrder(reference);
      if (!current) {
        return NextResponse.json(
          { ok: false, error: 'Switch deposit order not found.' },
          { status: 404 }
        );
      }
      if (current.manuallyResolvedAt) {
        return NextResponse.json(
          { ok: false, error: 'This order was already manually resolved.' },
          { status: 409 }
        );
      }
      if (current.bridgeStatus === 'bridged' && current.bridgeTxHash) {
        return NextResponse.json(
          {
            ok: false,
            error: 'This order is already confirmed bridged on-chain.',
          },
          { status: 409 }
        );
      }
      if (
        targetStatus === 'failed' &&
        current.bridgeStatus === 'submitted' &&
        current.bridgeTxHash
      ) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Transaction is still submitted on-chain. Run Reconcile first to verify its BSC receipt.',
          },
          { status: 409 }
        );
      }

      const prevBridgeStatus = current.bridgeStatus;
      const nowIso = new Date().toISOString();
      const updated = patchSwitchOnrampOrder(reference, (fresh) => ({
        ...fresh,
        bridgeStatus: targetStatus,
        bridgeTxHash: fresh.bridgeTxHash || (rawTxHash || null),
        bridgeExplorerUrl:
          fresh.bridgeExplorerUrl || (rawTxHash ? bscScanTxUrl(rawTxHash) : null),
        bridgeError: targetStatus === 'failed' ? note : null,
        manuallyResolvedAt: nowIso,
        manualResolutionNote: note,
        updatedAt: nowIso,
      }));
      if (!updated) {
        return NextResponse.json(
          { ok: false, error: 'Switch deposit order not found.' },
          { status: 404 }
        );
      }

      recordAdminAudit(
        'admin',
        `order.resolved_${targetStatus}`,
        reference,
        `${prevBridgeStatus} -> ${targetStatus}${
          rawTxHash ? ` (tx ${rawTxHash.slice(0, 12)}…)` : ''
        }: ${note}`
      );
      return NextResponse.json({
        ok: true,
        reference,
        bridgeStatus: updated.bridgeStatus,
        manuallyResolvedAt: updated.manuallyResolvedAt,
      });
    }

    return NextResponse.json(
      { ok: false, error: 'Invalid admin order action.' },
      { status: 400 }
    );
  } catch (err) {
    console.error('[admin/orders/action] Action failed:', err);
    return NextResponse.json(
      {
        ok: false,
        error: 'Could not complete admin order action right now.',
      },
      { status: 502 }
    );
  }
}
