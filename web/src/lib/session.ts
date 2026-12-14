import crypto from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';

export const SESSION_COOKIE_NAME = 'tekpay_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getSessionSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.SANDBOX_WEBHOOK_SECRET ||
    'tekpay-harbor-2026-session-signing-key-v1'
  );
}

export interface TekPaySession {
  id: string;
  provider: 'privy' | 'wallet' | 'email' | 'guest';
  address: string;
  email: string | null;
  meId: string;
  verifiedSignature: boolean;
  issuedAt: number;
  expiresAt: number;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function hmacSign(payloadB64: string): string {
  return base64UrlEncode(
    crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest()
  );
}

export function createSignedSessionToken(
  data: Omit<TekPaySession, 'id' | 'issuedAt' | 'expiresAt'>
): { token: string; session: TekPaySession } {
  const now = Math.floor(Date.now() / 1000);
  const session: TekPaySession = {
    ...data,
    id: `sess_${crypto.randomBytes(8).toString('hex')}`,
    issuedAt: now,
    expiresAt: now + SESSION_TTL_SECONDS,
  };
  const payload = base64UrlEncode(JSON.stringify(session));
  const sig = hmacSign(payload);
  return { token: `${payload}.${sig}`, session };
}

export function verifySignedSessionToken(token: string | undefined): TekPaySession | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;

  const expected = hmacSign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(payload)) as TekPaySession;
    const now = Math.floor(Date.now() / 1000);
    if (!parsed.expiresAt || parsed.expiresAt < now) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readSessionFromRequest(req: NextRequest): TekPaySession | null {
  const raw = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySignedSessionToken(raw);
}

function isHttpsRequest(req?: NextRequest): boolean {
  if (!req) return process.env.NODE_ENV === 'production';
  const forwarded = req.headers.get('x-forwarded-proto');
  if (forwarded) return forwarded.split(',')[0].trim() === 'https';
  return req.nextUrl.protocol === 'https:';
}

export function attachSessionCookie(
  res: NextResponse,
  token: string,
  req?: NextRequest
): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse, req?: NextRequest): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
}

/**
 * Stateless signed challenge nonce for EIP-191 wallet sign-in (5-minute TTL).
 */
export function createSignedNonce(): { nonce: string; expiresAt: number } {
  const raw = crypto.randomBytes(12).toString('hex');
  const expiresAt = Math.floor(Date.now() / 1000) + 300;
  const body = `${raw}.${expiresAt}`;
  const sig = hmacSign(body).slice(0, 16);
  return { nonce: `${body}.${sig}`, expiresAt };
}

export function verifySignedNonce(nonce: string): boolean {
  const parts = nonce.split('.');
  if (parts.length !== 3) return false;
  const [raw, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = hmacSign(`${raw}.${expStr}`).slice(0, 16);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function buildSignInMessage(address: string, nonce: string): string {
  return [
    'Sign in to TekPay on Meta Earth Network (chainId: 400)',
    '',
    `Wallet: ${address}`,
    `Nonce: ${nonce}`,
    'This signature proves wallet ownership and costs 0 MEC.',
  ].join('\n');
}
