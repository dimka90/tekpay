'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import { ArrowDown, ArrowRight, Check, Copy, Minus, Plus, Store } from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat, type DisplayCurrency } from '@/lib/fx';
import { VERIFIED_MERCHANTS } from '@/lib/me-network';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];

type Category = 'All products' | 'Tech' | 'Bags' | 'Coffee';
type CodeTabId = 'html' | 'verify' | 'confirm';

interface ShopProduct {
  id: string;
  name: string;
  category: Exclude<Category, 'All products'>;
  usdPrice: number;
  image: string;
  alt: string;
}

interface CodeToken {
  text: string;
  kind?:
    | 'comment'
    | 'keyword'
    | 'tag'
    | 'attr'
    | 'string'
    | 'fn'
    | 'num'
    | 'plain';
}

interface CodeTabSpec {
  id: CodeTabId;
  badge: string;
  fileName: string;
  language: string;
  lines: CodeToken[][];
}

const TOKEN_COLORS: Record<NonNullable<CodeToken['kind']>, string> = {
  comment: 'text-[#6a9955] italic',
  keyword: 'text-[#569cd6]',
  tag: 'text-[#569cd6]',
  attr: 'text-[#9cdcfe]',
  string: 'text-[#ce9178]',
  fn: 'text-[#dcdcaa]',
  num: 'text-[#b5cea8]',
  plain: 'text-[#d4d4d4]',
};

