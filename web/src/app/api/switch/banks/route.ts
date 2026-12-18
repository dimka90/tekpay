import { NextResponse } from 'next/server';
import { getSwitchBanks, isSwitchConfigured } from '@/lib/switch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  if (!isSwitchConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Live Switch service is not configured.' },
      { status: 503 }
    );
  }
  try {
    const banks = await getSwitchBanks();
    return NextResponse.json({
      ok: true,
      banks,
      totalCount: banks.length,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not load Nigerian banks from Switch.',
      },
      { status: 502 }
    );
  }
}
