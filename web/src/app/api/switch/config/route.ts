import { NextResponse } from 'next/server';
import { getBscAutoBridgeRelayerStatus } from '@/lib/bsc-auto-bridge';
import { isSwitchConfigured } from '@/lib/switch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const configured = isSwitchConfigured();
  const relayer = configured
    ? await getBscAutoBridgeRelayerStatus()
    : { configured: false, ready: false, address: null, bnbBalance: null };

  return NextResponse.json({
    ok: true,
    configured,
    autoBridgeConfigured: relayer.configured,
    autoBridgeReady: relayer.ready,
    autoBridgeAddress: relayer.address,
  });
}
