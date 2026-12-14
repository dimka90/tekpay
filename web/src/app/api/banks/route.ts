import { NextRequest, NextResponse } from 'next/server';
import { getNigerianBanks } from '@/lib/banks';

export async function GET(req: NextRequest) {
  const q = (new URL(req.url).searchParams.get('q') || '').trim().toLowerCase();
  const data = await getNigerianBanks();
  const banks = q
    ? data.banks.filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          b.code.toLowerCase().includes(q) ||
          b.slug.toLowerCase().includes(q)
      )
    : data.banks;

  return NextResponse.json({
    ok: true,
    totalCount: data.count,
    returnedCount: banks.length,
    source: data.source,
    banks,
  });
}
