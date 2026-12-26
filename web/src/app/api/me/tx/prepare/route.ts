import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { parseMeBridgeDestination } from '@/lib/me-bridge';
import {
  getMeAccountAuth,
  getMeTreasuryBalances,
  getMeTreasuryConfig,
  ME_BRIDGE_FEE_USDT,
  ME_MIN_WITHDRAW_USDT,
} from '@/lib/me-cosmos-withdraw';
import {
  assertSameOriginRequest,
  ensureManagedWalletGas,
  getOwnerKeyFromSession,
} from '@/lib/me-managed-wallet';
import {
  canSponsorGasForOwner,
  recordGasSponsorForOwner,
  savePreparedWithdrawIntent,
} from '@/lib/me-tx-intents';
import { readSessionFromRequest } from '@/lib/session';
import { getSwitchOfframpQuote, initiateSwitchOfframp } from '@/lib/switch';
import { checkSwitchRateLimit, getCanonicalSwitchCallbackUrl } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Zero-custody prepare endpoint for browser-signed ME Network Mainnet transactions:
 * 1. Verifies sender has on-chain USDT before sponsoring 0.015 MEC gas (anti-Sybil + daily cap).
 * 2. Returns Cosmos accountNumber & sequence for browser SIGN_MODE_DIRECT signing.
 * 3. For Naira cashouts, initiates Switch offramp and persists a server-side prepare intent
 *    keyed by switchReference + ownerKey so broadcast never trusts client financial metadata.
 */
export async function POST(req: NextRequest) {
  const originErr = assertSameOriginRequest(req);
  if (originErr) {
    return NextResponse.json({ ok: false, error: originErr }, { status: 403 });
  }
  const limited = checkSwitchRateLimit(req, 'initiate', 12);
  if (limited) return limited;

  const session = readSessionFromRequest(req);
  const ownerKey = getOwnerKeyFromSession(session);
  if (!session || !ownerKey) {
    return NextResponse.json(
      { ok: false, error: 'Sign in with Google/Privy or a verified wallet first.' },
      { status: 401 }
    );
  }

  try {
    const body = (await req.json()) as {
      senderMeAddress?: string;
      kind?: 'send' | 'withdraw_naira';
      amountUsdt?: number;
      bankCode?: string;
      bankName?: string;
      accountNumber?: string;
      accountName?: string;
      sponsorGas?: boolean;
    };

    const parsedSender = parseMeBridgeDestination(String(body.senderMeAddress || ''));
    if (!parsedSender.ok) {
      return NextResponse.json(
        { ok: false, error: 'Valid ME Network sender address (me1…) is required.' },
        { status: 400 }
      );
    }
    const senderMeAddress = parsedSender.dest.meAddress;
    const senderBal = await getMeTreasuryBalances(senderMeAddress);

    if (body.kind === 'withdraw_naira') {
      const amountUsdt = Number(body.amountUsdt);
      if (!Number.isFinite(amountUsdt) || amountUsdt < ME_MIN_WITHDRAW_USDT || amountUsdt > 10_000) {
        return NextResponse.json(
          {
            ok: false,
            error: `Enter a withdrawal amount between ${ME_MIN_WITHDRAW_USDT} and 10,000 USDT.`,
          },
          { status: 400 }
        );
      }
      if (senderBal.usdt < amountUsdt) {
        return NextResponse.json(
          {
            ok: false,
            error: `Insufficient ME Network USDT. Available: ${senderBal.usdt.toFixed(2)} USDT.`,
          },
          { status: 400 }
        );
      }
    }

    // Anti-Sybil gas sponsorship: skip sponsorship if user already holds enough MEC for this tx
    const minNeededMec = body.kind === 'withdraw_naira' ? 0.011 : 0.0046;
    if (body.sponsorGas !== false && senderBal.mec < minNeededMec) {
      if (senderBal.usdt < 0.5) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Deposit at least 0.50 USDT on ME Network before requesting gas sponsorship.',
          },
          { status: 400 }
        );
      }
      if (!canSponsorGasForOwner(ownerKey)) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Daily gas sponsorship limit reached for this account. Try again tomorrow or hold 0.01 MEC.',
          },
          { status: 429 }
        );
      }
      const sp = await ensureManagedWalletGas(senderMeAddress);
      if (sp.sponsored) {
        recordGasSponsorForOwner(ownerKey);
      }
    }

    const auth = await getMeAccountAuth(senderMeAddress);

    if (body.kind === 'withdraw_naira') {
      const amountUsdt = Number(body.amountUsdt);
      const bankCode = String(body.bankCode || '').trim();
      const bankName = String(body.bankName || '').trim() || 'Nigerian Bank';
      const accountNumber = String(body.accountNumber || '').replace(/\D/g, '');
      const accountName = String(body.accountName || '').trim();
      if (!bankCode || accountNumber.length !== 10 || !accountName) {
        return NextResponse.json(
          { ok: false, error: 'Select a Nigerian bank and verify your 10-digit account first.' },
          { status: 400 }
        );
      }

      const treasury = getMeTreasuryConfig();
      if (!treasury.evmAddress) {
        return NextResponse.json(
          { ok: false, error: 'Treasury refund address is not configured.' },
          { status: 503 }
        );
      }

      const netUsdt = Number((amountUsdt - ME_BRIDGE_FEE_USDT).toFixed(4));
      const quote = await getSwitchOfframpQuote(netUsdt);
      const switchRef = crypto.randomUUID();
      const off = await initiateSwitchOfframp({
        reference: switchRef,
        amountUsdt: netUsdt,
        bankCode,
        accountNumber,
        accountName,
        refundAddress: treasury.evmAddress,
        callbackUrl: getCanonicalSwitchCallbackUrl(),
      });
      if (!off.depositAddress) {
        return NextResponse.json(
          { ok: false, error: 'Switch did not return a settlement address.' },
          { status: 502 }
        );
      }

      const memo = `TKP-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
      const estimatedNgn = Math.round(quote.destinationAmount);

      savePreparedWithdrawIntent({
        switchReference: switchRef,
        ownerKey,
        senderMeAddress,
        memo,
        amountUsdt,
        netUsdt,
        bridgeFeeUsdt: ME_BRIDGE_FEE_USDT,
        estimatedNgn,
        rate: quote.rate,
        bankCode,
        bankName,
        accountNumber,
        accountName,
        switchDepositAddress: off.depositAddress,
      });

      return NextResponse.json({
        ok: true,
        accountNumber: auth.accountNumber.toString(),
        sequence: auth.sequence.toString(),
        switchReference: switchRef,
        switchDepositAddress: off.depositAddress,
        netUsdt,
        bridgeFeeUsdt: ME_BRIDGE_FEE_USDT,
        estimatedNgn,
        rate: quote.rate,
        memo,
      });
    }

    return NextResponse.json({
      ok: true,
      accountNumber: auth.accountNumber.toString(),
      sequence: auth.sequence.toString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Could not prepare ME Network transaction.',
      },
      { status: 400 }
    );
  }
}
