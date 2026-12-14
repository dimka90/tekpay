import { NextRequest, NextResponse } from 'next/server';
import { readSessionFromRequest } from '@/lib/session';

export async function GET(req: NextRequest) {
  const session = readSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ authenticated: false, session: null });
  }
  return NextResponse.json({ authenticated: true, session });
}
