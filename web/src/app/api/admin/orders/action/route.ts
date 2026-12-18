import { NextRequest, NextResponse } from 'next/server';
import { recordAdminAudit, requireAdminAuth } from '@/lib/admin';
import {
  advanceSwitchStatus,
  getSwitchOnrampOrder,
  saveSwitchOnrampOrder,
  triggerAutoBridgeForOrder,
} from '@/lib/bsc-auto-bridge';
import { getSwitchPaymentStatus, isSwitchConfigured } from '@/lib/switch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const denied = requireAdminAuth(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      reference?: string;
      action?: 'reconcile' | 'resolve';
      status?: 'bridged' | 'failed';
      note?: string;
    };

    const reference = String(body.reference || '').trim();
    const order = getSwitchOnrampOrder(reference);
    if (!order) {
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
      const nextSwitchStatus = advanceSwitchStatus(
        order.switchStatus,
        status.normalized
      );
      let updated = {
        ...order,
        switchStatus: nextSwitchStatus,
        updatedAt: new Date().toISOString(),
      };
      saveSwitchOnrampOrder(updated);

      if (
        updated.switchStatus === 'completed' &&
        updated.deliveryMode === 'auto-bridge' &&
        updated.bridgeStatus !== 'bridged'
      ) {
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
        `Switch: ${updated.switchStatus}, Bridge: ${updated.bridgeStatus}`
      );
      return NextResponse.json({
        ok: true,
        reference,
        switchStatus: updated.switchStatus,
        bridgeStatus: updated.bridgeStatus,
        bridgeTxHash: updated.bridgeTxHash,
      });
    }

    if (body.action === 'resolve') {
      const targetStatus = body.status;
      const note = String(body.note || '').trim().slice(0, 300);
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

      const updated = {
        ...order,
        switchStatus:
          targetStatus === 'bridged'
            ? ('completed' as const)
            : order.switchStatus,
        bridgeStatus: targetStatus,
        bridgeError: targetStatus === 'failed' ? note : null,
        updatedAt: new Date().toISOString(),
      };
      saveSwitchOnrampOrder(updated);
      recordAdminAudit('admin', `order.resolved_${targetStatus}`, reference, note);
      return NextResponse.json({
        ok: true,
        reference,
        bridgeStatus: updated.bridgeStatus,
      });
    }

    return NextResponse.json(
      { ok: false, error: 'Invalid admin order action.' },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not run admin order action.',
      },
      { status: 400 }
    );
  }
}
