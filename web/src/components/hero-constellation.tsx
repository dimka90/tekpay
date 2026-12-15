'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Receipt,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { useTekPayWallet } from './wallet-provider';
import { formatFiat } from '@/lib/fx';

export function HeroConstellation() {
  const { currency, fx } = useTekPayWallet();
  const [liveBlock, setLiveBlock] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/me/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_blockNumber',
        params: [],
      }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (alive && typeof d?.result === 'string') {
          const parsed = Number.parseInt(d.result, 16);
          if (Number.isFinite(parsed) && parsed > 0) setLiveBlock(parsed);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const bankSampleNgn = Math.round(100 * fx.rates.NGN);

  return (
    <div className="relative mx-auto lg:ml-auto lg:mr-0 w-full max-w-[620px] py-4 select-none">
      {/* Subtle Architectural Radial Backdrop + Clean Orbit Rings */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <div className="h-[360px] w-[360px] sm:h-[430px] sm:w-[430px] rounded-full bg-[radial-gradient(circle,rgba(15,76,129,0.06)_0%,rgba(247,249,252,0)_70%)]" />
        <div className="absolute h-[330px] w-[330px] sm:h-[410px] sm:w-[410px] rounded-full border border-[#e3e9f3]" />
        <div className="absolute h-[230px] w-[230px] sm:h-[290px] sm:w-[290px] rounded-full border border-dashed border-[#d7e1ef] animate-orbit-slow">
          <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full bg-[#0f4c81] ring-4 ring-[#f7f9fc]" />
        </div>
      </div>

      {/* Zero-Overlap Clean Layered Grid */}
      <div className="relative z-10 space-y-3.5">
        {/* Top Row: ME Wallet (7 cols) + Merchant Escrow Invoice (5 cols) */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-stretch">
          <div className="sm:col-span-7 card-elevated animate-float-a rounded-2xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#64748b]">
                <Wallet className="h-3.5 w-3.5 text-[#0f172a]" />
                Your ME Wallet
              </span>
              <span className="rounded-md bg-[#f1f5f9] border border-[#e2e8f0] px-2 py-0.5 text-[10px] font-semibold tracking-wider text-[#334155]">
                ME · 400
              </span>
            </div>

            <div className="mt-3.5">
              <p className="text-[30px] sm:text-[32px] font-extrabold tracking-tight text-[#0d1117] leading-none tabular-nums">
                12.50 <span className="text-[#94a3b8] font-bold">MEC</span>
              </p>
              <p className="mt-1.5 text-[11.5px] font-mono text-[#64748b]">
                420.00 tUSDT · ME ID #2612149475788
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-[#f1f5f9] flex items-center justify-between text-[11.5px] font-medium text-[#475569]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                KYC Level 2 · Escrow protected
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[#64748b]" />
            </div>
          </div>

          <div className="sm:col-span-5 card-elevated animate-float-b rounded-2xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#f1f5f9] text-[#0f172a]">
                <Receipt className="h-4 w-4" />
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#64748b]">
                Escrow #1042
              </span>
            </div>

            <div className="mt-4">
              <p className="text-[26px] sm:text-[28px] font-extrabold tracking-tight text-[#0d1117] leading-none tabular-nums">
                {formatFiat(21.25, currency, fx.rates)}
              </p>
              <p className="mt-1.5 text-xs font-medium text-[#475569]">
                Kola Commerce
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-[#f1f5f9] flex items-center gap-1.5 text-[11px] font-semibold text-[#0f4c81]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>-15% ME ID Promo</span>
            </div>
          </div>
        </div>

        {/* Center Live Network Bridge Strip (Sits Cleanly in Gap — Zero Overlap!) */}
        <div className="flex justify-center">
          <div className="inline-flex items-center gap-3 rounded-full border border-[#dce4f0] bg-white px-4 py-2 shadow-[0_2px_10px_rgba(15,23,42,0.05)]">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#0d1117] text-white font-bold text-[11px]">
              T
            </span>
            <span className="text-xs font-bold text-[#0d1117] pr-2.5 border-r border-[#e2e8f0]">
              TekPay
            </span>
            <span className="text-[11.5px] font-medium text-[#475569]">
              Meta Earth Network
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f1f5f9] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#0f4c81]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {liveBlock
                ? `Block #${liveBlock.toLocaleString('en-US')}`
                : 'Chain 400'}
            </span>
          </div>
        </div>

        {/* Bottom Row: 2-Way Bank Rail (7 cols) + Executive Slate CTA Tile (5 cols) */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-stretch">
          <div className="sm:col-span-7 card-elevated animate-float-c rounded-2xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#f1f5f9] text-[#0f172a]">
                  <Building2 className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.11em] text-[#64748b]">
                    2-Way Bank Rail · 299 NG Banks
                  </p>
                  <p className="text-xs font-bold text-[#0d1117]">
                    GTBank · Live Paystack NUBAN
                  </p>
                </div>
              </div>
            </div>

            <p className="mt-3.5 text-[28px] sm:text-[31px] font-extrabold tracking-tight text-[#0d1117] leading-none tabular-nums">
              ₦{bankSampleNgn.toLocaleString('en-US')}
              <span className="text-[#94a3b8] font-semibold">.00</span>
            </p>

            <div className="mt-3 flex items-center gap-2 text-[11.5px] text-[#475569]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0f4c81]" />
              <span>100 tUSDT ⇄ Instant Naira Settlement</span>
            </div>
          </div>

          <Link
            href="/app"
            className="sm:col-span-5 group rounded-2xl border border-[#243247] bg-gradient-to-br from-[#1a2538] to-[#121b2b] p-5 text-white hover:from-[#1f2c42] hover:to-[#162134] transition-colors flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-sky-300">
                <Sparkles className="h-4 w-4" />
              </span>
              <ArrowUpRight className="h-4 w-4 text-slate-300 group-hover:text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
            </div>

            <div className="mt-4">
              <p className="text-[15px] font-bold tracking-tight leading-snug">
                Humans. Merchants. Agents.
              </p>
              <p className="mt-1.5 text-[11.5px] text-slate-300 leading-relaxed">
                Hard on-chain spend caps &amp; ME ID verification in one rail.
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-[11px] font-semibold text-sky-300">
              <span>Launch Workspace</span>
              <span>→</span>
            </div>
          </Link>
        </div>
      </div>
    </div>
  );
}
