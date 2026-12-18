import { NextRequest, NextResponse } from 'next/server';
import { getBscAutoBridgeRelayerStatus } from '@/lib/bsc-auto-bridge';
import {
  getSwitchOfframpQuote,
  getSwitchOnrampQuote,
  isSwitchConfigured,
} from '@/lib/switch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!isSwitchConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Live Switch service is not configured.' },
      { status: 503 }
    );
  }
  try {
    const body = (await req.json()) as {
      direction?: 'onramp' | 'offramp';
      amount?: number;
    };
    const direction = body.direction === 'offramp' ? 'offramp' : 'onramp';
    const amount = Number(body.amount);

    if (direction === 'onramp') {
      if (!Number.isFinite(amount) || amount < 2000 || amount > 10_000_000) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Enter a live Naira deposit between ₦2,000 and ₦10,000,000.',
          },
          { status: 400 }
        );
      }
      const [quote, relayer] = await Promise.all([
        getSwitchOnrampQuote(Math.round(amount)),
        getBscAutoBridgeRelayerStatus(),
      ]);
      return NextResponse.json({
        ok: true,
        direction,
        quote,
        autoBridgeReady: relayer.ready,
      });
    }

    if (!Number.isFinite(amount) || amount < 1 || amount > 50_000) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Enter a live withdrawal amount between 1 and 50,000 USDT.',
        },
        { status: 400 }
      );
    }
    const quote = await getSwitchOfframpQuote(Number(amount.toFixed(6)));
    return NextResponse.json({
      ok: true,
      direction,
      quote,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not fetch live Switch quote right now.',
      },
      { status: 400 }
    );
  }
}
