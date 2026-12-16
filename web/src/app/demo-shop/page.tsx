'use client';

import { useMemo, useRef, useState } from 'react';
import Script from 'next/script';
import { ArrowDown, ArrowRight, Check, Copy, Minus, Plus } from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { WorkspaceShell } from '@/components/workspace-shell';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat, type DisplayCurrency } from '@/lib/fx';
import { VERIFIED_MERCHANTS } from '@/lib/me-network';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];

type Category = 'All products' | 'Tech' | 'Bags' | 'Coffee';

interface ShopProduct {
  id: string;
  name: string;
  category: Exclude<Category, 'All products'>;
  usdPrice: number;
  image: string;
  alt: string;
}

const PRODUCTS: ShopProduct[] = [
  {
    id: 'headphones',
    name: 'Studio headphones',
    category: 'Tech',
    usdPrice: 48,
    image: '/shop/studio-headphones.jpg',
    alt: 'Matte-black over-ear wireless studio headphones on a warm sandstone studio surface',
  },
  {
    id: 'backpack',
    name: 'Everyday backpack',
    category: 'Bags',
    usdPrice: 36,
    image: '/shop/everyday-backpack.jpg',
    alt: 'Charcoal woven canvas commuter backpack with dark leather trim on a warm cream backdrop',
  },
  {
    id: 'coffee',
    name: 'Jos highland coffee',
    category: 'Coffee',
    usdPrice: 25,
    image: '/shop/coffee-bundle.jpg',
    alt: 'Matte-black specialty coffee bag with textured cream label and roasted beans',
  },
];

const CATEGORIES: Category[] = ['All products', 'Tech', 'Bags', 'Coffee'];

const SNIPPETS = {
  html: `<!-- 1. Include TekPay checkout script -->
<script
  src="https://tekpay.up.railway.app/checkout.js"
  async
></script>

<!-- 2. Attach to your existing checkout button -->
<button
  data-tekpay-checkout
  data-merchant="0x464Ea006F1D76a737Da56B576143aaEC97440089"
  data-merchant-meid="2612149475788"
  data-amount="109.00"
  data-token="tUSDT"
  data-promo="HARBOR-WELCOME-15"
>
  Checkout with TekPay
</button>`,
  verify: `// Verify merchant ME ID before rendering checkout
const res = await fetch(
  'https://tekpay.up.railway.app/api/me/did?query=2612149475788'
);
const { verified, profile } = await res.json();

if (verified) {
  console.log(profile.displayName, profile.kycLevel);
  // -> "Kola Commerce Storefront" "KYC_LEVEL_TWO"
}`,
};

