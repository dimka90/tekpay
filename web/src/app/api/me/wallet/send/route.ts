import { NextRequest, NextResponse } from 'next/server';
import {
  assertSameOriginRequest,
  getOwnerKeyFromSession,
  sendFromManagedMeWallet,
} from '@/lib/me-managed-wallet';
import { readSessionFromRequest } from '@/lib/session';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const originErr = assertSameOriginRequest(req);
  if (originErr) {
    return NextResponse.json({ ok: false, error: originErr }, { status: 403 });
  }

  const limited = checkSwitchRateLimit(req, 'initiate', 10);
  if (limited) return limited;

  const session = readSessionFromRequest(req);
  if (!session || !getOwnerKeyFromSession(session)) {
    return NextResponse.json(
      { ok: false, error: 'Sign in with Google/Privy or a verified wallet to send from ME Network.' },
      { status: 401 }
    );
  }

  try {
    const body = (await req.json()) as {
      destination?: string;
      token?: string;
      amount?: number;
      memo?: string;
    };
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000) {
      return NextResponse.json(
        { ok: false, error: 'Enter a valid amount greater than zero.' },
        { status: 400 }
      );
    }
    const token = body.token === 'MEC' ? 'MEC' : 'USDT';
    const result = await sendFromManagedMeWallet({
      session,
      destinationInput: String(body.destination || ''),
      token,
      amount,
      memo: typeof body.memo === 'string' ? body.memo.trim().slice(0, 80) : undefined,
    });
    return NextResponse.json({ ok: true, ...result, token });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'ME Network transfer failed.',
      },
      { status: 400 }
    );
  }
}
