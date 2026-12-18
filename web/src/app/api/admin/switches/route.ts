import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_SWITCH_NAMES,
  recordAdminAudit,
  requireAdminAuth,
  setAdminSwitch,
  type AdminSwitchName,
} from '@/lib/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const denied = requireAdminAuth(req);
  if (denied) return denied;

  let body: { name?: string; paused?: boolean };
  try {
    body = (await req.json()) as { name?: string; paused?: boolean };
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const name = String(body.name || '') as AdminSwitchName;
  if (
    !ADMIN_SWITCH_NAMES.includes(name) ||
    typeof body.paused !== 'boolean'
  ) {
    return NextResponse.json(
      { ok: false, error: 'A valid switch name and paused flag are required.' },
      { status: 400 }
    );
  }

  try {
    const switches = setAdminSwitch(name, body.paused);
    recordAdminAudit(
      'admin',
      body.paused ? 'rail.paused' : 'rail.resumed',
      name,
      body.paused ? 'Paused from TekPay Back Office' : 'Resumed from TekPay Back Office'
    );

    return NextResponse.json({ ok: true, switches });
  } catch (err) {
    console.error('[admin/switches] Failed to persist switch state:', err);
    return NextResponse.json(
      { ok: false, error: 'Could not persist kill-switch state to disk.' },
      { status: 500 }
    );
  }
}
