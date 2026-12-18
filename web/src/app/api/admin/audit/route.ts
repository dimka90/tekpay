import { NextRequest, NextResponse } from 'next/server';
import { listAdminAudit, requireAdminAuth } from '@/lib/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = requireAdminAuth(req);
  if (denied) return denied;

  return NextResponse.json({
    ok: true,
    entries: listAdminAudit(),
  });
}
