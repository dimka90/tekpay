import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isRailPaused } from '@/lib/admin';
import {
  getMeTreasuryBalances,
  getMeTreasuryConfig,
  getMeWithdrawOrder,
  ME_BRIDGE_FEE_USDT,
  ME_MIN_WITHDRAW_USDT,
  patchMeWithdrawOrder,
  progressMeWithdrawOrder,
  saveMeWithdrawOrder,
  type MeWithdrawOrder,
} from '@/lib/me-cosmos-withdraw';
import { getSwitchOfframpQuote, isSwitchConfigured } from '@/lib/switch';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const reference = (searchParams.get('reference') || '').trim();

  if (!reference) {
    const cfg = getMeTreasuryConfig();
    if (!cfg.configured || !cfg.meAddress) {
      return NextResponse.json({
        ok: true,
        configured: false,
        treasuryMeAddress: null,
        mecBalance: 0,
        usdtBalance: 0,
        minUsdt: ME_MIN_WITHDRAW_USDT,
        bridgeFeeUsdt: ME_BRIDGE_FEE_USDT,
      });
    }
    const bal = await getMeTreasuryBalances(cfg.meAddress);
    return NextResponse.json({
      ok: true,
      configured: true,
      treasuryMeAddress: cfg.meAddress,
      mecBalance: Number(bal.mec.toFixed(4)),
      usdtBalance: Number(bal.usdt.toFixed(4)),
      gasReady: bal.mec >= 0.02,
      minUsdt: ME_MIN_WITHDRAW_USDT,
      bridgeFeeUsdt: ME_BRIDGE_FEE_USDT,
    });
  }

  const order = await progressMeWithdrawOrder(reference);
  if (!order) {
    return NextResponse.json(
      { ok: false, error: 'Withdrawal order not found.' },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true, order });
}

export async function POST(req: NextRequest) {
  const limited = checkSwitchRateLimit(req, 'initiate', 10);
  if (limited) return limited;

  if (isRailPaused('switch_offramp')) {
    return NextResponse.json(
      { ok: false, error: 'Live bank payouts are temporarily paused.' },
      { status: 503 }
    );
  }
  if (!isSwitchConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Bank payout service is not configured.' },
      { status: 503 }
    );
  }

  const cfg = getMeTreasuryConfig();
  if (!cfg.configured || !cfg.meAddress) {
    return NextResponse.json(
      { ok: false, error: 'ME Network treasury wallet is not configured on the server.' },
      { status: 503 }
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

    const amountUsdt = Number(body.amountUsdt || 0);
    if (!Number.isFinite(amountUsdt) || amountUsdt < ME_MIN_WITHDRAW_USDT || amountUsdt > 10_000) {
      return NextResponse.json(
        {
          ok: false,
          error: `Enter a withdrawal amount between ${ME_MIN_WITHDRAW_USDT} and 10,000 USDT.`,
        },
        { status: 400 }
      );
    }

    const bankCode = String(body.bankCode || '').trim();
    const bankName = String(body.bankName || '').trim() || 'Nigerian Bank';
    const accountNumber = String(body.accountNumber || '').replace(/\D/g, '');
    const accountName = String(body.accountName || '').trim();

    if (!bankCode || !/^\d{10}$/.test(accountNumber) || accountName.length < 2) {
      return NextResponse.json(
        { ok: false, error: 'Select a bank and verify a 10-digit Nigerian account number first.' },
        { status: 400 }
      );
    }

    const netUsdt = Number((amountUsdt - ME_BRIDGE_FEE_USDT).toFixed(4));
    const quote = await getSwitchOfframpQuote(netUsdt);

    const reference = crypto.randomUUID();
    const memo = `TKP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();

    const order: MeWithdrawOrder = {
      reference,
      memo,
      treasuryMeAddress: cfg.meAddress,
      amountUsdt: Number(amountUsdt.toFixed(4)),
      bridgeFeeUsdt: ME_BRIDGE_FEE_USDT,
      netUsdt,
      estimatedNgn: Math.round(quote.destinationAmount),
      rate: quote.rate,
      bankCode,
      bankName,
      accountNumber,
      accountName,
      status: 'awaiting_me_deposit',
      meDepositTxHash: null,
      receivedUusdt: null,
      switchReference: null,
      switchDepositAddress: null,
      meBridgeTxHash: null,
      error: null,
      createdAt: now,
      updatedAt: now,
    };

    saveMeWithdrawOrder(order);

    return NextResponse.json({
      ok: true,
      order,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not start ME Network withdrawal right now.',
      },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const reference = (searchParams.get('reference') || '').trim();
  if (!reference) {
    return NextResponse.json(
      { ok: false, error: 'Reference is required.' },
      { status: 400 }
    );
  }
  const existing = getMeWithdrawOrder(reference);
  if (!existing) {
    return NextResponse.json({ ok: true, cancelled: true });
  }
  if (existing.status !== 'awaiting_me_deposit') {
    return NextResponse.json(
      { ok: false, error: 'Transfer already detected and cannot be cancelled.' },
      { status: 409 }
    );
  }
  patchMeWithdrawOrder(reference, (cur) => ({
    ...cur,
    status: 'cancelled',
    updatedAt: new Date().toISOString(),
  }));
  return NextResponse.json({ ok: true, cancelled: true });
}
