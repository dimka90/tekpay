import { NextRequest, NextResponse } from 'next/server';
import { findHandleByWallet } from '@/lib/handles';
import { readSessionFromRequest } from '@/lib/session';
import {
  deleteMerchantShop,
  getShopBySlug,
  listShopsByOwner,
  upsertMerchantShop,
} from '@/lib/shops';

export const dynamic = 'force-dynamic';

/**
 * TekPay Merchant Shops API:
 * - GET /api/shops?slug=dimka-store  -> fetch public storefront by slug
 * - GET /api/shops?mine=1            -> fetch all shops owned by the signed-in user
 * - POST /api/shops                  -> create a new shop or update an existing shop by shopId/slug
 * - DELETE /api/shops?slug=...       -> delete a shop owned by the signed-in user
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
      return NextResponse.json({ ok: true, shops: [], shop: null });
    }
    const shops = listShopsByOwner(session.address);
    return NextResponse.json({ ok: true, shops, shop: shops[0] || null });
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
      shopId?: string;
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
      shopId: body.shopId,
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

    const shops = listShopsByOwner(session.address);
    return NextResponse.json({ ok: true, shop: result.shop, shops });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Unable to save your shop right now.' },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = readSessionFromRequest(req);
  if (
    !session ||
    session.provider === 'guest' ||
    !/^0x[a-fA-F0-9]{40}$/.test(session.address)
  ) {
    return NextResponse.json(
      { ok: false, error: 'Sign in to manage your shops.' },
      { status: 401 }
    );
  }
  const { searchParams } = new URL(req.url);
  const slug = (searchParams.get('slug') || '').trim();
  if (!slug) {
    return NextResponse.json(
      { ok: false, error: 'Pass ?slug=<shop> to delete.' },
      { status: 400 }
    );
  }
  const res = deleteMerchantShop(session.address, slug);
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  const shops = listShopsByOwner(session.address);
  return NextResponse.json({ ok: true, shops });
}
