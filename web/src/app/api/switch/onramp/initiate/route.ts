import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  createInitialSwitchOrder,
  getBscAutoBridgeRelayerStatus,
  sanitizeOrderForClient,
} from '@/lib/bsc-auto-bridge';
import { parseMeBridgeDestination } from '@/lib/me-bridge';
import { initiateSwitchOnramp, isSwitchConfigured } from '@/lib/switch';
import {
  findSwitchCountry,
  formatSwitchCurrency,
  normalizeMobileMoneyPhone,
} from '@/lib/switch-countries';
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

  if (isRailPaused('switch_onramp')) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Live bank & mobile money deposits are temporarily paused by admin.',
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
      amount?: number;
      amountNgn?: number;
      country?: string;
      exactOutput?: boolean;
      destinationInput?: string;
      holderName?: string;
      mobileNetwork?: string;
      mobileNumber?: string;
    };

    const cfg = findSwitchCountry(body.country);
    if (!cfg) {
      return NextResponse.json(
        { ok: false, error: 'Unsupported country code for live Switch deposit.' },
        { status: 400 }
      );
    }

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

    let normalizedMobileNumber: string | undefined;
    let selectedMobileNetwork: string | undefined;
    if (cfg.channel === 'MOBILEMONEY') {
      const checkedPhone = normalizeMobileMoneyPhone(
        cfg.code,
        String(body.mobileNumber || '')
      );
      if (!checkedPhone.ok) {
        return NextResponse.json(
          { ok: false, error: checkedPhone.error },
          { status: 400 }
        );
      }
      normalizedMobileNumber = checkedPhone.phone;
      selectedMobileNetwork =
        String(body.mobileNetwork || '').trim() ||
        cfg.defaultNetworks[0]?.code ||
        'MTN';
    }

    // Switch strictly requires a valid UUID/GUID reference (122 bits of entropy)
    const reference = randomUUID();
    const callbackUrl = getCanonicalSwitchCallbackUrl();

    const instructions = await initiateSwitchOnramp({
      reference,
      amount: Number(rawAmount.toFixed(2)),
      country: cfg.code,
      exactOutput,
      walletAddress: switchWalletTarget,
      holderName: body.holderName,
      mobileNetwork: selectedMobileNetwork,
      mobileNumber: normalizedMobileNumber,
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
      order: sanitizeOrderForClient(order),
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
