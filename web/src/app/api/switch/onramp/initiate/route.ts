import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  createInitialSwitchOrder,
  getBscAutoBridgeRelayerStatus,
} from '@/lib/bsc-auto-bridge';
import { parseMeBridgeDestination } from '@/lib/me-bridge';
import { initiateSwitchOnramp, isSwitchConfigured } from '@/lib/switch';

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
      amountNgn?: number;
      destinationInput?: string;
      holderName?: string;
    };

    const amountNgn = Math.round(Number(body.amountNgn || 0));
    if (!Number.isFinite(amountNgn) || amountNgn < 2000 || amountNgn > 10_000_000) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Live Naira deposit must be between ₦2,000 and ₦10,000,000.',
        },
        { status: 400 }
      );
    }

    const parsedDest = parseMeBridgeDestination(String(body.destinationInput || ''));
    if (!parsedDest.ok) {
      return NextResponse.json(
        { ok: false, error: parsedDest.error },
        { status: 400 }
      );
    }

    const relayer = await getBscAutoBridgeRelayerStatus();
    const deliveryMode: 'auto-bridge' | 'direct-bsc' =
      relayer.ready && relayer.address ? 'auto-bridge' : 'direct-bsc';
    const switchWalletTarget =
      deliveryMode === 'auto-bridge' && relayer.address
        ? relayer.address
        : parsedDest.dest.hexAddress;

    const reference = `tekpay-on-${Date.now()}-${randomBytes(4).toString('hex')}`;
    const callbackUrl = buildPublicCallbackUrl(req);

    const instructions = await initiateSwitchOnramp({
      reference,
      amountNgn,
      walletAddress: switchWalletTarget,
      holderName: body.holderName,
      callbackUrl,
    });

    const order = createInitialSwitchOrder({
      reference,
      amountNgn: instructions.amountNgn,
      expectedUsdt: instructions.usdtAmount,
      rate: instructions.rate,
      userDestHex: parsedDest.dest.hexAddress,
      userDestMe: parsedDest.dest.meAddress,
      userDestBytes32: parsedDest.dest.bytes32Destination,
      deliveryMode,
      switchWalletTarget,
      bankName: instructions.bankName,
      accountNumber: instructions.accountNumber,
      accountName: instructions.accountName,
      expiresAt: instructions.expiresAt,
    });

    return NextResponse.json({
      ok: true,
      order,
      instructions,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not start live Naira deposit right now.',
      },
      { status: 400 }
    );
  }
}
