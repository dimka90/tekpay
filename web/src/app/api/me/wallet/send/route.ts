import { NextRequest, NextResponse } from 'next/server';
import { sendFromManagedMeWallet } from '@/lib/me-managed-wallet';
import { readSessionFromRequest } from '@/lib/session';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const limited = checkSwitchRateLimit(req, 'initiate', 10);
  if (limited) return limited;

  const session = readSessionFromRequest(req);
  if (!session || session.provider === 'guest') {
    return NextResponse.json(
      { ok: false, error: 'Sign in to send from your ME Network wallet.' },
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
    const token = body.token === 'MEC' ? 'MEC' : 'USDT';
    const result = await sendFromManagedMeWallet({
      session,
      destinationInput: String(body.destination || ''),
      token,
      amount: Number(body.amount),
      memo: typeof body.memo === 'string' ? body.memo.slice(0, 80) : undefined,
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
