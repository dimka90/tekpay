import { NextRequest, NextResponse } from 'next/server';
import { isSwitchConfigured, lookupSwitchAccountName } from '@/lib/switch';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const limited = checkSwitchRateLimit(req, 'lookup', 12);
  if (limited) return limited;

  if (!isSwitchConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Live Switch service is not configured.' },
      { status: 503 }
    );
  }
  try {
    const body = (await req.json()) as {
      bankCode?: string;
      accountNumber?: string;
    };
    const bankCode = String(body.bankCode || '').trim();
    const accountNumber = String(body.accountNumber || '').replace(/\D/g, '');
    if (!bankCode || accountNumber.length !== 10) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Select a bank and enter a 10-digit Nigerian account number.',
        },
        { status: 400 }
      );
    }

    const accountName = await lookupSwitchAccountName(bankCode, accountNumber);
    if (!accountName) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Could not verify that account number. Double-check the bank and digits.',
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ok: true,
      accountNumber,
      bankCode,
      accountName,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not verify bank account right now.',
      },
      { status: 400 }
    );
  }
}
