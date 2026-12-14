import { NextRequest, NextResponse } from 'next/server';
import { readSessionFromRequest } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = readSessionFromRequest(req);
  const res = session
    ? NextResponse.json({ authenticated: true, session })
    : NextResponse.json({ authenticated: false, session: null });
  res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  return res;
}
