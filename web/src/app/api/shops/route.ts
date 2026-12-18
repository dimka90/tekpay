import { NextRequest, NextResponse } from 'next/server';
import { findHandleByWallet } from '@/lib/handles';
import { readSessionFromRequest } from '@/lib/session';
import {
  getShopByOwner,
  getShopBySlug,
  upsertMerchantShop,
} from '@/lib/shops';

export const dynamic = 'force-dynamic';

/**
 * TekPay Merchant Shops API:
 * - GET /api/shops?slug=dimka-store  -> fetch public storefront by slug
 * - GET /api/shops?mine=1            -> fetch the signed-in user's own shop
 * - POST /api/shops                  -> create or update the signed-in user's shop
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const slug = (searchParams.get('slug') || '').trim();
  const mine = searchParams.get('mine') === '1';

  if (slug) {
    const shop = getShopBySlug(slug);
    if (!shop) {
      return NextResponse.json(
        { ok: false, error: 'Shop not found.' },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, shop });
  }

  if (mine) {
    const session = readSessionFromRequest(req);
    if (!session || session.provider === 'guest') {
      return NextResponse.json({ ok: true, shop: null });
    }
    const shop = getShopByOwner(session.address);
    return NextResponse.json({ ok: true, shop });
  }

  return NextResponse.json(
    { ok: false, error: 'Pass ?slug=<shop> or ?mine=1.' },
    { status: 400 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const session = readSessionFromRequest(req);
    if (
      !session ||
      session.provider === 'guest' ||
      !/^0x[a-fA-F0-9]{40}$/.test(session.address)
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Sign in with Email, Google, or a wallet to create and publish your shop.',
        },
        { status: 401 }
      );
    }

    const body = (await req.json()) as {
      slug?: string;
      name?: string;
      tagline?: string;
      category?: string;
      defaultToken?: 'tUSDT' | 'MEC';
      products?: Array<{
        id?: string;
        name: string;
        description?: string;
        usdPrice: number;
        category?: string;
        imageUrl?: string | null;
      }>;
    };

    const ownerHandle = findHandleByWallet(session.address)?.handle || null;

    const result = upsertMerchantShop({
      slug: body.slug || body.name || '',
      name: body.name || '',
      tagline: body.tagline,
      category: body.category,
      ownerWallet: session.address,
      ownerHandle,
      defaultToken: body.defaultToken,
      products: Array.isArray(body.products) ? body.products : [],
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json({ ok: true, shop: result.shop });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Unable to save your shop right now.' },
      { status: 400 }
    );
  }
}
