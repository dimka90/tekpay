import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAddress, isAddress } from 'viem';
import { normalizeBridgeAmountInput } from '@/lib/me-bridge';
import {
  initiateSwitchOfframp,
  isSwitchConfigured,
  lookupSwitchAccountName,
} from '@/lib/switch';
import {
  checkSwitchRateLimit,
  getCanonicalSwitchCallbackUrl,
} from '@/lib/switch-guard';
import { isRailPaused } from '@/lib/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const limited = checkSwitchRateLimit(req, 'initiate', 8);
  if (limited) return limited;

  if (isRailPaused('switch_offramp')) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Live bank withdrawals are temporarily paused by admin.',
      },
      { status: 503 }
    );
  }

  if (!isSwitchConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Live Switch service is not configured.' },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json()) as {
      amountUsdt?: number | string;
      bankCode?: string;
      accountNumber?: string;
      accountName?: string;
      refundAddress?: string;
    };

    const parsedAmt = normalizeBridgeAmountInput(body.amountUsdt ?? '');
    if (!parsedAmt.ok || parsedAmt.numeric > 50_000) {
      return NextResponse.json(
        {
          ok: false,
          error: parsedAmt.ok
            ? 'Maximum single withdrawal is 50,000 USDT.'
            : 'Minimum live bank withdrawal is 1 USDT (up to 6 decimals).',
        },
        { status: 400 }
      );
    }

    const bankCode = String(body.bankCode || '').trim();
    const accountNumber = String(body.accountNumber || '').replace(/\D/g, '');
    const refundRaw = String(body.refundAddress || '').trim();

    if (!bankCode || accountNumber.length !== 10) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Select a bank and enter a 10-digit account number first.',
        },
        { status: 400 }
      );
    }

    if (!isAddress(refundRaw)) {
      return NextResponse.json(
        { ok: false, error: 'Connect your wallet before initiating withdrawal.' },
        { status: 400 }
      );
    }

    // Re-verify beneficiary name server-side via Switch so client cannot spoof accountName
    const verifiedAccountName = await lookupSwitchAccountName(
      bankCode,
      accountNumber
    );
    if (!verifiedAccountName) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Could not verify that bank account. Check the bank and 10-digit number.',
        },
        { status: 400 }
      );
    }

    // Switch strictly requires a valid UUID/GUID reference (122 bits of entropy)
    const reference = randomUUID();
    const callbackUrl = getCanonicalSwitchCallbackUrl();

    const instructions = await initiateSwitchOfframp({
      reference,
      amountUsdt: parsedAmt.numeric,
      bankCode,
      accountNumber,
      accountName: verifiedAccountName,
      refundAddress: getAddress(refundRaw),
      callbackUrl,
    });

    return NextResponse.json({
      ok: true,
      instructions,
      verifiedAccountName,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not start live bank withdrawal right now.',
      },
      { status: 400 }
    );
  }
}
