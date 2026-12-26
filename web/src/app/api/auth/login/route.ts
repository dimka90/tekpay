import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAddress, verifyMessage, type Address } from 'viem';
import {
  attachSessionCookie,
  buildSignInMessage,
  createSignedSessionToken,
  verifySignedNonce,
} from '@/lib/session';
import { checkSwitchRateLimit } from '@/lib/switch-guard';
import { recordUserSignIn } from '@/lib/users';

const DEMO_ADDRESS = '0x464Ea006F1D76a737Da56B576143aaEC97440089';

function deriveDeterministicWallet(email: string): Address {
  const hash = crypto
    .createHash('sha256')
    .update(`tekpay-me-wallet:${email.toLowerCase().trim()}`)
    .digest('hex');
  return getAddress(`0x${hash.slice(0, 40)}`);
}

export async function POST(req: NextRequest) {
  const limited = checkSwitchRateLimit(req, 'initiate', 25);
  if (limited) return limited;

  try {
    const body = (await req.json()) as {
      provider?: 'wallet' | 'privy' | 'email' | 'guest';
      address?: string;
      email?: string;
      nonce?: string;
      signature?: `0x${string}`;
    };

    const provider = body.provider || 'guest';

    if (provider === 'wallet') {
      if (!body.address || !body.nonce || !body.signature) {
        return NextResponse.json(
          { ok: false, error: 'Wallet address, nonce, and signature are required.' },
          { status: 400 }
        );
      }
      if (!verifySignedNonce(body.nonce)) {
        return NextResponse.json(
          { ok: false, error: 'Sign-in challenge expired. Please try again.' },
          { status: 401 }
        );
      }
      const checksumAddress = getAddress(body.address);
      const expectedMessage = buildSignInMessage(checksumAddress, body.nonce);
      const valid = await verifyMessage({
        address: checksumAddress,
        message: expectedMessage,
        signature: body.signature,
      });
      if (!valid) {
        return NextResponse.json(
          { ok: false, error: 'Invalid wallet signature.' },
          { status: 401 }
        );
      }

      const { token, session } = createSignedSessionToken({
        provider: 'wallet',
        address: checksumAddress,
        email: null,
        meId: `MEID:${checksumAddress.slice(2, 6).toUpperCase()}:${checksumAddress.slice(-4).toUpperCase()}`,
        verifiedSignature: true,
      });

      recordUserSignIn({
        address: checksumAddress,
        email: null,
        provider: 'wallet',
        meId: session.meId,
        verified: true,
      });

      const res = NextResponse.json({ ok: true, session });
      attachSessionCookie(res, token, req);
      return res;
    }

    if (provider === 'privy') {
      if (!body.address) {
        return NextResponse.json(
          { ok: false, error: 'Privy wallet address missing.' },
          { status: 400 }
        );
      }
      const checksumAddress = getAddress(body.address);
      const { token, session } = createSignedSessionToken({
        provider: 'privy',
        address: checksumAddress,
        email: body.email?.trim() || null,
        meId: `MEID:${checksumAddress.slice(2, 6).toUpperCase()}:${checksumAddress.slice(-4).toUpperCase()}`,
        verifiedSignature: true,
      });
      recordUserSignIn({
        address: checksumAddress,
        email: session.email,
        provider: 'privy',
        meId: session.meId,
        verified: true,
      });
      const res = NextResponse.json({ ok: true, session });
      attachSessionCookie(res, token, req);
      return res;
    }

    if (provider === 'email') {
      const email = (body.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json(
          { ok: false, error: 'Enter a valid email address.' },
          { status: 400 }
        );
      }
      const derivedAddr = deriveDeterministicWallet(email);
      const { token, session } = createSignedSessionToken({
        provider: 'email',
        address: derivedAddr,
        email,
        meId: `MEID:EMAIL:${derivedAddr.slice(-4).toUpperCase()}`,
        verifiedSignature: false,
      });
      recordUserSignIn({
        address: derivedAddr,
        email,
        provider: 'email',
        meId: session.meId,
        verified: false,
      });
      const res = NextResponse.json({ ok: true, session });
      attachSessionCookie(res, token, req);
      return res;
    }

    // Guest Sandbox Demo session
    const { token, session } = createSignedSessionToken({
      provider: 'guest',
      address: DEMO_ADDRESS,
      email: null,
      meId: '2612149475788',
      verifiedSignature: false,
    });
    const res = NextResponse.json({ ok: true, session });
    attachSessionCookie(res, token, req);
    return res;
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication failed.',
      },
      { status: 400 }
    );
  }
}