export default function DemoShopPage() {
  const { address, currency, setCurrency, fx } = useTekPayWallet();
  const merchant = VERIFIED_MERCHANTS[0];

  const [activeCategory, setActiveCategory] = useState<Category>('All products');
  const [quantities, setQuantities] = useState<Record<string, number>>({
    headphones: 1,
    backpack: 1,
    coffee: 1,
  });
  const [codeTab, setCodeTab] = useState<'html' | 'verify'>('html');
  const [copiedCode, setCopiedCode] = useState(false);
  const checkoutBtnRef = useRef<HTMLButtonElement | null>(null);

  const visibleProducts = useMemo(() => {
    if (activeCategory === 'All products') return PRODUCTS;
    return PRODUCTS.filter((p) => p.category === activeCategory);
  }, [activeCategory]);

  const basketItems = useMemo(
    () =>
      PRODUCTS.map((p) => ({ ...p, qty: quantities[p.id] || 0 })).filter(
        (p) => p.qty > 0
      ),
    [quantities]
  );

  const totalItems = basketItems.reduce((sum, item) => sum + item.qty, 0);
  const totalUsd = basketItems.reduce(
    (sum, item) => sum + item.usdPrice * item.qty,
    0
  );

  const basketSummaryLabel =
    basketItems.length === 1
      ? `${basketItems[0].qty} × ${basketItems[0].name}`
      : `Kola Commerce Basket (${totalItems} items)`;

  function updateQty(id: string, delta: number) {
    setQuantities((prev) => ({
      ...prev,
      [id]: Math.max(0, Math.min(9, (prev[id] || 0) + delta)),
    }));
  }

  function openBasketCheckout() {
    if (totalUsd <= 0 || !checkoutBtnRef.current) return;
    const w = window as unknown as {
      TekPayCheckout?: { open: (el: HTMLElement) => void; bind: () => void };
    };
    if (w.TekPayCheckout?.open) {
      w.TekPayCheckout.open(checkoutBtnRef.current);
    } else {
      const orderId = `SHOP-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      window.location.href = `/pay/${orderId}?merchant=${encodeURIComponent(
        merchant.wallet
      )}&meid=${encodeURIComponent(merchant.meId)}&amount=${totalUsd.toFixed(
        2
      )}&token=tUSDT&promo=HARBOR-WELCOME-15&item=${encodeURIComponent(
        basketSummaryLabel
      )}`;
    }
  }

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(SNIPPETS[codeTab]);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  const content = (
    <>
      {/* Minimal Quiet Intro Row */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 text-sm text-[#525d6d]">
        <p>Build a basket and try the ME ID checkout your customers would use.</p>
        <div className="flex items-center gap-3">
          {address && (
            <div
              className="hidden sm:flex items-center rounded-lg bg-[#f3f5f8] p-0.5"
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
          )}
          <a
            href="#add-checkout"
            className="inline-flex items-center gap-1.5 font-semibold text-[#0d1117] hover:text-[#0f4c81] transition-colors"
          >
            <span>Add checkout to your store</span>
            <ArrowDown className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

        {/* Unified Editorial Storefront Card (Real Studio Photography + Live Basket) */}
        <section className="rounded-3xl border border-[#e6e9ef] bg-white shadow-[0_2px_12px_rgba(15,23,42,0.03)] overflow-hidden">
          {/* Storefront Masthead */}
          <div className="border-b border-[#f0f2f5] px-6 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0d1117] text-white font-bold text-sm tracking-tight">
                k.
              </span>
              <div>
                <h1 className="text-[15px] font-semibold text-[#0d1117] leading-tight">
                  Kola Commerce
                </h1>
                <p className="text-xs text-[#525d6d]">
                  Considered essentials · ME ID #{merchant.meId}
                </p>
              </div>
            </div>

            <span className="rounded-full border border-[#e6e9ef] bg-[#fafbfc] px-3 py-1 text-xs font-medium text-[#525d6d]">
              Powered by TekPay
            </span>
          </div>

          {/* 2-Column Storefront Body: Collection + Basket */}
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Left: Collection */}
            <div className="lg:col-span-8 p-6 sm:p-8">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight text-[#0d1117]">
                  The everyday collection.
                </h2>
                <span className="text-xs text-[#525d6d]">
                  Demo prices · 3 essentials
                </span>
              </div>

              {/* Clean Category Filters */}
              <div
                className="mt-4 flex flex-wrap items-center gap-2"
                role="tablist"
                aria-label="Product categories"
              >
                {CATEGORIES.map((cat) => {
                  const active = activeCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveCategory(cat)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0d1117] text-white'
                          : 'border border-[#e5e9f0] bg-white text-[#525d6d] hover:text-[#0d1117]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              {/* Product Photo Cards */}
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-5">
                {visibleProducts.map((item) => {
                  const qty = quantities[item.id] || 0;
                  return (
                    <article key={item.id} className="group flex flex-col">
                      <div className="aspect-[4/3] w-full overflow-hidden rounded-2xl bg-[#ebe5dc]">
                        <img
                          src={item.image}
                          alt={item.alt}
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                        />
                      </div>

                      <div className="mt-3">
                        <p className="text-[11px] font-medium text-[#64748b]">
                          {item.category}
                        </p>
                        <h3 className="mt-0.5 text-sm font-semibold text-[#0d1117]">
                          {item.name}
                        </h3>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[#0d1117] tabular-nums">
                          {formatFiat(item.usdPrice, currency, fx.rates)}
                        </span>

                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, -1)}
                            disabled={qty === 0}
                            aria-label={`Remove one ${item.name}`}
                            className="flex h-6 w-6 items-center justify-center rounded-full border border-[#e5e9f0] bg-white text-[#525d6d] hover:border-[#0d1117] hover:text-[#0d1117] disabled:opacity-35 transition-colors cursor-pointer"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-3 text-center text-xs font-semibold text-[#0d1117] tabular-nums">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, 1)}
                            aria-label={`Add one ${item.name}`}
                            className="flex h-6 w-6 items-center justify-center rounded-full border border-[#e5e9f0] bg-white text-[#525d6d] hover:border-[#0d1117] hover:text-[#0d1117] transition-colors cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>

            {/* Right: Clean Live Basket */}
            <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-[#f0f2f5] bg-[#fcfcfd] p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-base font-bold text-[#0d1117]">
                    Your basket
                  </h2>
                  <span className="text-xs text-[#525d6d] tabular-nums">
                    {totalItems} {totalItems === 1 ? 'item' : 'items'}
                  </span>
                </div>

                {basketItems.length === 0 ? (
                  <p className="mt-6 text-xs text-[#525d6d]">
                    Your basket is empty. Add an item to test ME ID checkout.
                  </p>
                ) : (
                  <div className="mt-5 divide-y divide-[#f0f2f5] text-xs">
                    {basketItems.map((item) => (
                      <div
                        key={item.id}
                        className="py-3 first:pt-0 flex items-center justify-between gap-3"
                      >
                        <span className="text-[#525d6d] truncate">
                          {item.qty} × {item.name}
                        </span>
                        <span className="font-semibold text-[#0d1117] tabular-nums shrink-0">
                          {formatFiat(item.usdPrice * item.qty, currency, fx.rates)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-8 pt-5 border-t border-[#eceef2]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm text-[#525d6d]">Total</span>
                  <div className="text-right">
                    <p className="text-2xl font-bold tracking-tight text-[#0d1117] tabular-nums">
                      {formatFiat(totalUsd, currency, fx.rates)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#525d6d] tabular-nums">
                      {totalUsd.toFixed(2)} tUSDT · -15% promo eligible
                    </p>
                  </div>
                </div>

                <button
                  ref={checkoutBtnRef}
                  type="button"
                  disabled={totalUsd === 0}
                  onClick={openBasketCheckout}
                  data-merchant={merchant.wallet}
                  data-merchant-meid={merchant.meId}
                  data-amount={totalUsd.toFixed(2)}
                  data-currency={currency}
                  data-token="tUSDT"
                  data-promo="HARBOR-WELCOME-15"
                  data-item={basketSummaryLabel}
                  className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#0d1117] px-5 py-3.5 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <span>Checkout with TekPay</span>
                  <ArrowRight className="h-4 w-4" />
                </button>

                <p className="mt-3 text-[11px] text-[#64748b] leading-relaxed">
                  Real ME ID escrow demo · No products are shipped. Review the quote before locking funds.
                </p>
              </div>
            </aside>
          </div>
        </section>

        {/* Clean 2-Column Developer Integration Section */}
        <section
          id="add-checkout"
          className="mt-16 pb-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center"
        >
          <div className="lg:col-span-5">
            <h2 className="text-3xl sm:text-[34px] font-bold tracking-[-0.032em] text-[#0d1117] leading-tight">
              Add TekPay.
              <br />
              Keep your storefront.
            </h2>
            <p className="mt-3.5 text-sm text-[#525d6d] leading-relaxed">
              Connect your store in two lines. Keep your own products, cart, and brand — TekPay handles ME ID verification, Sybil-proof promos, and on-chain escrow.
            </p>
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-2xl bg-[#0d1117] shadow-[0_12px_36px_rgba(13,17,23,0.14)] overflow-hidden">
              {/* macOS Window Chrome + File Tabs */}
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
                  </div>
                  <div className="flex items-center gap-1 text-xs font-mono">
                    <button
                      type="button"
                      onClick={() => setCodeTab('html')}
                      className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                        codeTab === 'html'
                          ? 'bg-white/10 text-sky-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      checkout.html
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeTab('verify')}
                      className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                        codeTab === 'verify'
                          ? 'bg-white/10 text-sky-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      verify-meid.ts
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void copySnippet()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer shrink-0"
                >
                  {copiedCode ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              <pre className="p-5 overflow-x-auto text-xs font-mono text-slate-200 leading-relaxed">
                {SNIPPETS[codeTab]}
              </pre>
            </div>
          </div>
        </section>
    </>
  );

  return (
    <>
      <Script src="/checkout.js" strategy="afterInteractive" />
      {address ? (
        <WorkspaceShell activeNav="demo-shop" maxWidthClass="max-w-[1060px]">
          {content}
        </WorkspaceShell>
      ) : (
        <div className="min-h-screen bg-[#f8f9fb] flex flex-col">
          <SiteNav />
          <main
            id="main-content"
            className="mx-auto w-full max-w-[1140px] px-4 sm:px-6 py-8 sm:py-12 flex-1"
          >
            {content}
          </main>
        </div>
      )}
    </>
  );
}
