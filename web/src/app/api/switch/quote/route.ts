import { NextRequest, NextResponse } from 'next/server';
import { getBscAutoBridgeRelayerStatus } from '@/lib/bsc-auto-bridge';
import {
  getSwitchOfframpQuote,
  getSwitchOnrampMinUsd,
  getSwitchOnrampQuote,
  isSwitchConfigured,
} from '@/lib/switch';
import {
  findSwitchCountry,
  formatSwitchCurrency,
} from '@/lib/switch-countries';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const limited = checkSwitchRateLimit(req, 'quote', 40);
  if (limited) return limited;

  if (!isSwitchConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Live Switch service is not configured.' },
      { status: 503 }
    );
  }
  try {
    const body = (await req.json()) as {
      direction?: 'onramp' | 'offramp';
      amount?: number;
      country?: string;
      exactOutput?: boolean;
    };
    const direction = body.direction === 'offramp' ? 'offramp' : 'onramp';
    const amount = Number(body.amount);

    if (direction === 'onramp') {
      const cfg = findSwitchCountry(body.country);
      if (!cfg) {
        return NextResponse.json(
          { ok: false, error: 'Unsupported country code for live Switch deposit.' },
          { status: 400 }
        );
      }
      const exactOutput = Boolean(body.exactOutput);

      if (exactOutput) {
        if (
          !Number.isFinite(amount) ||
          amount < cfg.minUsdExact ||
          amount > 50_000
        ) {
          return NextResponse.json(
            {
              ok: false,
              error: `Minimum order for ${cfg.name} (${cfg.channelLabel}) is $${cfg.minUsdExact}. Use Nigeria, BNB/TRON, or ME Wallet for smaller amounts.`,
            },
            { status: 400 }
          );
        }
      } else if (
        !Number.isFinite(amount) ||
        amount < cfg.minAmount ||
        amount > cfg.maxAmount
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: `Minimum live deposit for ${cfg.name} is ${formatSwitchCurrency(cfg.minAmount, cfg)}.`,
          },
          { status: 400 }
        );
      }

      const [quote, relayer, minUsd] = await Promise.all([
        getSwitchOnrampQuote({
          amount: Number(amount.toFixed(2)),
          country: cfg.code,
          exactOutput,
        }),
        getBscAutoBridgeRelayerStatus(),
        getSwitchOnrampMinUsd(cfg.code),
      ]);
      const minFiat =
        quote.rate > 0
          ? Math.max(cfg.minAmount, Math.ceil(minUsd * quote.rate))
          : cfg.minAmount;
      return NextResponse.json({
        ok: true,
        direction,
        quote,
        minUsd,
        minFiat,
        autoBridgeReady: relayer.ready,
      });
    }

    if (!Number.isFinite(amount) || amount < 1 || amount > 50_000) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Enter a live withdrawal amount between 1 and 50,000 USDT.',
        },
        { status: 400 }
      );
    }
    const quote = await getSwitchOfframpQuote(Number(amount.toFixed(6)));
    return NextResponse.json({
      ok: true,
      direction,
      quote,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not fetch live Switch quote right now.',
      },
      { status: 400 }
    );
  }
}
