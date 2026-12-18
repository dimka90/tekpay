import { NextRequest, NextResponse } from 'next/server';
import {
  getSwitchOnrampOrder,
  saveSwitchOnrampOrder,
  triggerAutoBridgeForOrder,
} from '@/lib/bsc-auto-bridge';
import { getSwitchPaymentStatus, isSwitchConfigured } from '@/lib/switch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const REF_RE = /^[a-zA-Z0-9_-]{6,80}$/;

export async function GET(req: NextRequest) {
  if (!isSwitchConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Live Switch service is not configured.' },
      { status: 503 }
    );
  }

  const reference = (req.nextUrl.searchParams.get('reference') || '').trim();
  if (!REF_RE.test(reference)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid payment reference.' },
      { status: 400 }
    );
  }

  try {
    const status = await getSwitchPaymentStatus(reference);
    let order = getSwitchOnrampOrder(reference);

    if (order) {
      if (order.switchStatus !== status.normalized) {
        order = {
          ...order,
          switchStatus: status.normalized,
          updatedAt: new Date().toISOString(),
        };
        saveSwitchOnrampOrder(order);
      }

      if (
        status.normalized === 'completed' &&
        order.deliveryMode === 'auto-bridge' &&
        order.bridgeStatus !== 'bridged'
      ) {
        const bridged = await triggerAutoBridgeForOrder(
          reference,
          status.destinationAmount
        );
        if (bridged) order = bridged;
      }
    }

    return NextResponse.json({
      ok: true,
      reference,
      status,
      order,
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
