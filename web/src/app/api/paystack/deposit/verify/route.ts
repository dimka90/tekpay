import { NextRequest, NextResponse } from 'next/server';
import { isAddress } from 'viem';
import { isRailPaused } from '@/lib/admin';
import { getLiveFxRates } from '@/lib/fx-server';
import {
  isRelayerConfigured,
  mintDepositOnChain,
} from '@/lib/testnet-relayer';

interface SettledDepositRecord {
  reference: string;
  paystackId: number;
  channel: string;
  amountNgn: number;
  token: 'tUSDT' | 'MEC';
  tokenAmount: string;
  walletAddress: string;
  mintTxHash?: string;
  explorerUrl?: string;
  gasDripTxHash?: string;
  gasDripAmountMec?: string;
  onChainMinted: boolean;
  settledAtIso: string;
}

// Replay-protection store keyed by Paystack reference (prevents double-minting)
const settledDeposits = new Map<string, SettledDepositRecord>();
const inFlightDeposits = new Map<string, Promise<SettledDepositRecord>>();

export async function POST(req: NextRequest) {
  try {
    if (isRailPaused('paystack_testnet')) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Testnet Paystack rail is temporarily paused by admin.',
        },
        { status: 503 }
      );
    }

    const paystackKey = (process.env.PAYSTACK_SECRET_KEY || '').trim();
    if (!paystackKey) {
      return NextResponse.json(
        { ok: false, error: 'PAYSTACK_SECRET_KEY is not configured.' },
        { status: 500 }
      );
    }

    const body = (await req.json()) as {
      reference?: string;
      walletAddress?: string;
      token?: 'tUSDT' | 'MEC';
    };

    const reference = (body.reference || '').trim();
    if (!reference || !/^[A-Za-z0-9_-]{4,80}$/.test(reference)) {
      return NextResponse.json(
        { ok: false, error: 'Valid Paystack transaction reference is required.' },
        { status: 400 }
      );
    }

    // Idempotent return if this reference was already verified & minted
    const existing = settledDeposits.get(reference);
    if (existing) {
      return NextResponse.json({
        ok: true,
        alreadySettled: true,
        ...existing,
      });
    }

    // De-duplicate concurrent verification requests for the same reference
    const inflight = inFlightDeposits.get(reference);
    if (inflight) {
      const done = await inflight;
      return NextResponse.json({ ok: true, alreadySettled: true, ...done });
    }

    const runVerification = async (): Promise<SettledDepositRecord> => {
      const psRes = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: {
            Authorization: `Bearer ${paystackKey}`,
          },
          signal: AbortSignal.timeout(10_000),
          cache: 'no-store',
        }
      );

      const psJson = (await psRes.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          id: number;
          status: string;
          reference: string;
          amount: number; // kobo
          currency: string;
          channel?: string;
          metadata?: {
            walletAddress?: string;
            token?: 'tUSDT' | 'MEC';
            tokenAmount?: string;
            ngnPerUsd?: number;
          };
        };
      };

      if (!psRes.ok || !psJson.status || !psJson.data) {
        throw new Error(
          psJson.message || 'Could not verify transaction with Paystack.'
        );
      }

      if (psJson.data.status !== 'success') {
        throw new Error(
          `Paystack payment status is "${psJson.data.status}". Finish checkout on Paystack and try verifying again.`
        );
      }

      const amountNgn = Math.round(psJson.data.amount / 100);
      const meta = psJson.data.metadata || {};
      const walletAddress = (meta.walletAddress || body.walletAddress || '').trim();
      if (!isAddress(walletAddress)) {
        throw new Error('Verified Paystack payment is missing a destination wallet.');
      }

      const token: 'tUSDT' | 'MEC' =
        meta.token === 'MEC' || body.token === 'MEC' ? 'MEC' : 'tUSDT';

      const fx = await getLiveFxRates();
      const ngnPerUsd = meta.ngnPerUsd || Number((fx.rates.NGN || 1380).toFixed(2));
      const rawTokenAmount =
        meta.tokenAmount && Number(meta.tokenAmount) > 0
          ? Number(meta.tokenAmount)
          : amountNgn / ngnPerUsd;

      let mintTxHash: string | undefined;
      let explorerUrl: string | undefined;
      let gasDripTxHash: string | undefined;
      let gasDripAmountMec: string | undefined;
      let creditedAmount =
        token === 'MEC'
          ? Math.min(0.1, rawTokenAmount).toFixed(4)
          : rawTokenAmount.toFixed(2);
      let onChainMinted = false;

      if (isRelayerConfigured()) {
        const mintResult = await mintDepositOnChain({
          to: walletAddress,
          token,
          amount: rawTokenAmount,
        });
        mintTxHash = mintResult.txHash;
        explorerUrl = mintResult.explorerUrl;
        creditedAmount = mintResult.creditedAmount;
        gasDripTxHash = mintResult.gasDripTxHash;
        gasDripAmountMec = mintResult.gasDripAmountMec;
        onChainMinted = true;
      }

      const record: SettledDepositRecord = {
        reference: psJson.data.reference,
        paystackId: psJson.data.id,
        channel: psJson.data.channel || 'paystack',
        amountNgn,
        token,
        tokenAmount: creditedAmount,
        walletAddress,
        mintTxHash,
        explorerUrl,
        gasDripTxHash,
        gasDripAmountMec,
        onChainMinted,
        settledAtIso: new Date().toISOString(),
      };

      settledDeposits.set(reference, record);
      return record;
    };

    const promise = runVerification();
    inFlightDeposits.set(reference, promise);
    try {
      const record = await promise;
      return NextResponse.json({
        ok: true,
        ...record,
        warning: !record.onChainMinted
          ? 'Paystack payment verified, but TESTNET_MINTER_PRIVATE_KEY is not set on this server yet.'
          : undefined,
      });
    } finally {
      inFlightDeposits.delete(reference);
    }
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to verify Paystack deposit.',
      },
      { status: 400 }
    );
  }
}
