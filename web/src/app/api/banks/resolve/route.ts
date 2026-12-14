import { NextRequest, NextResponse } from 'next/server';
import { resolveNubanAccount } from '@/lib/banks';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      accountNumber?: string;
      bankCode?: string;
    };
    const result = await resolveNubanAccount(
      body.accountNumber || '',
      body.bankCode || ''
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : 'Failed to verify NUBAN account.',
      },
      { status: 400 }
    );
  }
}
