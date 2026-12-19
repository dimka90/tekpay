import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_SESSION_COOKIE,
  attachAdminSessionCookie,
  clearAdminSessionCookie,
  isAdminConfigured,
  isValidAdminToken,
  recordAdminAudit,
  verifyAdminSessionCookie,
} from '@/lib/admin';
import { checkSwitchRateLimit, getClientIpForLog } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const configured = isAdminConfigured();
  const authenticated =
    configured &&
    verifyAdminSessionCookie(req.cookies.get(ADMIN_SESSION_COOKIE)?.value);

  return NextResponse.json(
    {
      ok: true,
      configured,
      authenticated,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  const limited = checkSwitchRateLimit(req, 'admin', 20, 60_000);
  if (limited) return limited;

  if (!isAdminConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'Admin console is disabled (set ADMIN_TOKEN with at least 16 characters).',
      },
      { status: 503 }
    );
  }

  let body: { token?: string } | null = null;
  try {
    body = (await req.json()) as { token?: string };
  } catch {
    body = null;
  }

  const candidate = String(body?.token || '').trim();
  if (!isValidAdminToken(candidate)) {
    const lockedOut = checkSwitchRateLimit(req, 'admin_fail', 6, 5 * 60_000);
    recordAdminAudit(
      'system',
      'auth.denied',
      getClientIpForLog(req),
      lockedOut
        ? 'Rate-limited after repeated failed admin auth attempts'
        : 'Invalid admin token'
    );
    if (lockedOut) return lockedOut;
    return NextResponse.json(
      { ok: false, error: 'Not allowed' },
      { status: 401 }
    );
  }

  const res = NextResponse.json({ ok: true, authenticated: true });
  attachAdminSessionCookie(res, req);
  recordAdminAudit('admin', 'auth.login', getClientIpForLog(req), 'Signed in via Back Office');
  return res;
}

export async function DELETE(req: NextRequest) {
  const res = NextResponse.json({ ok: true, authenticated: false });
  clearAdminSessionCookie(res, req);
  return res;
}
