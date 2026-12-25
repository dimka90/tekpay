import { NextRequest, NextResponse } from 'next/server';
import { getSwitchMobileProviders } from '@/lib/switch';
import { findSwitchCountry } from '@/lib/switch-countries';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const countryParam = searchParams.get('country') || 'UG';
  const cfg = findSwitchCountry(countryParam);
  if (!cfg) {
    return NextResponse.json(
      { ok: false, error: 'Unsupported country code.' },
      { status: 400 }
    );
  }

  if (cfg.channel !== 'MOBILEMONEY') {
    return NextResponse.json({
      ok: true,
      country: cfg.code,
      dialCode: cfg.dialCode,
      phonePlaceholder: cfg.phonePlaceholder,
      providers: [],
    });
  }

  const providers = await getSwitchMobileProviders(cfg.code);
  return NextResponse.json({
    ok: true,
    country: cfg.code,
    dialCode: cfg.dialCode,
    phonePlaceholder: cfg.phonePlaceholder,
    providers,
  });
}
