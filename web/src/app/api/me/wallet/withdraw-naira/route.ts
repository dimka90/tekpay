import { NextRequest, NextResponse } from 'next/server';
import {
  assertSameOriginRequest,
  getOwnerKeyFromSession,
  withdrawManagedMeWalletToNaira,
} from '@/lib/me-managed-wallet';
import { readSessionFromRequest } from '@/lib/session';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const originErr = assertSameOriginRequest(req);
  if (originErr) {
    return NextResponse.json({ ok: false, error: originErr }, { status: 403 });
  }

  const limited = checkSwitchRateLimit(req, 'initiate', 8);
  if (limited) return limited;

  const session = readSessionFromRequest(req);
  if (!session || !getOwnerKeyFromSession(session)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Sign in with Google/Privy or a verified wallet to withdraw from ME Network.',
      },
      { status: 401 }
    );
  }

  try {
    const body = (await req.json()) as {
      amountUsdt?: number;
      bankCode?: string;
      bankName?: string;
      accountNumber?: string;
      accountName?: string;
    };

    const bankCode = String(body.bankCode || '').trim();
    const bankName = String(body.bankName || '').trim() || 'Nigerian Bank';
    const accountNumber = String(body.accountNumber || '').replace(/\D/g, '');
    const accountName = String(body.accountName || '').trim();

    if (!bankCode || accountNumber.length !== 10 || !accountName) {
      return NextResponse.json(
        { ok: false, error: 'Select a Nigerian bank and verify your 10-digit account first.' },
        { status: 400 }
      );
    }

    const order = await withdrawManagedMeWalletToNaira({
      session,
      amountUsdt: Number(body.amountUsdt),
      bankCode,
      bankName,
      accountNumber,
      accountName,
    });
    return NextResponse.json({ ok: true, order });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Could not complete ME Network withdrawal.',
      },
      { status: 400 }
    );
  }
}
