'use client';

import { useState } from 'react';
import Script from 'next/script';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Coffee,
  Copy,
  Server,
  ShieldCheck,
  Shirt,
  Tag,
} from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat } from '@/lib/fx';
import { VERIFIED_MERCHANTS } from '@/lib/me-network';

const PRODUCTS = [
  {
    id: 'kola-coffee',
    name: 'Jos Highland Coffee Bundle',
    category: 'Physical Goods',
    description:
      'Single-origin Plateau beans, 2 × 500g bags with on-chain escrow delivery protection.',
    usdPrice: 25,
    token: 'tUSDT' as const,
    promo: 'HARBOR-WELCOME-15',
    badge: '15% 1-per-ME-ID promo',
    icon: Coffee,
  },
  {
    id: 'harbor-hoodie',
    name: 'Meta Earth Builder Hoodie',
    category: 'Apparel',
    description:
      'Heavyweight 420gsm cotton pullover. Ships worldwide from Lagos and Berlin.',
    usdPrice: 48,
    token: 'tUSDT' as const,
    promo: 'HARBOR-WELCOME-15',
    badge: 'Escrow protected',
    icon: Shirt,
  },
  {
    id: 'cloud-node',
    name: 'ME Validator RPC Credits',
    category: 'Developer Infra · 30 Days',
    description:
      'Dedicated low-latency ME EVM RPC and Cosmos REST node quota for builders.',
    usdPrice: 12,
    token: 'MEC' as const,
    promo: '',
    badge: 'Native MEC checkout',
    icon: Server,
  },
];

const EMBED_SNIPPET = `<script src="https://tekpay.up.railway.app/checkout.js" async></script>
<button data-tekpay-checkout data-merchant="0x464Ea006F1D76a737Da56B576143aaEC97440089" data-amount="25.00" data-token="tUSDT">Pay with TekPay</button>`;

export default function DemoShopPage() {
  const { currency, fx } = useTekPayWallet();
  const merchant = VERIFIED_MERCHANTS[0];
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  function rebindWidget() {
    const w = window as unknown as {
      TekPayCheckout?: { bind: () => void };
    };
    w.TekPayCheckout?.bind();
  }

  async function copyEmbedSnippet() {
    try {
      await navigator.clipboard.writeText(EMBED_SNIPPET);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="min-h-screen bg-[#f8f9fb] flex flex-col">
      <Script src="/checkout.js" strategy="afterInteractive" onLoad={rebindWidget} />
      <SiteNav />

      <main
        id="main-content"
        className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-8 sm:py-12 flex-1 space-y-7"
      >
        {/* Storefront Header */}
        <section className="rounded-2xl border border-[#e8ecf2] bg-white p-6 sm:p-7 shadow-[0_1px_3px_rgba(15,23,42,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f4c81]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>Verified ME ID Merchant · #{merchant.meId}</span>
            </div>
            <h1 className="mt-1.5 text-2xl sm:text-[26px] font-bold tracking-tight text-[#0f172a]">
              {merchant.name}
            </h1>
            <p className="mt-1 text-sm text-[#525d6d] max-w-2xl">
              Live demo storefront powered by TekPay&apos;s 2-line{' '}
              <code className="font-mono text-xs bg-[#f3f5f8] px-1.5 py-0.5 rounded text-[#0f172a]">
                /checkout.js
              </code>{' '}
              widget. Select any product to launch the real ME ID escrow modal.
            </p>
          </div>
          <Link
            href="/app?tab=pay"
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-4 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors"
          >
            <span>Open Workspace</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#525d6d]" />
          </Link>
        </section>

        {/* Product Grid */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {PRODUCTS.map((item) => {
            const Icon = item.icon;
            return (
              <article
                key={item.id}
                className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {/* Clean Editorial Product Header Surface */}
                  <div className="relative h-36 bg-[#f3f5f8] border-b border-[#eceef2] px-5 py-4 flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#525d6d]">
                        {item.category}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#0f172a] bg-white border border-[#e5e9f0] rounded-lg px-2 py-0.5 tabular-nums">
                        {item.usdPrice} {item.token}
                      </span>
                    </div>

                    <div className="flex items-end justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white border border-[#e5e9f0] text-[#0d1117] shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0f4c81]">
                        <Tag className="h-3 w-3 shrink-0" />
                        <span>{item.badge}</span>
                      </span>
                    </div>
                  </div>

                  <div className="p-5">
                    <h2 className="text-base font-semibold text-[#0f172a]">
                      {item.name}
                    </h2>
                    <p className="mt-1.5 text-[13px] text-[#525d6d] leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </div>

                <div className="px-5 pb-5 pt-4 border-t border-[#f1f3f6]">
                  <div className="flex items-baseline justify-between mb-3.5">
                    <span className="text-xl font-bold text-[#0f172a] tabular-nums">
                      {formatFiat(item.usdPrice, currency, fx.rates)}
                    </span>
                    <span className="text-xs text-[#525d6d]">
                      Escrow protected
                    </span>
                  </div>
                  <button
                    type="button"
                    data-tekpay-checkout=""
                    data-merchant={merchant.wallet}
                    data-merchant-meid={merchant.meId}
                    data-amount={item.usdPrice.toFixed(2)}
                    data-currency={currency}
                    data-token={item.token}
                    data-promo={item.promo}
                    data-item={item.name}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Pay with TekPay</span>
                  </button>
                </div>
              </article>
            );
          })}
        </section>

        {/* Compact 2-Line Storefront Install Strip */}
        <section className="rounded-2xl border border-[#e8ecf2] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0f172a]">
                Drop TekPay onto any storefront in 2 lines
              </h2>
              <p className="text-xs text-[#525d6d] mt-0.5">
                Works on plain HTML, Shopify, React, or Next.js with zero build step.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copyEmbedSnippet()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
            >
              {copiedSnippet ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#525d6d]" />
                  <span>Copy snippet</span>
                </>
              )}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl bg-[#0d1117] p-4 text-xs font-mono text-slate-200 leading-relaxed">
            {EMBED_SNIPPET}
          </pre>
        </section>
      </main>
    </div>
  );
}
