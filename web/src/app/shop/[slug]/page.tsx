'use client';

import { use, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Minus,
  Plus,
  ShoppingBag,
  Store,
} from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat, type DisplayCurrency } from '@/lib/fx';
import type { MerchantShop } from '@/lib/shops';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];

export default function PublicMerchantShopPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  const { currency, setCurrency, fx } = useTekPayWallet();

  const [shop, setShop] = useState<MerchantShop | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [merchantVerified, setMerchantVerified] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/shops?slug=${encodeURIComponent(slug)}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) {
          if (alive) setNotFound(true);
          return null;
        }
        return res.json();
      })
      .then((data) => {
        if (!alive || !data?.shop) return;
        const s = data.shop as MerchantShop;
        setShop(s);
        if (s.products[0]) {
          setQuantities({ [s.products[0].id]: 1 });
        }
        fetch(`/api/me/did?query=${encodeURIComponent(s.ownerWallet)}`)
          .then((r) => r.json())
          .then((did) => {
            if (alive && did?.verified) setMerchantVerified(true);
          })
          .catch(() => {});
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  const basketItems = useMemo(() => {
    if (!shop) return [];
    return shop.products
      .map((p) => ({ product: p, qty: quantities[p.id] || 0 }))
      .filter((row) => row.qty > 0);
  }, [shop, quantities]);

  const totalItems = basketItems.reduce((sum, r) => sum + r.qty, 0);
  const totalUsd = basketItems.reduce(
    (sum, r) => sum + r.product.usdPrice * r.qty,
    0
  );

  function updateQty(id: string, delta: number) {
    setQuantities((prev) => ({
      ...prev,
      [id]: Math.max(0, Math.min(20, (prev[id] || 0) + delta)),
    }));
  }

  function checkoutBasket() {
    if (!shop || totalUsd <= 0) return;
    const summary =
      basketItems.length === 1
        ? `${basketItems[0].qty} × ${basketItems[0].product.name}`
        : `${shop.name} (${totalItems} items)`;
    const orderId = `SHOP-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const q = new URLSearchParams({
      merchant: shop.ownerWallet,
      shopName: shop.name,
      amount: totalUsd.toFixed(2),
      token: shop.defaultToken,
      promo: 'none',
      item: summary,
    });
    window.location.href = `/pay/${orderId}?${q.toString()}`;
  }

  return (
    <div className="min-h-screen bg-[#f8f9fb] flex flex-col">
      <SiteNav />

      <main
        id="main-content"
        className="mx-auto w-full max-w-[1040px] px-4 sm:px-6 py-8 sm:py-12 flex-1"
      >
        {loading ? (
          <div className="py-24 flex items-center justify-center gap-2 text-sm text-[#64748b]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading storefront…</span>
          </div>
        ) : notFound || !shop ? (
          <div className="max-w-[460px] mx-auto rounded-2xl border border-[#e8ecf2] bg-white p-8 text-center space-y-4">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#f3f5f8] text-[#525d6d] mx-auto">
              <Store className="h-5 w-5" />
            </span>
            <h1 className="text-lg font-bold text-[#0f172a]">
              Storefront not found
            </h1>
            <p className="text-xs text-[#525d6d]">
              No active TekPay shop exists at <code className="font-mono">/shop/{slug}</code>.
            </p>
            <div className="flex items-center justify-center gap-3 pt-1">
              <Link
                href="/shop"
                className="rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors"
              >
                Create your shop
              </Link>
              <Link
                href="/demo-shop"
                className="rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors"
              >
                View Demo Store
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Link
                href="/app"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>TekPay</span>
              </Link>

              <div
                className="inline-flex items-center rounded-lg bg-[#eef1f5] p-0.5"
                role="group"
                aria-label="Display currency"
              >
                {CURRENCIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={currency === c}
                    onClick={() => setCurrency(c)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      currency === c
                        ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                        : 'text-[#64748b] hover:text-[#0f172a]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            {/* Storefront Header */}
            <header className="space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#0d1117]">
                  {shop.name}
                </h1>
                {merchantVerified && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>ME ID Verified</span>
                  </span>
                )}
              </div>
              <p className="text-sm text-[#525d6d] max-w-[60ch]">
                {shop.tagline}
              </p>
              <p className="text-xs text-[#64748b]">
                <span className="font-mono">
                  {shop.ownerHandle ? `@${shop.ownerHandle} · ` : ''}
                  {shop.ownerWallet.slice(0, 8)}…{shop.ownerWallet.slice(-6)}
                </span>
                {' · '}Accepts Bank &amp; MoMo (10 countries), BNB, TRON &amp; ME Wallet
              </p>
            </header>

            {/* Products Grid */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {shop.products.map((prod) => {
                const qty = quantities[prod.id] || 0;
                return (
                  <article
                    key={prod.id}
                    className="rounded-2xl border border-[#e8ecf2] bg-white overflow-hidden flex flex-col justify-between shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
                  >
                    <div>
                      {prod.imageUrl && !brokenImages[prod.id] ? (
                        <div className="aspect-[4/3] w-full bg-[#f3f5f8] overflow-hidden">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={prod.imageUrl}
                            alt={prod.name}
                            onError={() =>
                              setBrokenImages((prev) => ({ ...prev, [prod.id]: true }))
                            }
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="aspect-[4/3] w-full bg-[#f3f5f8] flex items-center justify-center text-[#94a3b8]">
                          <ShoppingBag className="h-7 w-7" />
                        </div>
                      )}

                      <div className="p-5 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <h2 className="text-sm font-bold text-[#0f172a]">
                            {prod.name}
                          </h2>
                          <span className="shrink-0 text-sm font-sans font-bold text-[#0f172a] tabular-nums">
                            {formatFiat(prod.usdPrice, currency, fx.rates)}
                          </span>
                        </div>
                        {prod.description && (
                          <p className="text-xs text-[#525d6d] leading-relaxed">
                            {prod.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="px-5 py-3.5 border-t border-[#f1f3f6] flex items-center justify-between">
                      <span className="text-[11px] font-medium text-[#64748b]">
                        {prod.category}
                      </span>

                      {qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => updateQty(prod.id, 1)}
                          className="rounded-xl bg-[#0d1117] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                        >
                          Add to basket
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-2 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-2 py-1">
                          <button
                            type="button"
                            onClick={() => updateQty(prod.id, -1)}
                            aria-label={`Decrease quantity of ${prod.name}`}
                            className="h-6 w-6 inline-flex items-center justify-center rounded-lg hover:bg-white text-[#0f172a] cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-5 text-center text-xs font-mono font-semibold text-[#0f172a] tabular-nums">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQty(prod.id, 1)}
                            aria-label={`Increase quantity of ${prod.name}`}
                            className="h-6 w-6 inline-flex items-center justify-center rounded-lg hover:bg-white text-[#0f172a] cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>

            {/* Sticky Bottom Checkout Bar */}
            <div className="sticky bottom-4 rounded-2xl border border-[#e2e8f0] bg-white/95 backdrop-blur-md px-5 py-4 shadow-[0_10px_30px_rgba(15,23,42,0.08)] flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[#64748b]">
                  {totalItems === 0
                    ? 'Add items above to check out'
                    : `${totalItems} item${totalItems > 1 ? 's' : ''} in basket`}
                </p>
                <p className="text-lg font-sans font-bold text-[#0f172a] tabular-nums">
                  {formatFiat(totalUsd, currency, fx.rates)}{' '}
                  <span className="text-xs font-normal text-[#64748b]">
                    ({totalUsd.toFixed(2)} {shop.defaultToken === 'tUSDT' ? 'USDT' : shop.defaultToken})
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={totalUsd <= 0}
                onClick={checkoutBasket}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <span>Pay with TekPay</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
