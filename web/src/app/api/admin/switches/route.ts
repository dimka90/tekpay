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

  try {
    const body = (await req.json()) as {
      name?: string;
      paused?: boolean;
    };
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

    const switches = setAdminSwitch(name, body.paused);
    recordAdminAudit(
      'admin',
      body.paused ? 'rail.paused' : 'rail.resumed',
      name,
      body.paused ? 'Paused from TekPay Back Office' : 'Resumed from TekPay Back Office'
    );

    return NextResponse.json({ ok: true, switches });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Could not update payment rail switch.' },
      { status: 400 }
    );
  }
}
