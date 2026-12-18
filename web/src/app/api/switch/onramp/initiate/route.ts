import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  createInitialSwitchOrder,
  getBscAutoBridgeRelayerStatus,
} from '@/lib/bsc-auto-bridge';
import { parseMeBridgeDestination } from '@/lib/me-bridge';
import { initiateSwitchOnramp, isSwitchConfigured } from '@/lib/switch';
import { formatSwitchCurrency, getSwitchCountry } from '@/lib/switch-countries';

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
      amount?: number;
      amountNgn?: number;
      country?: string;
      exactOutput?: boolean;
      destinationInput?: string;
      holderName?: string;
    };

    const cfg = getSwitchCountry(body.country);
    const exactOutput = Boolean(body.exactOutput);
    const rawAmount = Number(body.amount ?? body.amountNgn ?? 0);

    if (exactOutput) {
      if (
        !Number.isFinite(rawAmount) ||
        rawAmount < cfg.minUsdExact ||
        rawAmount > 50_000
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: `Minimum order for ${cfg.name} (${cfg.channelLabel}) is $${cfg.minUsdExact}.`,
          },
          { status: 400 }
        );
      }
    } else if (
      !Number.isFinite(rawAmount) ||
      rawAmount < cfg.minAmount ||
      rawAmount > cfg.maxAmount
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: `Live deposit for ${cfg.name} must be at least ${formatSwitchCurrency(cfg.minAmount, cfg)}.`,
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
      amount: exactOutput
        ? Number(rawAmount.toFixed(2))
        : Number(rawAmount.toFixed(2)),
      country: cfg.code,
      exactOutput,
      walletAddress: switchWalletTarget,
      holderName: body.holderName,
      callbackUrl,
    });

    const order = createInitialSwitchOrder({
      reference,
      country: instructions.country,
      currency: instructions.currency,
      channel: instructions.channel,
      sourceAmount: instructions.sourceAmount,
      amountNgn: instructions.sourceAmount,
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
      paymentUrl: instructions.paymentUrl,
      note: instructions.note,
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
            : 'Could not start live deposit right now.',
      },
      { status: 400 }
    );
  }
}
