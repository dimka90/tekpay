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

    if (order) {
      const nextSwitchStatus = advanceSwitchStatus(
        order.switchStatus,
        status.normalized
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
          status.destinationAmount
        );
        if (updated) order = updated;
      }
    }

    return NextResponse.json({
      ok: true,
      reference,
      status,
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
