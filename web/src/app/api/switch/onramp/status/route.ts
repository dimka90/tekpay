import { NextRequest, NextResponse } from 'next/server';
import {
  advanceSwitchStatus,
  getSwitchOnrampOrder,
  sanitizeOrderForClient,
  saveSwitchOnrampOrder,
  triggerAutoBridgeForOrder,
} from '@/lib/bsc-auto-bridge';
import { getSwitchPaymentStatus, isSwitchConfigured } from '@/lib/switch';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ONRAMP_REF_RE =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|tekpay-on-[a-zA-Z0-9_-]{8,80})$/i;

export async function GET(req: NextRequest) {
  const limited = checkSwitchRateLimit(req, 'status', 30);
  if (limited) return limited;

  if (!isSwitchConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Live Switch service is not configured.' },
      { status: 503 }
    );
  }

  const reference = (req.nextUrl.searchParams.get('reference') || '').trim();
  if (!ONRAMP_REF_RE.test(reference)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid payment reference.' },
      { status: 400 }
    );
  }

  try {
    const status = await getSwitchPaymentStatus(reference);
    let order = getSwitchOnrampOrder(reference);

    // Switch can keep an unpaid dynamic bank account in AWAITING_DEPOSIT long
    // after its 30-minute window closes. If the order's expiry passed by > 2m
    // with no payment detected, transition cleanly to 'expired'.
    const orderExpiryMs = order?.expiresAt ? Date.parse(order.expiresAt) : Number.NaN;
    const effectiveNormalized =
      status.normalized === 'waiting' &&
      Number.isFinite(orderExpiryMs) &&
      Date.now() > orderExpiryMs + 2 * 60_000
        ? 'expired'
        : status.normalized;
    const effectiveStatus =
      effectiveNormalized === status.normalized
        ? status
        : { ...status, normalized: effectiveNormalized };

    if (order) {
      const nextSwitchStatus = advanceSwitchStatus(
        order.switchStatus,
        effectiveStatus.normalized
      );
      if (order.switchStatus !== nextSwitchStatus) {
        order = {
          ...order,
          switchStatus: nextSwitchStatus,
          updatedAt: new Date().toISOString(),
        };
        saveSwitchOnrampOrder(order);
      }

      if (
        order.switchStatus === 'completed' &&
        order.deliveryMode === 'auto-bridge' &&
        (order.bridgeStatus === 'idle' ||
          order.bridgeStatus === 'submitted' ||
          order.bridgeStatus === 'failed')
      ) {
        // Reconciles 'submitted' receipts without duplicate sends, or bridges
        // under retry cap (max 3 attempts + 30s cooldown)
        const updated = await triggerAutoBridgeForOrder(
          reference,
          effectiveStatus.destinationAmount
        );
        if (updated) order = updated;
      }
    }

    return NextResponse.json({
      ok: true,
      reference,
      status: effectiveStatus,
      order: order ? sanitizeOrderForClient(order) : null,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not check live deposit status.',
      },
      { status: 502 }
    );
  }
}
