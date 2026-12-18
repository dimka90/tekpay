import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAddress, isAddress } from 'viem';
import { normalizeBridgeAmountInput } from '@/lib/me-bridge';
import { initiateSwitchOfframp, isSwitchConfigured } from '@/lib/switch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function buildPublicCallbackUrl(req: NextRequest): string | undefined {
  const host = (
    req.headers.get('x-forwarded-host') ||
    req.headers.get('host') ||
    ''
  ).trim();
  if (!host || /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(host)) {
    return undefined;
  }
  const proto = (req.headers.get('x-forwarded-proto') || 'https')
    .split(',')[0]
    .trim();
  if (proto !== 'https') return undefined;
  return `https://${host}/api/switch/webhook`;
}

export async function POST(req: NextRequest) {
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
    const accountName = String(body.accountName || '').trim();
    const refundRaw = String(body.refundAddress || '').trim();

    if (!bankCode || accountNumber.length !== 10 || !accountName) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Verify the recipient bank and 10-digit account number first.',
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

    const reference = `tekpay-off-${Date.now()}-${randomBytes(4).toString('hex')}`;
    const callbackUrl = buildPublicCallbackUrl(req);

    const instructions = await initiateSwitchOfframp({
      reference,
      amountUsdt: parsedAmt.numeric,
      bankCode,
      accountNumber,
      accountName,
      refundAddress: getAddress(refundRaw),
      callbackUrl,
    });

    return NextResponse.json({
      ok: true,
      instructions,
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
