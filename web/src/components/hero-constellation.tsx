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
    fetch('/api/me/did')
      .then((r) => r.json())
      .then((d) => {
        if (alive && d?.evm?.latestBlock) setLiveBlock(d.evm.latestBlock);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const bankSampleNgn = Math.round(100 * fx.rates.NGN);

  return (
    <div className="relative mx-auto lg:ml-auto lg:mr-0 lg:translate-x-4 w-full max-w-[640px] min-h-[480px] sm:min-h-[540px] flex items-center justify-center select-none">
      {/* Outer Solid Orbital Ring */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-[350px] w-[350px] sm:h-[440px] sm:w-[440px] rounded-full border border-[#dde4f0]"
      />
      {/* Rotating Dashed Inner Orbit Ring with Live Satellite Dot */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-[230px] w-[230px] sm:h-[300px] sm:w-[300px] rounded-full border border-dashed border-[#d7e0ee] animate-orbit-slow"
      >
        <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-[#0d1117] ring-4 ring-white" />
      </div>

      {/* Floating Obsidian Coin Accent (Top Right) */}
      <div
        aria-hidden="true"
        className="absolute right-4 sm:right-8 top-0 sm:top-2 h-14 w-14 rounded-full bg-[#0d1117] text-white flex items-center justify-center font-extrabold text-xl shadow-[0_16px_34px_rgba(13,17,23,0.28)]"
      >
        ₦
      </div>

      {/* Card 1: Large Top-Left ME Wallet Card (Floating Rhythm A) */}
      <div className="card-elevated animate-float-a absolute left-0 sm:left-3 top-2 sm:top-4 w-[260px] sm:w-[330px] rounded-[24px] p-5 sm:p-6 z-10">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#6b7280]">
            <Wallet className="h-3.5 w-3.5 text-[#0d1117]" />
            Your ME Wallet
          </span>
          <span className="rounded-lg bg-[#f1f5f9] border border-[#dce4ee] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#0d1117]">
            ME · 400
          </span>
        </div>
        <p className="mt-3 text-3xl sm:text-[34px] font-extrabold tracking-tight text-[#0d1117]">
          12.50 <span className="text-[#94a3b8]">MEC</span>
        </p>
        <p className="mt-1 text-xs text-[#64748b]">
          420.00 tUSDT · ME ID #2612149475788 · KYC L2
        </p>
        <div className="mt-4 pt-3 border-t border-[#f1f5f9] flex items-center justify-between text-xs font-medium text-[#475569]">
          <span>Escrow protected · Zero P2P risk</span>
          <ArrowUpRight className="h-4 w-4 text-[#0d1117]" />
        </div>
      </div>

      {/* Center Hub Pill: TekPay | Powered by Meta Earth */}
      <div className="relative z-20 -translate-x-2 sm:-translate-x-10 -translate-y-2 rounded-2xl border border-[#cbd5e1] bg-white px-4 py-3 shadow-[0_14px_34px_rgba(13,17,23,0.12)] flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0d1117] text-white font-extrabold text-sm">
          T
        </span>
        <div className="pr-2.5 border-r border-[#e4e9f2]">
          <p className="text-sm font-extrabold tracking-tight text-[#0d1117]">
            TekPay
          </p>
        </div>
        <div className="text-[11px] leading-tight text-[#59636e]">
          <p className="font-bold text-[#0d1117]">Powered by Meta Earth</p>
          <p className="font-mono text-[#0f4c81] flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0f4c81] animate-pulse" />
            {liveBlock
              ? `Block #${liveBlock.toLocaleString('en-US')}`
              : 'chainId: 400'}
          </p>
        </div>
      </div>

      {/* Card 2: Large Right Merchant Escrow Invoice Card (Floating Rhythm B) */}
      <div className="card-elevated animate-float-b absolute right-0 top-[96px] sm:top-[88px] w-[185px] sm:w-[238px] rounded-[24px] p-4 sm:p-6 z-10">
        <div className="flex items-center justify-between">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#f1f5f9] text-[#0d1117]">
            <Receipt className="h-4 w-4" />
          </span>
          <ArrowUpRight className="h-4 w-4 text-[#64748b]" />
        </div>
        <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.12em] text-[#6b7280]">
          Escrow #1042
        </p>
        <p className="mt-1 text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#0d1117]">
          {formatFiat(21.25, currency, fx.rates)}
        </p>
        <p className="mt-1 text-xs font-medium text-[#59636e]">
          Kola Commerce
        </p>
        <div className="mt-4 pt-3 border-t border-[#f1f5f9] flex items-center gap-1.5 text-[11px] font-semibold text-[#0f4c81]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>-15% ME ID Promo</span>
        </div>
      </div>

      {/* Card 3: Large Bottom-Left 2-Way Bank Rail Card (Floating Rhythm C) */}
      <div className="card-elevated animate-float-c absolute left-0 sm:left-4 bottom-7 sm:bottom-9 w-[280px] sm:w-[360px] rounded-[24px] p-5 sm:p-6 z-10">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f1f5f9] text-[#0d1117]">
            <Building2 className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#6b7280]">
              2-Way Bank Rail · 299 NG Banks
            </p>
            <p className="text-xs sm:text-sm font-bold text-[#0d1117]">
              GTBank · NUBAN Verified
            </p>
          </div>
        </div>
        <p className="mt-3.5 text-3xl sm:text-[34px] font-extrabold tracking-tight text-[#0d1117]">
          ₦{bankSampleNgn.toLocaleString('en-US')}
          <span className="text-[#94a3b8] font-semibold">.00</span>
        </p>
        <div className="mt-3 flex items-center gap-2 text-xs text-[#59636e]">
          <span className="h-2 w-2 rounded-full bg-[#0f4c81]" />
          <span>100 tUSDT ⇄ Instant Naira Settlement</span>
        </div>
      </div>

      {/* Floating Bottom-Right Executive Obsidian Action Pill */}
      <Link
        href="/app"
        className="absolute right-0 sm:right-2 bottom-0 sm:bottom-2 z-30 rounded-2xl bg-[#0d1117] px-5 py-3.5 text-white shadow-[0_16px_34px_rgba(13,17,23,0.32)] hover:bg-[#1f2937] transition-colors flex items-center gap-3"
      >
        <Sparkles className="h-4 w-4 text-sky-300 shrink-0" />
        <div className="leading-tight">
          <p className="text-xs sm:text-[13px] font-bold">
            Humans. Merchants. Agents.
          </p>
          <p className="text-[11px] text-slate-300">
            On-chain caps &amp; ME ID trust
          </p>
        </div>
        <ArrowUpRight className="h-4 w-4 text-sky-300 shrink-0" />
      </Link>
    </div>
  );
}
