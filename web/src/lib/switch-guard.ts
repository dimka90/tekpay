import { NextRequest, NextResponse } from 'next/server';

interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 2000;

function extractClientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

export function getClientIpForLog(req: NextRequest): string {
  const ip = extractClientIp(req);
  if (ip === 'unknown') return 'unknown';
  return ip.length > 24 ? `${ip.slice(0, 18)}…` : ip;
}

const TRUSTED_EXPLORER_HOSTS = new Set([
  'bscscan.com',
  'www.bscscan.com',
  'tronscan.org',
  'www.tronscan.org',
  'explorer-testnet.me',
  'www.explorer-testnet.me',
  'explorer.mec.me',
  'explorer.me-network.me',
]);

const SAFE_LOCAL_EXPLORER_RESOLVER_RE =
  /^\/api\/me\/explorer\?tx=(?:0x)?[0-9a-fA-F]{64}&network=(?:testnet|mainnet)$/;

/**
 * Allows only verified block explorer HTTPS URLs (or our strict same-origin
 * ME Explorer hash resolver) so client-submitted order records can never
 * inject phishing links into Admin or Merchant tables.
 */
export function sanitizeTrustedExplorerUrl(
  raw: string | null | undefined
): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (SAFE_LOCAL_EXPLORER_RESOLVER_RE.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== 'https:' ||
      !TRUSTED_EXPLORER_HOSTS.has(parsed.hostname.toLowerCase())
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Lightweight per-IP sliding-window rate limiter to protect Switch API quotas,
 * block account-name enumeration on `/lookup`, and cap live order initiation.
 */
export function checkSwitchRateLimit(
  req: NextRequest,
  scope:
    | 'quote'
    | 'lookup'
    | 'initiate'
    | 'status'
    | 'config'
    | 'admin'
    | 'admin_fail'
    | 'ai',
  maxRequests: number,
  windowMs = 60_000
): NextResponse | null {
  const now = Date.now();
  const key = `${scope}:${extractClientIp(req)}`;

  // Prune stale buckets if map grows large
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets) {
      if (
        b.timestamps.length === 0 ||
        now - b.timestamps[b.timestamps.length - 1] > windowMs
      ) {
        buckets.delete(k);
      }
    }
  }

  const bucket = buckets.get(key) || { timestamps: [] };
  const cutoff = now - windowMs;
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= maxRequests) {
    buckets.set(key, bucket);
    return NextResponse.json(
      {
        ok: false,
        error: 'Too many requests. Please wait a few seconds and try again.',
      },
      {
        status: 429,
        headers: { 'Retry-After': '15' },
      }
    );
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);
  return null;
}

/**
 * Builds the Switch webhook callback URL strictly from trusted server-side
 * configuration (NEVER from client-controlled Host / X-Forwarded-Host headers).
 */
export function getCanonicalSwitchCallbackUrl(): string | undefined {
  const explicit = (process.env.SWITCH_CALLBACK_URL || '').trim();
  if (explicit) {
    try {
      const u = new URL(explicit);
      if (u.protocol === 'https:' && !/^(localhost|127\.0\.0\.1)$/i.test(u.hostname)) {
        return u.toString();
      }
    } catch {
      return undefined;
    }
  }

  const rawBase =
    (process.env.PUBLIC_APP_URL || '').trim() ||
    (process.env.NEXT_PUBLIC_APP_URL || '').trim() ||
    (process.env.RAILWAY_PUBLIC_DOMAIN
      ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN.trim()}`
      : '');

  if (!rawBase) return undefined;
  try {
    const u = new URL(rawBase);
    if (u.protocol !== 'https:' || /^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/i.test(u.hostname)) {
      return undefined;
    }
    return `${u.origin}/api/switch/webhook`;
  } catch {
    return undefined;
  }
}
