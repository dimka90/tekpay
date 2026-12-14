import { NextRequest, NextResponse } from 'next/server';
import { buildSignInMessage, createSignedNonce } from '@/lib/session';

export async function GET(req: NextRequest) {
  const address = (new URL(req.url).searchParams.get('address') || '').trim();
  const { nonce, expiresAt } = createSignedNonce();
  return NextResponse.json({
    ok: true,
    nonce,
    expiresAt,
    message: address ? buildSignInMessage(address, nonce) : null,
  });
}
