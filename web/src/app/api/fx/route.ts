import { NextResponse } from 'next/server';
import { getLiveFxRates } from '@/lib/fx';

export async function GET() {
  const snapshot = await getLiveFxRates();
  return NextResponse.json({ ok: true, ...snapshot });
}
