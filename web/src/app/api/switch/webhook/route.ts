import { NextRequest, NextResponse } from 'next/server';
import {
  advanceSwitchStatus,
  getSwitchOnrampOrder,
  saveSwitchOnrampOrder,
  triggerAutoBridgeForOrder,
  type SwitchOrderStatus,
} from '@/lib/bsc-auto-bridge';
import {
  getSwitchPaymentStatus,
  verifySwitchWebhookSignature,
  withinSwitchReplayWindow,
} from '@/lib/switch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function normalizeWord(raw: string): SwitchOrderStatus {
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
    data?: {
      reference?: string;
      status?: string;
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

  if (reference && rawStatus) {
    const order = getSwitchOnrampOrder(reference);
    if (order) {
      const normalized = advanceSwitchStatus(
        order.switchStatus,
        normalizeWord(rawStatus)
      );
      if (order.switchStatus !== normalized) {
        saveSwitchOnrampOrder({
          ...order,
          switchStatus: normalized,
          updatedAt: new Date().toISOString(),
        });
      }

      // Treat webhook as an untrusted hint: verify authoritative status + settled
      // amount directly from Switch API, then trigger auto-bridge asynchronously so
      // Switch receives HTTP 200 fast without webhook retry storms.
      if (
        normalized === 'completed' &&
        order.deliveryMode === 'auto-bridge' &&
        order.bridgeStatus !== 'bridged'
      ) {
        void (async () => {
          try {
            const verified = await getSwitchPaymentStatus(reference);
            if (verified.normalized === 'completed') {
              await triggerAutoBridgeForOrder(
                reference,
                verified.destinationAmount
              );
            }
          } catch {
            // Next client status poll will safely retry/reconcile
          }
        })();
      }
    }
  }

  return NextResponse.json({ ok: true });
}
