import { NextRequest, NextResponse } from 'next/server';
import { isAddress } from 'viem';
import { getLiveFxRates } from '@/lib/fx-server';
import { isRailPaused } from '@/lib/admin';
import { isRelayerConfigured } from '@/lib/testnet-relayer';

export async function POST(req: NextRequest) {
  try {
    if (isRailPaused('paystack_testnet')) {
      return NextResponse.json(
        { ok: false, error: 'Testnet Paystack checkout is temporarily paused by admin.' },
        { status: 503 }
      );
    }
    const paystackKey = (process.env.PAYSTACK_SECRET_KEY || '').trim();
    if (!paystackKey) {
      return NextResponse.json(
        { ok: false, error: 'PAYSTACK_SECRET_KEY is not configured on the server.' },
        { status: 500 }
      );
    }

    const body = (await req.json()) as {
      amountNgn?: number;
      token?: 'tUSDT' | 'MEC';
      walletAddress?: string;
      email?: string;
      returnPath?: string;
    };

    const amountNgn = Math.round(Number(body.amountNgn || 0));
    if (!Number.isFinite(amountNgn) || amountNgn < 100 || amountNgn > 10_000_000) {
      return NextResponse.json(
        { ok: false, error: 'Deposit amount must be between ₦100 and ₦10,000,000.' },
        { status: 400 }
      );
    }

    const walletAddress = (body.walletAddress || '').trim();
    if (!isAddress(walletAddress)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Sign in with Email, Google, or MetaMask to connect a wallet before depositing.',
        },
        { status: 400 }
      );
    }

    const token: 'tUSDT' | 'MEC' = body.token === 'MEC' ? 'MEC' : 'tUSDT';
    const fx = await getLiveFxRates();
    const ngnPerUsd = Number((fx.rates.NGN || 1380).toFixed(2));
    const estimatedTokenAmount =
      token === 'MEC'
        ? Math.min(0.1, Number((amountNgn / ngnPerUsd).toFixed(4))).toFixed(4)
        : (amountNgn / ngnPerUsd).toFixed(2);

    const origin =
      req.headers.get('origin') ||
      `https://${req.headers.get('host') || 'tekpay.up.railway.app'}`;
    const returnPath =
      body.returnPath && body.returnPath.startsWith('/')
        ? body.returnPath
        : '/app?tab=ai';
    const callbackUrl = `${origin}${returnPath}`;

    const email =
      body.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())
        ? body.email.trim()
        : 'deposit@tekpay.app';

    const psRes = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${paystackKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        amount: amountNgn * 100, // Paystack uses kobo
        currency: 'NGN',
        callback_url: callbackUrl,
        channels: ['card', 'bank', 'bank_transfer', 'ussd', 'qr'],
        metadata: {
          walletAddress,
          token,
          tokenAmount: estimatedTokenAmount,
          ngnPerUsd,
          source: 'tekpay-web',
        },
      }),
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });

    const psJson = (await psRes.json()) as {
      status?: boolean;
      message?: string;
      data?: {
        authorization_url: string;
        access_code: string;
        reference: string;
      };
    };

    if (!psRes.ok || !psJson.status || !psJson.data?.authorization_url) {
      return NextResponse.json(
        {
          ok: false,
          error:
            psJson.message || 'Paystack could not initialize checkout right now.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      paystackMode: paystackKey.startsWith('sk_live_') ? 'live' : 'test',
      relayerReady: isRelayerConfigured(),
      authorizationUrl: psJson.data.authorization_url,
      accessCode: psJson.data.access_code,
      reference: psJson.data.reference,
      amountNgn,
      token,
      tokenAmount: estimatedTokenAmount,
      ngnPerUsd,
      walletAddress,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to initialize Paystack deposit.',
      },
      { status: 500 }
    );
  }
}
