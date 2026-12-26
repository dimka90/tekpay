import { NextRequest, NextResponse } from 'next/server';
import {
  broadcastSignedCosmosTxBytes,
  getMeWithdrawOrder,
  saveMeWithdrawOrder,
  toMicroUnits,
  type MeWithdrawOrder,
} from '@/lib/me-cosmos-withdraw';
import {
  assertSameOriginRequest,
  getOwnerKeyFromSession,
} from '@/lib/me-managed-wallet';
import {
  markPreparedWithdrawIntentConsumed,
  peekPreparedWithdrawIntent,
} from '@/lib/me-tx-intents';
import { readSessionFromRequest } from '@/lib/session';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Zero-custody broadcast endpoint: relays a browser-signed Cosmos TxRaw (base64)
 * to ME Hub Mainnet. If `switchReference` is provided, loads the authoritative
 * server-side prepared intent (never trusting client financial metadata) and
 * enforces single-use idempotency.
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
      txBytesBase64?: string;
      switchReference?: string;
    };

    const txBytesBase64 = String(body.txBytesBase64 || '').trim();
    if (!txBytesBase64 || txBytesBase64.length > 32_000) {
      return NextResponse.json(
        { ok: false, error: 'Signed transaction bytes are required.' },
        { status: 400 }
      );
    }

    const switchRef = typeof body.switchReference === 'string' ? body.switchReference.trim() : '';
    let intent = null;
    if (switchRef) {
      intent = peekPreparedWithdrawIntent(switchRef);
      if (!intent) {
        return NextResponse.json(
          { ok: false, error: 'Prepared withdrawal session expired or not found.' },
          { status: 404 }
        );
      }
      if (intent.ownerKey !== ownerKey) {
        return NextResponse.json(
          { ok: false, error: 'Withdrawal intent belongs to another account.' },
          { status: 403 }
        );
      }
      if (intent.consumed || getMeWithdrawOrder(switchRef)) {
        return NextResponse.json(
          { ok: false, error: 'This withdrawal has already been broadcast.' },
          { status: 409 }
        );
      }
    }

    const { txHash } = await broadcastSignedCosmosTxBytes(txBytesBase64);

    let order: MeWithdrawOrder | null = null;
    if (intent) {
      markPreparedWithdrawIntentConsumed(intent.switchReference);
      const now = new Date().toISOString();
      order = {
        reference: intent.switchReference,
        ownerKey: intent.ownerKey,
        memo: intent.memo,
        treasuryMeAddress: intent.senderMeAddress,
        amountUsdt: intent.amountUsdt,
        bridgeFeeUsdt: intent.bridgeFeeUsdt,
        netUsdt: intent.netUsdt,
        estimatedNgn: intent.estimatedNgn,
        rate: intent.rate,
        bankCode: intent.bankCode,
        bankName: intent.bankName,
        accountNumber: intent.accountNumber,
        accountName: intent.accountName,
        status: 'switch_paying',
        meDepositTxHash: txHash,
        receivedUusdt: toMicroUnits(intent.amountUsdt),
        switchReference: intent.switchReference,
        switchDepositAddress: intent.switchDepositAddress,
        meBridgeTxHash: txHash,
        error: null,
        createdAt: now,
        updatedAt: now,
      };
      saveMeWithdrawOrder(order);
    }

    return NextResponse.json({ ok: true, txHash, order });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'ME Network broadcast failed.',
      },
      { status: 400 }
    );
  }
}
