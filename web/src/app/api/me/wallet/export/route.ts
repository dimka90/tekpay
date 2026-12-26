import { NextRequest, NextResponse } from 'next/server';
import {
  assertSameOriginRequest,
  exportManagedMeWalletPrivateKey,
  getOwnerKeyFromSession,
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

  const limited = checkSwitchRateLimit(req, 'initiate', 6);
  if (limited) return limited;

  const session = readSessionFromRequest(req);
  if (!session || !getOwnerKeyFromSession(session)) {
    return NextResponse.json(
      { ok: false, error: 'Sign in with Google/Privy or a verified wallet to export your key.' },
      { status: 401 }
    );
  }

  try {
    const exported = exportManagedMeWalletPrivateKey(session);
    const res = NextResponse.json({
      ok: true,
      meAddress: exported.meAddress,
      evmAddress: exported.evmAddress,
      privateKey: exported.privateKey,
    });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Could not export ME Network wallet key.',
      },
      { status: 400 }
    );
  }
}
