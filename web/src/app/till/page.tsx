'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Copy, ExternalLink, QrCode, RefreshCw } from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat } from '@/lib/fx';
import { VERIFIED_MERCHANTS } from '@/lib/me-network';

/**
 * Crisp deterministic visual QR-style matrix SVG for instant zero-dependency
 * POS preview alongside the exact shareable /pay/[orderId] checkout URL.
 */
function VisualQrCode({ seed }: { seed: string }) {
  const size = 21;
  const cells = useMemo(() => {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const grid: boolean[][] = [];
    for (let r = 0; r < size; r++) {
      const row: boolean[] = [];
      for (let c = 0; c < size; c++) {
        const inTopLeft = r < 7 && c < 7;
        const inTopRight = r < 7 && c >= size - 7;
        const inBotLeft = r >= size - 7 && c < 7;
        if (inTopLeft || inTopRight || inBotLeft) {
          const lr = inBotLeft ? r - (size - 7) : r;
          const lc = inTopRight ? c - (size - 7) : c;
          const border = lr === 0 || lr === 6 || lc === 0 || lc === 6;
          const core = lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4;
          row.push(border || core);
        } else {
          h ^= r * 31 + c * 17;
          h = Math.imul(h, 16777619);
          row.push((h & 1) === 1);
        }
      }
      grid.push(row);
    }
    return grid;
  }, [seed]);

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="h-48 w-48 rounded-xl border border-[#e6e8ec] bg-white p-3"
      role="img"
      aria-label="TekPay Merchant Checkout QR Code"
    >
      {cells.map((row, r) =>
        row.map((on, c) =>
          on ? (
            <rect
              key={`${r}-${c}`}
              x={c}
              y={r}
              width={1}
              height={1}
              fill="#0f172a"
            />
          ) : null
        )
      )}
    </svg>
  );
}

export default function MerchantTillPage() {
  const { currency, fx } = useTekPayWallet();
  const merchant = VERIFIED_MERCHANTS[0];

  const [item, setItem] = useState('In-Store Counter Purchase');
  const [amountInput, setAmountInput] = useState('25');
  const [token, setToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [orderSeq, setOrderSeq] = useState(101);
  const [copied, setCopied] = useState(false);

  const numericAmount = Math.max(0.5, Number(amountInput) || 0);
  const orderId = `TILL-${orderSeq}`;

  const payPath = `/pay/${orderId}?merchant=${encodeURIComponent(
    merchant.wallet
  )}&meid=${encodeURIComponent(merchant.meId)}&amount=${encodeURIComponent(
    numericAmount.toFixed(2)
  )}&token=${token}&item=${encodeURIComponent(item)}&promo=HARBOR-WELCOME-15`;

  function copyShareLink() {
    const full =
      typeof window !== 'undefined'
        ? `${window.location.origin}${payPath}`
        : payPath;
    void navigator.clipboard.writeText(full);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="min-h-screen bg-[#fafaf8] flex flex-col">
      <SiteNav />

      <main className="mx-auto w-full max-w-4xl px-4 sm:px-6 py-8 sm:py-12 flex-1">
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0c4b37]">
            Merchant Point-of-Sale · QR Till
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#0f172a]">
            Generate instant ME ID–verified QR checkouts
          </h1>
          <p className="mt-1 text-sm text-[#526071]">
            Accept MEC or tUSDT at the counter with live fiat equivalents and verifiable escrow links.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Controls */}
          <div className="md:col-span-7 rounded-2xl border border-[#e6e8ec] bg-white p-5 sm:p-6 space-y-4">
            <div>
              <label className="text-xs font-medium text-[#526071]">
                Item or invoice note
              </label>
              <input
                type="text"
                value={item}
                onChange={(e) => setItem(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#e6e8ec] bg-[#fafaf8] px-3.5 py-2.5 text-sm text-[#0f172a] focus:outline-none focus:border-[#0c4b37]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-[#526071]">
                  Amount ({token})
                </label>
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#e6e8ec] bg-[#fafaf8] px-3.5 py-2.5 text-sm font-mono text-[#0f172a] focus:outline-none focus:border-[#0c4b37]"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-[#526071]">
                  Settlement Asset
                </label>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  {(['tUSDT', 'MEC'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setToken(t)}
                      className={`rounded-xl border py-2.5 text-xs font-semibold cursor-pointer ${
                        token === t
                          ? 'border-[#0c4b37] bg-[#edf7f3] text-[#0c4b37]'
                          : 'border-[#e6e8ec] bg-white text-[#526071]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#e6e8ec] bg-[#fafaf8] p-3.5 flex items-center justify-between text-xs">
              <span className="text-[#526071]">Customer sees ({currency})</span>
              <span className="text-base font-semibold text-[#0f172a]">
                {formatFiat(numericAmount, currency, fx.rates)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setOrderSeq((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e6e8ec] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f5f6f8] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              New Order ID ({orderId})
            </button>
          </div>

          {/* QR Card */}
          <div className="md:col-span-5 rounded-2xl border border-[#e6e8ec] bg-white p-5 sm:p-6 flex flex-col items-center text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#edf7f3] border border-[#c5e4d7] px-2.5 py-0.5 text-[11px] font-semibold text-[#0c4b37]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {merchant.name}
            </span>

            <div className="mt-4">
              <VisualQrCode seed={payPath} />
            </div>

            <p className="mt-3 text-lg font-semibold text-[#0f172a] font-mono">
              {numericAmount.toFixed(2)} {token}
            </p>
            <p className="text-xs text-[#526071]">
              ≈ {formatFiat(numericAmount, currency, fx.rates)} · {orderId}
            </p>

            <div className="mt-4 w-full flex flex-col gap-2">
              <Link
                href={payPath}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0c4b37] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#083828]"
              >
                <QrCode className="h-3.5 w-3.5" />
                Open Customer Checkout
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
              <button
                type="button"
                onClick={copyShareLink}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e6e8ec] bg-white px-4 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f5f6f8] cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                {copied ? 'Payment Link Copied' : 'Copy Shareable Link'}
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
