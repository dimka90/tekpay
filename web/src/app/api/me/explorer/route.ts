import { NextRequest, NextResponse } from 'next/server';
import {
  ME_EXPLORER_URL,
  ME_MAINNET_EXPLORER_URL,
} from '@/lib/me-network';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HASH_RE = /^(?:0x)?[0-9a-fA-F]{64}$/;
const COSMOS_HASH_RE = /^[0-9a-fA-F]{64}$/;

/**
 * Resolves an EVM `0x…` (or Cosmos) transaction hash to its canonical ME Explorer
 * `/en-US/transactions/<COSMOS_HASH>` URL so ME Testnet & Mainnet links never 404.
 */
export async function GET(req: NextRequest) {
  const tx = (req.nextUrl.searchParams.get('tx') || '').trim();
  const network =
    req.nextUrl.searchParams.get('network') === 'mainnet' ? 'mainnet' : 'testnet';

  const base = (
    network === 'mainnet' ? ME_MAINNET_EXPLORER_URL : ME_EXPLORER_URL
  ).replace(/\/$/, '');

  if (!HASH_RE.test(tx)) {
    return NextResponse.redirect(`${base}/en-US/transactions`, 302);
  }

  // Try ME Explorer's official search API to translate EVM 0x... hash -> Cosmos tx hash
  if (tx.startsWith('0x') || tx.startsWith('0X')) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(
        `${base}/api/search?query=${encodeURIComponent(tx)}`,
        {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
          cache: 'no-store',
        }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          results?: Array<{
            entity_type?: string;
            entity_value?: string;
          }>;
        };
        const match = data.results?.find(
          (r) =>
            r.entity_type === 'SEARCH_ENTITY_TYPE_TRANSACTION' &&
            typeof r.entity_value === 'string' &&
            COSMOS_HASH_RE.test(r.entity_value)
        );
        if (match?.entity_value) {
          return NextResponse.redirect(
            `${base}/en-US/transactions/${match.entity_value}`,
            302
          );
        }
      }
    } catch {
      // Fall back to stripped hash below
    } finally {
      clearTimeout(timer);
    }
  }

  return NextResponse.redirect(
    `${base}/en-US/transactions/${encodeURIComponent(tx.replace(/^0x/i, '').toUpperCase())}`,
    302
  );
}
