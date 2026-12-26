import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { parseMeBridgeDestination } from '@/lib/me-bridge';
import {
  getMeAccountAuth,
  getMeTreasuryConfig,
  ME_BRIDGE_FEE_USDT,
  ME_MIN_WITHDRAW_USDT,
} from '@/lib/me-cosmos-withdraw';
import {
  assertSameOriginRequest,
  ensureManagedWalletGas,
  getOwnerKeyFromSession,
} from '@/lib/me-managed-wallet';
import { readSessionFromRequest } from '@/lib/session';
import { getSwitchOfframpQuote, initiateSwitchOfframp } from '@/lib/switch';
import { checkSwitchRateLimit, getCanonicalSwitchCallbackUrl } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Zero-custody prepare endpoint for browser-signed ME Network Mainnet transactions:
 * 1. Sponsors 0.015 MEC gas if the user's self-custodial me1... wallet needs gas.
 * 2. Returns Cosmos accountNumber & sequence for browser SIGN_MODE_DIRECT signing.
 * 3. For Naira bank cashouts, initiates Switch offramp and returns the BSC settlement address.
 * Never receives or stores user private keys.
 */
export async function POST(req: NextRequest) {
  const originErr = assertSameOriginRequest(req);
  if (originErr) {
    return NextResponse.json({ ok: false, error: originErr }, { status: 403 });
  }
  const limited = checkSwitchRateLimit(req, 'initiate', 12);
  if (limited) return limited;

  const session = readSessionFromRequest(req);
  if (!session || !getOwnerKeyFromSession(session)) {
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

    if (body.sponsorGas !== false) {
      await ensureManagedWalletGas(senderMeAddress);
    }

    const auth = await getMeAccountAuth(senderMeAddress);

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
      return NextResponse.json({
        ok: true,
        accountNumber: auth.accountNumber.toString(),
        sequence: auth.sequence.toString(),
        switchReference: switchRef,
        switchDepositAddress: off.depositAddress,
        netUsdt,
        bridgeFeeUsdt: ME_BRIDGE_FEE_USDT,
        estimatedNgn: Math.round(quote.destinationAmount),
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