const CODE_TABS: CodeTabSpec[] = [
  {
    id: 'html',
    badge: '<>',
    fileName: 'checkout.html',
    language: 'HTML',
    lines: [
      [{ text: '<!-- 1. Load TekPay embeddable escrow SDK -->', kind: 'comment' }],
      [
        { text: '<script', kind: 'tag' },
        { text: ' ', kind: 'plain' },
        { text: 'src', kind: 'attr' },
        { text: '=', kind: 'plain' },
        { text: '"https://tekpay.up.railway.app/checkout.js"', kind: 'string' },
        { text: ' ', kind: 'plain' },
        { text: 'async', kind: 'attr' },
        { text: '></script>', kind: 'tag' },
      ],
      [{ text: '', kind: 'plain' }],
      [{ text: '<!-- 2. Attach to your existing checkout button -->', kind: 'comment' }],
      [{ text: '<button', kind: 'tag' }],
      [{ text: '  data-tekpay-checkout', kind: 'attr' }],
      [
        { text: '  data-merchant', kind: 'attr' },
        { text: '=', kind: 'plain' },
        { text: '"0x464Ea006F1D76a737Da56B576143aaEC97440089"', kind: 'string' },
      ],
      [
        { text: '  data-merchant-meid', kind: 'attr' },
        { text: '=', kind: 'plain' },
        { text: '"2612149475788"', kind: 'string' },
      ],
      [
        { text: '  data-amount', kind: 'attr' },
        { text: '=', kind: 'plain' },
        { text: '"109.00"', kind: 'string' },
      ],
      [
        { text: '  data-token', kind: 'attr' },
        { text: '=', kind: 'plain' },
        { text: '"tUSDT"', kind: 'string' },
      ],
      [
        { text: '  data-promo', kind: 'attr' },
        { text: '=', kind: 'plain' },
        { text: '"HARBOR-WELCOME-15"', kind: 'string' },
      ],
      [{ text: '>', kind: 'tag' }],
      [{ text: '  Checkout with TekPay', kind: 'plain' }],
      [{ text: '</button>', kind: 'tag' }],
    ],
  },
  {
    id: 'verify',
    badge: 'TS',
    fileName: 'verify-meid.ts',
    language: 'TypeScript',
    lines: [
      [{ text: '// Confirm merchant ME ID on Meta Earth Hub before checkout', kind: 'comment' }],
      [
        { text: 'const ', kind: 'keyword' },
        { text: 'response', kind: 'attr' },
        { text: ' = ', kind: 'plain' },
        { text: 'await ', kind: 'keyword' },
        { text: 'fetch', kind: 'fn' },
        { text: '(', kind: 'plain' },
      ],
      [
        { text: "  'https://tekpay.up.railway.app/api/me/did?query=2612149475788'", kind: 'string' },
      ],
      [{ text: ');', kind: 'plain' }],
      [
        { text: 'const ', kind: 'keyword' },
        { text: '{ ', kind: 'plain' },
        { text: 'verified', kind: 'attr' },
        { text: ', ', kind: 'plain' },
        { text: 'profile', kind: 'attr' },
        { text: ' } = ', kind: 'plain' },
        { text: 'await ', kind: 'keyword' },
        { text: 'response', kind: 'attr' },
        { text: '.', kind: 'plain' },
        { text: 'json', kind: 'fn' },
        { text: '();', kind: 'plain' },
      ],
      [{ text: '', kind: 'plain' }],
      [
        { text: 'if ', kind: 'keyword' },
        { text: '(!', kind: 'plain' },
        { text: 'verified', kind: 'attr' },
        { text: ') ', kind: 'plain' },
        { text: 'throw new ', kind: 'keyword' },
        { text: 'Error', kind: 'fn' },
        { text: '(', kind: 'plain' },
        { text: "'Merchant ME ID unverified'", kind: 'string' },
        { text: ');', kind: 'plain' },
      ],
      [{ text: '', kind: 'plain' }],
      [{ text: '// profile.kycLevel === "KYC_LEVEL_TWO"', kind: 'comment' }],
      [
        { text: 'return ', kind: 'keyword' },
        { text: '{ ', kind: 'plain' },
        { text: 'merchant', kind: 'attr' },
        { text: ': ', kind: 'plain' },
        { text: 'profile', kind: 'attr' },
        { text: '.', kind: 'plain' },
        { text: 'displayName', kind: 'attr' },
        { text: ', ', kind: 'plain' },
        { text: 'wallet', kind: 'attr' },
        { text: ': ', kind: 'plain' },
        { text: 'profile', kind: 'attr' },
        { text: '.', kind: 'plain' },
        { text: 'wallet', kind: 'attr' },
        { text: ' };', kind: 'plain' },
      ],
    ],
  },
  {
    id: 'confirm',
    badge: 'TS',
    fileName: 'confirm-escrow.ts',
    language: 'TypeScript',
    lines: [
      [{ text: '// Verify locked escrow on ME Network Testnet (chainId 400)', kind: 'comment' }],
      [
        { text: 'const ', kind: 'keyword' },
        { text: 'receipt', kind: 'attr' },
        { text: ' = ', kind: 'plain' },
        { text: 'await ', kind: 'keyword' },
        { text: 'publicClient', kind: 'attr' },
        { text: '.', kind: 'plain' },
        { text: 'getTransactionReceipt', kind: 'fn' },
        { text: '({', kind: 'plain' },
      ],
      [
        { text: '  hash', kind: 'attr' },
        { text: ': ', kind: 'plain' },
        { text: 'orderTxHash', kind: 'attr' },
        { text: ',', kind: 'plain' },
      ],
      [{ text: '});', kind: 'plain' }],
      [{ text: '', kind: 'plain' }],
      [
        { text: 'if ', kind: 'keyword' },
        { text: '(', kind: 'plain' },
        { text: 'receipt', kind: 'attr' },
        { text: '.', kind: 'plain' },
        { text: 'status', kind: 'attr' },
        { text: ' === ', kind: 'plain' },
        { text: "'success'", kind: 'string' },
        { text: ') {', kind: 'plain' },
      ],
      [
        { text: '  await ', kind: 'keyword' },
        { text: 'fulfillOrder', kind: 'fn' },
        { text: '(', kind: 'plain' },
        { text: 'order', kind: 'attr' },
        { text: '.', kind: 'plain' },
        { text: 'id', kind: 'attr' },
        { text: ', ', kind: 'plain' },
        { text: '400', kind: 'num' },
        { text: ');', kind: 'plain' },
      ],
      [{ text: '}', kind: 'plain' }],
      [{ text: '// Funds release atomically once customer confirms delivery', kind: 'comment' }],
    ],
  },
];

