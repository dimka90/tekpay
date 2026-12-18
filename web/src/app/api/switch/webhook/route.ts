import { NextRequest, NextResponse } from 'next/server';
import {
  getSwitchOnrampOrder,
  saveSwitchOnrampOrder,
  triggerAutoBridgeForOrder,
} from '@/lib/bsc-auto-bridge';
import {
  verifySwitchWebhookSignature,
  withinSwitchReplayWindow,
} from '@/lib/switch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function normalizeWord(
  raw: string
): 'waiting' | 'processing' | 'completed' | 'failed' | 'expired' {
  const word = raw.toUpperCase();
  if (word === 'COMPLETED') return 'completed';
  if (word === 'AWAITING_DEPOSIT') return 'waiting';
  if (word === 'FAILED' || word === 'REVERSED' || word === 'BLOCKED') {
    return 'failed';
  }
  if (word.includes('EXPIRE')) return 'expired';
  return 'processing';
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get('x-switch-signature') || undefined;
  const timestamp = req.headers.get('x-switch-timestamp') || undefined;

  if (!verifySwitchWebhookSignature(rawBody, signature)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid webhook signature.' },
      { status: 401 }
    );
  }

  if (!withinSwitchReplayWindow(timestamp)) {
    return NextResponse.json(
      { ok: false, error: 'Webhook timestamp outside replay window.' },
      { status: 401 }
    );
  }

  let payload: {
    reference?: string;
    status?: string;
    destination?: { amount?: number };
    data?: {
      reference?: string;
      status?: string;
      destination?: { amount?: number };
    };
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Malformed JSON body.' },
      { status: 400 }
    );
  }

  const reference = String(
    payload.reference || payload.data?.reference || ''
  ).trim();
  const rawStatus = String(payload.status || payload.data?.status || '').trim();
  const destAmount =
    typeof payload.destination?.amount === 'number'
      ? payload.destination.amount
      : typeof payload.data?.destination?.amount === 'number'
        ? payload.data.destination.amount
        : null;

  if (reference && rawStatus) {
    const order = getSwitchOnrampOrder(reference);
    if (order) {
      const normalized = normalizeWord(rawStatus);
      const updated = {
        ...order,
        switchStatus: normalized,
        updatedAt: new Date().toISOString(),
      };
      saveSwitchOnrampOrder(updated);

      if (
        normalized === 'completed' &&
        updated.deliveryMode === 'auto-bridge' &&
        updated.bridgeStatus !== 'bridged'
      ) {
        await triggerAutoBridgeForOrder(reference, destAmount).catch(() => null);
      }
    }
  }

  return NextResponse.json({ ok: true });
}
