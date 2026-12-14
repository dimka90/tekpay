import { NextRequest, NextResponse } from 'next/server';
import { getLiveFxRates } from '@/lib/fx';
import { parseAndScreenPaymentPrompt } from '@/lib/scam-guard';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      prompt?: string;
      agentMaxPerTx?: number;
      agentDailyCap?: number;
    };

    const prompt = (body.prompt || '').trim();
    if (!prompt) {
      return NextResponse.json(
        { ok: false, error: 'Please describe the payment you want TekPay to review.' },
        { status: 400 }
      );
    }

    const fx = await getLiveFxRates();
    const proposal = parseAndScreenPaymentPrompt(prompt, {
      agentMaxPerTx: body.agentMaxPerTx,
      agentDailyCap: body.agentDailyCap,
      ngnPerUsd: fx.rates.NGN,
    });

    return NextResponse.json({
      ok: true,
      proposal,
      fxRateNgnPerUsd: fx.rates.NGN,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to parse payment intent.',
      },
      { status: 400 }
    );
  }
}
