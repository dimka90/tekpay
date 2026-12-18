import { NextRequest, NextResponse } from 'next/server';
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
