'use client';

import Script from 'next/script';
import Link from 'next/link';
import { CheckCircle2, Code2, ShieldCheck, Tag } from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat } from '@/lib/fx';
import { VERIFIED_MERCHANTS } from '@/lib/me-network';

const PRODUCTS = [
  {
    id: 'kola-coffee',
    name: 'Jos Highland Coffee Bundle',
    description: 'Single-origin Plateau beans, 2 × 500g bags with escrow delivery guarantee.',
    usdPrice: 25,
    token: 'tUSDT' as const,
    promo: 'HARBOR-WELCOME-15',
    badge: '15% 1-per-ME-ID Promo',
  },
  {
    id: 'harbor-hoodie',
    name: 'Meta Earth Builder Hoodie',
    description: 'Heavyweight 420gsm cotton pullover. Ships worldwide from Lagos & Berlin.',
    usdPrice: 48,
    token: 'tUSDT' as const,
    promo: 'HARBOR-WELCOME-15',
    badge: 'Escrow Protected',
  },
  {
    id: 'cloud-node',
    name: 'ME Validator RPC Credits (30 Days)',
    description: 'Dedicated low-latency RPC & Cosmos REST node quota for dApp builders.',
    usdPrice: 12,
    token: 'MEC' as const,
    promo: '',
    badge: 'Native MEC Checkout',
  },
];

export default function DemoShopPage() {
  const { currency, fx } = useTekPayWallet();
  const merchant = VERIFIED_MERCHANTS[0];

  function rebindWidget() {
    const w = window as unknown as {
      TekPayCheckout?: { bind: () => void };
    };
    w.TekPayCheckout?.bind();
  }

  return (
    <div className="min-h-screen bg-[#f7f9fc] flex flex-col">
      <Script src="/checkout.js" strategy="afterInteractive" onLoad={rebindWidget} />
      <SiteNav />

      <main className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-10 flex-1">
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#eef5ff] border border-[#c3dcff] px-2.5 py-0.5 text-xs font-semibold text-[#1162e8]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              ME ID Verified Merchant · {merchant.meId}
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#0f172a]">
              {merchant.name}
            </h1>
            <p className="mt-1 text-sm text-[#526071]">
              Live merchant storefront powered by TekPay&apos;s 2-line{' '}
              <code className="font-mono text-xs bg-[#f4f5f7] px-1.5 py-0.5 rounded">
                /checkout.js
              </code>{' '}
              widget. Click any item below to open the real embeddable escrow modal.
            </p>
          </div>
          <Link
            href="/app?tab=pay"
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-[#e6e8ec] bg-[#f7f9fc] px-4 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f1f3f5]"
          >
            <Code2 className="h-4 w-4 text-[#1162e8]" />
            Open Full Workspace
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-5">
          {PRODUCTS.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-[#e6e8ec] bg-white p-5 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#f7f9fc] border border-[#e6e8ec] px-2.5 py-0.5 text-[11px] font-medium text-[#526071]">
                    <Tag className="h-3 w-3 text-[#1162e8]" />
                    {item.badge}
                  </span>
                  <span className="font-mono text-xs font-semibold text-[#1162e8]">
                    {item.usdPrice} {item.token}
                  </span>
                </div>
                <h2 className="mt-3.5 text-base font-semibold text-[#0f172a]">
                  {item.name}
                </h2>
                <p className="mt-1.5 text-xs text-[#526071] leading-relaxed">
                  {item.description}
                </p>
              </div>

              <div className="mt-5 pt-4 border-t border-[#f1f3f5]">
                <div className="flex items-baseline justify-between mb-3">
                  <span className="text-lg font-semibold text-[#0f172a]">
                    {formatFiat(item.usdPrice, currency, fx.rates)}
                  </span>
                  <span className="text-[11px] text-[#526071]">
                    Escrow refund protected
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
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1162e8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0d4ec2] transition-colors cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Pay with TekPay
                </button>
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
