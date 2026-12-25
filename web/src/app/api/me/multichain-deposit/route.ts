import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  advanceSwitchStatus,
  createInitialSwitchOrder,
  getBscAutoBridgeRelayerStatus,
  getSwitchOnrampOrder,
  patchSwitchOnrampOrder,
  sanitizeOrderForClient,
  triggerAutoBridgeForOrder,
} from '@/lib/bsc-auto-bridge';
import { parseMeBridgeDestination } from '@/lib/me-bridge';
import {
  createMultichainDepositQuote,
  findMultichainRail,
  getMultichainDepositStatus,
} from '@/lib/multichain-deposit';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const limited = checkSwitchRateLimit(req, 'initiate', 12);
  if (limited) return limited;

  try {
    const body = (await req.json()) as {
      railId?: string;
      amount?: number;
      destinationInput?: string;
    };

    const rail = findMultichainRail(body.railId);
    if (!rail) {
      return NextResponse.json(
        { ok: false, error: 'Choose a supported deposit network and token.' },
        { status: 400 }
      );
    }

    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount < rail.minUsd || amount > 50_000) {
      return NextResponse.json(
        {
          ok: false,
          error: `Minimum deposit on ${rail.chain} (${rail.token}) is $${rail.minUsd}.`,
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
    const recipientBsc =
      deliveryMode === 'auto-bridge' && relayer.address
        ? relayer.address
        : parsedDest.dest.hexAddress;

    const quote = await createMultichainDepositQuote({
      rail,
      amount: Number(amount.toFixed(2)),
      recipientBscAddress: recipientBsc,
      refundAddress: parsedDest.dest.hexAddress,
    });

    const expectedUsdt = Number(Number(quote.amountOutFormatted).toFixed(4)) || amount;
    const reference = randomUUID();

    const order = createInitialSwitchOrder({
      reference,
      country: rail.chainShort,
      currency: rail.token,
      channel: 'BANK',
      sourceAmount: amount,
      amountNgn: amount,
      expectedUsdt,
      rate: 1,
      userDestHex: parsedDest.dest.hexAddress,
      userDestMe: parsedDest.dest.meAddress,
      userDestBytes32: parsedDest.dest.bytes32Destination,
      deliveryMode,
      switchWalletTarget: recipientBsc,
      bankName: `${rail.chain} (${rail.token})`,
      accountNumber: quote.depositAddress,
      accountName: `${rail.chain} Deposit`,
      paymentUrl: null,
      note: [
        `Send exactly ${quote.amountInFormatted} ${rail.token} on ${rail.chain} to the address above.`,
        deliveryMode === 'auto-bridge'
          ? 'Once confirmed, TekPay automatically credits USDT to your ME Network wallet.'
          : 'Once confirmed, USDT is delivered to your BNB Chain address.',
      ],
      expiresAt: quote.deadline,
    });

    return NextResponse.json({
      ok: true,
      order: sanitizeOrderForClient(order),
      deposit: {
        reference,
        railId: rail.id,
        chain: rail.chain,
        token: rail.token,
        depositAddress: quote.depositAddress,
        amountIn: quote.amountInFormatted,
        expectedUsdt,
        timeEstimate: quote.timeEstimate,
        deadline: quote.deadline,
        deliveryMode,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not generate a deposit address right now.',
      },
      { status: 400 }
    );
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const reference = (searchParams.get('reference') || '').trim();
  if (!reference) {
    return NextResponse.json(
      { ok: false, error: 'Reference is required.' },
      { status: 400 }
    );
  }

  let order = getSwitchOnrampOrder(reference);
  if (!order) {
    return NextResponse.json(
      { ok: false, error: 'Deposit order not found.' },
      { status: 404 }
    );
  }

  try {
    const status = await getMultichainDepositStatus(order.accountNumber);
    const updated = patchSwitchOnrampOrder(reference, (current) => ({
      ...current,
      switchStatus: advanceSwitchStatus(current.switchStatus, status.normalized),
      expectedUsdt: status.amountOutUsdt ?? current.expectedUsdt,
      updatedAt: new Date().toISOString(),
    }));
    if (updated) order = updated;

    if (order.switchStatus === 'completed' && order.deliveryMode === 'auto-bridge') {
      const bridged = await triggerAutoBridgeForOrder(
        reference,
        status.amountOutUsdt ?? order.expectedUsdt
      );
      if (bridged) order = bridged;
    }

    return NextResponse.json({
      ok: true,
      rawStatus: status.rawStatus,
      order: sanitizeOrderForClient(order),
    });
  } catch (err) {
    return NextResponse.json({
      ok: true,
      rawStatus: order.switchStatus.toUpperCase(),
      order: sanitizeOrderForClient(order),
      warning: err instanceof Error ? err.message : undefined,
    });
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
  const existing = getSwitchOnrampOrder(reference);
  if (!existing) {
    return NextResponse.json({ ok: true, cancelled: true });
  }
  if (existing.switchStatus !== 'waiting' || existing.bridgeStatus !== 'idle') {
    return NextResponse.json(
      { ok: false, error: 'Deposit is already in progress and cannot be cancelled.' },
      { status: 409 }
    );
  }
  patchSwitchOnrampOrder(reference, (current) => ({
    ...current,
    switchStatus: 'expired',
    updatedAt: new Date().toISOString(),
  }));
  return NextResponse.json({ ok: true, cancelled: true });
}
