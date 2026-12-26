import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  broadcastSignedCosmosTxBytes,
  ME_BRIDGE_FEE_USDT,
  saveMeWithdrawOrder,
  toMicroUnits,
  type MeWithdrawOrder,
} from '@/lib/me-cosmos-withdraw';
import {
  assertSameOriginRequest,
  getOwnerKeyFromSession,
} from '@/lib/me-managed-wallet';
import { readSessionFromRequest } from '@/lib/session';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Zero-custody broadcast endpoint: relays a browser-signed Cosmos TxRaw (base64)
 * to ME Hub Mainnet and optionally records a Naira withdrawal order for live polling.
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
      withdrawMeta?: {
        senderMeAddress: string;
        memo: string;
        amountUsdt: number;
        netUsdt: number;
        estimatedNgn: number;
        rate: number;
        bankCode: string;
        bankName: string;
        accountNumber: string;
        accountName: string;
        switchReference: string;
        switchDepositAddress: string;
      };
    };

    const txBytesBase64 = String(body.txBytesBase64 || '').trim();
    if (!txBytesBase64 || txBytesBase64.length > 32_000) {
      return NextResponse.json(
        { ok: false, error: 'Signed transaction bytes are required.' },
        { status: 400 }
      );
    }

    const { txHash } = await broadcastSignedCosmosTxBytes(txBytesBase64);

    let order: MeWithdrawOrder | null = null;
    if (body.withdrawMeta) {
      const m = body.withdrawMeta;
      const now = new Date().toISOString();
      order = {
        reference: crypto.randomUUID(),
        ownerKey,
        memo: m.memo,
        treasuryMeAddress: m.senderMeAddress,
        amountUsdt: m.amountUsdt,
        bridgeFeeUsdt: ME_BRIDGE_FEE_USDT,
        netUsdt: m.netUsdt,
        estimatedNgn: m.estimatedNgn,
        rate: m.rate,
        bankCode: m.bankCode,
        bankName: m.bankName,
        accountNumber: m.accountNumber,
        accountName: m.accountName,
        status: 'switch_paying',
        meDepositTxHash: txHash,
        receivedUusdt: toMicroUnits(m.amountUsdt),
        switchReference: m.switchReference,
        switchDepositAddress: m.switchDepositAddress,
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
