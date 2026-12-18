import { NextRequest, NextResponse } from 'next/server';
import { getSwitchPaymentStatus, isSwitchConfigured } from '@/lib/switch';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const OFFRAMP_REF_RE =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|tekpay-off-[a-zA-Z0-9_-]{8,80})$/i;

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
  if (!OFFRAMP_REF_RE.test(reference)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid withdrawal reference.' },
      { status: 400 }
    );
  }

  try {
    const status = await getSwitchPaymentStatus(reference);
    return NextResponse.json({
      ok: true,
      reference,
      status,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not check live withdrawal status.',
      },
      { status: 502 }
    );
  }
}
