import dns from 'node:dns';
import { NextResponse } from 'next/server';
import { getLiveFxRates } from '@/lib/fx-server';

dns.setDefaultResultOrder('ipv4first');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const snapshot = await getLiveFxRates();
  return NextResponse.json(
    { ok: true, ...snapshot },
    {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}