const INTEGRATION_STEPS = [
  {
    num: '01',
    title: 'Drop in checkout.js',
    body: 'Add one async script tag and attach data-tekpay-checkout to your button.',
  },
  {
    num: '02',
    title: 'Open ME ID checkout',
    body: 'Customers see your verified ME ID and lock tUSDT or MEC in escrow.',
  },
  {
    num: '03',
    title: 'Confirm and settle',
    body: 'Funds settle on ME Network or cash out directly to 300+ Nigerian banks.',
  },
];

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

function flattenTabCode(tab: CodeTabSpec): string {
  return tab.lines.map((line) => line.map((t) => t.text).join('')).join('\n');
}

export default function DemoShopPage() {
  const {
    address,
    authMode,
    currency,
    setCurrency,
    fx,
    privyConfigured,
    connectWithPrivy,
    connectInjectedWallet,
  } = useTekPayWallet();
  const merchant = VERIFIED_MERCHANTS[0];

  const [activeCategory, setActiveCategory] = useState<Category>('All products');
  const [quantities, setQuantities] = useState<Record<string, number>>({
    headphones: 1,
    backpack: 1,
    coffee: 1,
  });
  const [codeTabId, setCodeTabId] = useState<CodeTabId>('html');
  const [copiedCode, setCopiedCode] = useState(false);
  const checkoutBtnRef = useRef<HTMLButtonElement | null>(null);

  const activeCodeTab =
    CODE_TABS.find((t) => t.id === codeTabId) || CODE_TABS[0];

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
      await navigator.clipboard.writeText(flattenTabCode(activeCodeTab));
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  const content = (
    <>
      {/* Full-Viewport Editorial Storefront Hero + Interactive Shop */}
      <section className="min-h-[calc(100svh-120px)] flex flex-col justify-center">
        <div>
          <h1 className="text-[40px] sm:text-[52px] font-bold tracking-[-0.036em] leading-[1.06]">
            <span className="block text-[#0d1117]">A familiar shop.</span>
            <span className="block text-[#64748b]">A new way to pay.</span>
          </h1>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-[#525d6d]">
            <p>
              Build a basket and try the ME ID checkout your customers would use.
            </p>
            <div className="flex items-center gap-3">
              {address && authMode !== 'guest' ? (
                <Link
                  href="/shop"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#d5dee9] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0d1117] hover:bg-[#f8f9fb] transition-colors"
                >
                  <Store className="h-3.5 w-3.5 text-[#0f4c81]" />
                  <span>Manage my shop</span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (privyConfigured) {
                      connectWithPrivy();
                    } else {
                      void connectInjectedWallet();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0d1117] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                >
                  <Store className="h-3.5 w-3.5 text-[#38bdf8]" />
                  <span>Create your own shop</span>
                </button>
              )}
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
                className="inline-flex items-center gap-1.5 border-b border-[#d5dce6] pb-1 font-semibold text-[#0d1117] hover:border-[#0d1117] transition-colors"
              >
                <span>Add checkout to your store</span>
                <ArrowDown className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>

        {/* Unified Editorial Storefront Card */}
        <div className="mt-8 rounded-3xl border border-[#e6e9ef] bg-white shadow-[0_2px_16px_rgba(15,23,42,0.035)] overflow-hidden">
          {/* Storefront Masthead */}
          <div className="border-b border-[#f0f2f5] px-6 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0d1117] text-white font-bold text-sm tracking-tight">
                k.
              </span>
              <div>
                <p className="text-[15px] font-semibold text-[#0d1117] leading-tight">
                  Kola Commerce
                </p>
                <p className="text-xs text-[#525d6d]">
                  Considered essentials · ME ID #{merchant.meId}
                </p>
              </div>
            </div>

            <span className="rounded-full border border-[#e6e9ef] bg-[#fafbfc] px-3 py-1 text-xs font-medium text-[#525d6d]">
              Powered by TekPay
            </span>
          </div>

          {/* 2-Column Storefront Body */}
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

            {/* Right: Live Basket */}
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
        </div>
      </section>

      {/* Section 2: Developer Integration with VS Code Dark+ Syntax Highlighting */}
      <section
        id="add-checkout"
        className="mt-20 pt-16 pb-10 border-t border-[#eceef2] grid grid-cols-1 lg:grid-cols-12 gap-12 items-start"
      >
        <div className="lg:col-span-5">
          <h2 className="text-3xl sm:text-[36px] font-bold tracking-[-0.034em] text-[#0d1117] leading-[1.08]">
            Add TekPay.
            <br />
            Keep your storefront.
          </h2>
          <p className="mt-4 text-sm text-[#525d6d] leading-relaxed">
            Connect your store in three steps. Keep your products and orders where they are, and let customers pay with ME ID–verified escrow.
          </p>

          <div className="mt-8 divide-y divide-[#eceef2]">
            {INTEGRATION_STEPS.map((step) => (
              <div key={step.num} className="py-4 first:pt-0 flex items-start gap-3.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#e2e7f0] bg-white font-mono text-[11px] font-semibold text-[#525d6d]">
                  {step.num}
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#0d1117]">
                    {step.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[#525d6d] leading-relaxed">
                    {step.body}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="rounded-2xl bg-[#1e1e1e] border border-[#2d2d30] shadow-[0_18px_48px_rgba(13,17,23,0.18)] overflow-hidden">
            {/* Title Bar */}
            <div className="flex items-center justify-between bg-[#252526] px-4 py-2.5 border-b border-[#2d2d30]">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f56]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#ffbd2e]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#27c93f]" />
              </div>
              <span className="font-mono text-[11px] text-[#9ca3af]">
                your-shop — {activeCodeTab.fileName}
              </span>
              <span className="w-10" aria-hidden="true" />
            </div>

            {/* File Tabs + Copy */}
            <div className="flex items-center justify-between gap-2 bg-[#1e1e1e] border-b border-[#2d2d30] px-2">
              <div className="flex items-center overflow-x-auto">
                {CODE_TABS.map((t) => {
                  const active = t.id === activeCodeTab.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setCodeTabId(t.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2.5 font-mono text-xs border-b-2 transition-colors cursor-pointer shrink-0 ${
                        active
                          ? 'border-[#38bdf8] text-[#ffffff] bg-[#1e1e1e]'
                          : 'border-transparent text-[#858585] hover:text-[#cccccc]'
                      }`}
                    >
                      <span
                        className={
                          t.badge === 'TS'
                            ? 'text-[#3178c6] font-bold text-[10px]'
                            : 'text-[#e37933] font-bold text-[10px]'
                        }
                      >
                        {t.badge}
                      </span>
                      <span>{t.fileName}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => void copySnippet()}
                className="mr-2 inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-[#9ca3af] hover:text-white cursor-pointer shrink-0"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#4ec9b0]" />
                    <span className="text-[#4ec9b0]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            {/* Syntax-Highlighted Code Body with Line Numbers */}
            <div className="overflow-x-auto py-4 px-2 font-mono text-[12.5px] leading-[1.7]">
              <table className="w-full border-collapse">
                <tbody>
                  {activeCodeTab.lines.map((line, idx) => (
                    <tr key={`${activeCodeTab.id}-${idx}`}>
                      <td className="select-none pr-4 pl-3 text-right text-[11px] text-[#5c6370] tabular-nums w-9 align-top">
                        {idx + 1}
                      </td>
                      <td className="pr-4 whitespace-pre">
                        {line.length === 0 || (line.length === 1 && line[0].text === '') ? (
                          '\u00A0'
                        ) : (
                          line.map((tok, tIdx) => (
                            <span
                              key={tIdx}
                              className={TOKEN_COLORS[tok.kind || 'plain']}
                            >
                              {tok.text}
                            </span>
                          ))
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* VS Code Style Bottom Status Strip */}
            <div className="flex items-center justify-between bg-[#0f4c81] px-4 py-1.5 font-mono text-[11px] text-white/95">
              <span>{activeCodeTab.language}</span>
              <span className="tabular-nums">
                UTF-8 · {activeCodeTab.lines.length} lines
              </span>
            </div>
          </div>
        </div>
      </section>
    </>
  );

  return (
    <>
      <Script src="/checkout.js" strategy="afterInteractive" />
      <div className="min-h-screen bg-[#f8f9fb] flex flex-col">
        <SiteNav />
        <main
          id="main-content"
          className="mx-auto w-full max-w-[1140px] px-4 sm:px-6 py-8 sm:py-10 flex-1"
        >
          {content}
        </main>
      </div>
    </>
  );
}
