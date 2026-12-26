import { NextRequest, NextResponse } from 'next/server';
import {
  getManagedMeWalletOverview,
  getOwnerKeyFromSession,
} from '@/lib/me-managed-wallet';
import { readSessionFromRequest } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = readSessionFromRequest(req);
  if (!session || !getOwnerKeyFromSession(session)) {
    return NextResponse.json(
      {
        ok: false,
        authenticated: false,
        error: 'Sign in with Google/Privy or a verified wallet to access your ME Network wallet.',
      },
      { status: 401 }
    );
  }

  try {
    const overview = await getManagedMeWalletOverview(session);
    if (!overview) {
      return NextResponse.json(
        { ok: false, error: 'Could not provision ME Network wallet.' },
        { status: 400 }
      );
    }
    const res = NextResponse.json({ ok: true, authenticated: true, wallet: overview });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to load ME Network wallet.',
      },
      { status: 500 }
    );
  }
}
