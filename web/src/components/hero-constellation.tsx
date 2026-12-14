'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Building2, CheckCircle2, Receipt, Sparkles, Wallet } from 'lucide-react';
import { useTekPayWallet } from './wallet-provider';

export function HeroConstellation() {
  const { fx } = useTekPayWallet();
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

  const sampleNaira = Math.round(25 * fx.rates.NGN);

  return (
    <div className="relative mx-auto w-full max-w-[520px] min-h-[430px] sm:min-h-[470px] flex items-center justify-center select-none">
      {/* Subtle concentric orbital ring */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-[320px] w-[320px] sm:h-[370px] sm:w-[370px] rounded-full border border-[#e3e5df]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-[210px] w-[210px] sm:h-[250px] sm:w-[250px] rounded-full border border-dashed border-[#e8eae4]"
      />

      {/* Floating Teal Coin Accent (Top Right) */}
      <div
        aria-hidden="true"
        className="absolute right-6 sm:right-10 top-2 sm:top-4 h-12 w-12 rounded-full bg-[#0b6e5c] text-white flex items-center justify-center font-bold text-lg shadow-[0_14px_28px_rgba(11,110,92,0.32)]"
      >
        ₦
      </div>

      {/* Card 1: Top-Left ME Wallet Card */}
      <div className="card-elevated absolute left-0 sm:left-2 top-3 sm:top-5 w-[235px] sm:w-[265px] rounded-2xl p-4 sm:p-5 -rotate-[3deg] transition-transform duration-300 hover:rotate-0 z-10">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#78828d]">
            <Wallet className="h-3 w-3 text-[#0b6e5c]" />
            Your ME Wallet
          </span>
          <span className="rounded-md bg-[#eaf6f2] px-2 py-0.5 text-[10px] font-bold tracking-wider text-[#0b6e5c]">
            ME · 400
          </span>
        </div>
        <p className="mt-2.5 text-2xl font-bold tracking-tight text-[#8f98a3]">
          tUSDT <span className="text-[#0d1117]">/ MEC</span>
        </p>
        <p className="mt-0.5 text-[11px] text-[#78828d]">
          Verified ME ID #2612149475788 · KYC L2
        </p>
        <div className="mt-3 pt-2.5 border-t border-[#f1f3f2] flex items-center justify-between text-[11px] text-[#59636e]">
          <span>Escrow protected · Zero P2P risk</span>
          <ArrowUpRight className="h-3.5 w-3.5 text-[#0b6e5c]" />
        </div>
      </div>

      {/* Center Hub Pill: TekPay | Powered by Meta Earth */}
      <div className="relative z-20 -translate-x-5 sm:-translate-x-12 -translate-y-2 rounded-2xl border border-[#8fd4be] bg-white px-3.5 py-2.5 shadow-[0_12px_32px_rgba(11,110,92,0.14)] flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0b6e5c] text-white font-extrabold text-sm">
          T
        </span>
        <div className="pr-2 border-r border-[#e7e8e3]">
          <p className="text-xs sm:text-sm font-extrabold tracking-tight text-[#0d1117]">
            TekPay
          </p>
        </div>
        <div className="text-[10px] leading-tight text-[#59636e]">
          <p className="font-semibold text-[#0d1117]">Powered by Meta Earth</p>
          <p className="font-mono text-[#0b6e5c]">
            {liveBlock ? `Block #${liveBlock.toLocaleString('en-US')}` : 'chainId: 400'}
          </p>
        </div>
      </div>

      {/* Card 2: Right Merchant Escrow Invoice Card */}
      <div className="card-elevated absolute right-0 top-[95px] sm:top-[92px] w-[160px] sm:w-[184px] rounded-2xl p-4 rotate-[3.5deg] transition-transform duration-300 hover:rotate-0 z-10">
        <div className="flex items-center justify-between">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#eaf6f2] text-[#0b6e5c]">
            <Receipt className="h-3.5 w-3.5" />
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 text-[#78828d]" />
        </div>
        <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78828d]">
          Escrow #1042
        </p>
        <p className="mt-1 text-xl font-extrabold tracking-tight text-[#0d1117]">
          ₦{sampleNaira.toLocaleString('en-US')}
        </p>
        <p className="mt-0.5 text-[11px] text-[#59636e]">Kola Commerce</p>
        <div className="mt-3 pt-2 border-t border-[#f1f3f2] flex items-center gap-1 text-[10px] font-semibold text-[#0b6e5c]">
          <CheckCircle2 className="h-3 w-3 shrink-0" />
          <span>-15% ME ID Promo</span>
        </div>
      </div>

      {/* Card 3: Bottom-Left Bank Transfer Conversion Card */}
      <div className="card-elevated absolute left-1 sm:left-4 bottom-8 sm:bottom-10 w-[250px] sm:w-[290px] rounded-2xl p-4 sm:p-5 -rotate-[1.5deg] transition-transform duration-300 hover:rotate-0 z-10">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#eaf6f2] text-[#0b6e5c]">
            <Building2 className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78828d]">
              You Pay · 299 NG Banks
            </p>
            <p className="text-xs font-semibold text-[#0d1117]">
              Naira by bank transfer
            </p>
          </div>
        </div>
        <p className="mt-3 text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#0d1117]">
          ₦{sampleNaira.toLocaleString('en-US')}
          <span className="text-[#9aa3ad] font-semibold">.00</span>
        </p>
        <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[#59636e]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#0b6e5c]" />
          <span>Converting Naira ⇄ tUSDT via ME Escrow</span>
        </div>
      </div>

      {/* Floating Bottom-Right Deep Teal Action Pill */}
      <Link
        href="/app"
        className="absolute right-2 sm:right-4 bottom-1 sm:bottom-3 z-30 rounded-2xl bg-[#0b6e5c] px-4 py-3 text-white shadow-[0_14px_30px_rgba(11,110,92,0.34)] hover:bg-[#085749] transition-colors flex items-center gap-2.5"
      >
        <Sparkles className="h-4 w-4 text-emerald-200 shrink-0" />
        <div className="leading-tight">
          <p className="text-xs font-bold">Humans. Merchants. Agents.</p>
          <p className="text-[10px] text-emerald-100/90">
            On-chain caps &amp; ME ID trust
          </p>
        </div>
        <ArrowUpRight className="h-4 w-4 text-emerald-200 shrink-0" />
      </Link>
    </div>
  );
}
