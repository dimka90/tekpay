'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpDown,
  CheckCircle2,
  Code2,
  Loader2,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from 'lucide-react';
import { useTekPayWallet } from './wallet-provider';

interface AttackSimResponse {
  blocked: boolean;
  fundsMoved: string;
  executionMode: string;
  network: { chainId: number; blockNumber: number | null; contract: string };
  scenario: {
    title: string;
    attackerAction: string;
    expectedError: string;
    solidityGuard: string;
    explanation: string;
  };
  revertSelector: string;
  rawRevertData: string;
}

export function BentoShowcase() {
  const { fx } = useTekPayWallet();
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<AttackSimResponse | null>(null);

  async function runAttack(
    scenario: 'spoofed_payee' | 'over_per_tx_cap' | 'sybil_promo_farm'
  ) {
    setSimLoading(true);
    try {
      const res = await fetch('/api/attack/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario }),
      });
      const data = (await res.json()) as AttackSimResponse;
      setSimResult(data);
    } finally {
      setSimLoading(false);
    }
  }

  const ngn100 = Math.round(100 * fx.rates.NGN).toLocaleString('en-US');

  return (
    <div id="how-it-works" className="bg-white">
      {/* Spondify-Inspired Asymmetric Bento Grid */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-20 sm:py-24">
        <div className="text-center max-w-xl mx-auto">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#0b6e5c]">
            Benefits
          </p>
          <h2 className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight text-[#0d1117]">
            Smarter Payments Start Here
          </h2>
          <p className="mt-3 text-sm sm:text-base text-[#59636e]">
            One unified smart contract on Meta Earth powering ME ID escrow, local Nigerian bank rails, and guardrailed AI commerce.
          </p>
        </div>

        {/* Row 1: 7 + 5 Asymmetric Bento */}
        <div className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Card 1: Emerald Global Corridor & ME ID Card */}
          <div className="lg:col-span-7 rounded-[28px] bg-gradient-to-br from-[#14875e] via-[#0e7454] to-[#0a5440] p-7 sm:p-8 text-white relative overflow-hidden flex flex-col justify-between min-h-[290px]">
            <div className="relative z-10 max-w-md">
              <h3 className="text-xl sm:text-2xl font-bold tracking-tight">
                ME ID Verified Worldwide
              </h3>
              <p className="mt-2 text-sm text-emerald-50/90 leading-relaxed">
                Every merchant and escrow counterparty is anchored to live Meta Earth DID (<code className="font-mono text-emerald-200">KYC_LEVEL_TWO</code>) before funds ever leave your wallet.
              </p>
            </div>

            {/* Clean Architectural Dot Corridor Visual */}
            <div className="relative z-10 mt-8 grid grid-cols-3 gap-2.5 sm:gap-3">
              {[
                { city: 'Lagos & Jos', tag: '299 NG Banks' },
                { city: 'ME Hub · 400', tag: 'DID #2612149475788' },
                { city: 'Global Web', tag: 'USD · EUR · MEC' },
              ].map((node) => (
                <div
                  key={node.city}
                  className="rounded-2xl bg-white/12 backdrop-blur-xs border border-white/15 p-3 sm:p-3.5"
                >
                  <p className="text-xs font-bold text-white">{node.city}</p>
                  <p className="mt-0.5 text-[11px] text-emerald-100/90 font-mono truncate">
                    {node.tag}
                  </p>
                </div>
              ))}
            </div>

            {/* Subtle Decorative Concentric Circles */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full border border-white/12"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-6 -top-6 h-44 w-44 rounded-full border border-white/15"
            />
          </div>

          {/* Card 2: Warm Sand 2-Way Naira FX Converter Preview */}
          <div className="lg:col-span-5 rounded-[28px] bg-[#fdf5ee] border border-[#f5e3d3] p-7 sm:p-8 flex flex-col justify-between min-h-[290px]">
            <div>
              <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0d1117]">
                2-Way Naira Bank Bridge
              </h3>
              <p className="mt-2 text-sm text-[#59636e]">
                Deposit or cash out straight to 299 Nigerian banks with instant 10-digit NUBAN name verification.
              </p>
            </div>

            <div className="mt-6 space-y-2 relative">
              <div className="rounded-2xl bg-white p-3.5 shadow-[0_4px_16px_rgba(15,23,42,0.05)] flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-[#0d1117]">
                  <span className="h-5 w-5 rounded-full bg-[#0b6e5c] text-white text-[10px] flex items-center justify-center">
                    ₦
                  </span>
                  NGN
                </span>
                <span className="font-mono text-sm font-bold text-[#0d1117]">
                  ₦{ngn100}.00
                </span>
              </div>

              <div className="flex justify-center -my-3 relative z-10">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0d1117] text-white shadow-sm">
                  <ArrowUpDown className="h-3.5 w-3.5" />
                </span>
              </div>

              <div className="rounded-2xl bg-white p-3.5 shadow-[0_4px_16px_rgba(15,23,42,0.05)] flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-[#0d1117]">
                  <span className="h-5 w-5 rounded-full bg-[#0d1117] text-white text-[10px] flex items-center justify-center">
                    $
                  </span>
                  tUSDT
                </span>
                <span className="font-mono text-sm font-bold text-[#0b6e5c]">
                  100.00 tUSDT
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Row 2: 4 + 4 + 4 Balanced Bento */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Card 3: Soft White 1-Per-ME-ID Promos & Split Bills */}
          <div className="rounded-[28px] bg-[#f7f8fa] border border-[#eceef2] p-6 sm:p-7 flex flex-col justify-between min-h-[260px]">
            <div className="rounded-2xl bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.05)] space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0d1117]">HARBOR-WELCOME-15</span>
                <span className="rounded-full bg-[#eaf6f2] px-2 py-0.5 text-[10px] font-bold text-[#0b6e5c]">
                  -15% Applied
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#59636e]">
                <span>2nd burner wallet claim</span>
                <span className="font-mono font-semibold text-rose-700">
                  PromoAlreadyClaimed
                </span>
              </div>
            </div>
            <div className="mt-6">
              <h3 className="text-lg font-bold text-[#0d1117]">
                Sybil-Proof Promos &amp; Splits
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#59636e]">
                1-per-human merchant discounts keyed to ME ID plus all-or-nothing group split escrow.
              </p>
            </div>
          </div>

          {/* Card 4: Soft Ice-Blue 2-Line SDK Card */}
          <div className="rounded-[28px] bg-[#eef4ff] border border-[#dce8ff] p-6 sm:p-7 flex flex-col justify-between min-h-[260px]">
            <div className="flex items-center justify-center py-4">
              <div className="relative flex items-center justify-center">
                <div className="grid grid-cols-3 gap-2 opacity-65">
                  {Array.from({ length: 9 }).map((_, i) => (
                    <span
                      key={i}
                      className={`h-8 w-8 rounded-xl ${
                        i === 4
                          ? 'bg-[#2563eb] text-white shadow-[0_8px_20px_rgba(37,99,235,0.4)] flex items-center justify-center opacity-100'
                          : 'bg-white/90'
                      }`}
                    >
                      {i === 4 && <Zap className="h-4 w-4" />}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-4">
              <h3 className="text-lg font-bold text-[#0d1117]">
                2-Line Merchant Checkout
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#59636e]">
                Drop <code className="font-mono text-[#1d4ed8]">/checkout.js</code> on any store to accept MEC &amp; tUSDT with zero backend setup.
              </p>
            </div>
          </div>

          {/* Card 5: Soft Mint Security Radar Card */}
          <div className="rounded-[28px] bg-[#edf9f4] border border-[#d2efe3] p-6 sm:p-7 flex flex-col justify-between min-h-[260px]">
            <div className="flex items-center justify-center py-4">
              <div className="relative flex h-28 w-28 items-center justify-center">
                <span className="absolute inset-0 rounded-full border-2 border-[#0b6e5c]/20" />
                <span className="absolute inset-3 rounded-full border-2 border-t-[#0b6e5c] border-r-[#0b6e5c] border-b-transparent border-l-transparent" />
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0b6e5c] text-white shadow-[0_10px_24px_rgba(11,110,92,0.3)]">
                  <ShieldCheck className="h-6 w-6" />
                </span>
              </div>
            </div>
            <div className="mt-4">
              <h3 className="text-lg font-bold text-[#0d1117]">
                On-Chain AI Guardrails
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#59636e]">
                Per-tx caps, rolling 24h limits, and ME ID payee locks enforced in Solidity — even hijacked AI can&apos;t drain your wallet.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Dedicated Dark Interactive Security Lab (Live eth_call Proof) */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 pb-20">
        <div className="rounded-[32px] bg-[#0b0f0e] text-white p-7 sm:p-10 border border-white/10 overflow-hidden relative">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/25 px-3 py-1 text-[11px] font-semibold text-emerald-300">
                <Sparkles className="h-3 w-3" />
                Live on ME Network Testnet · 0xf512…6304
              </span>
              <h2 className="mt-4 text-2xl sm:text-3xl font-extrabold tracking-tight">
                Try to break TekPayEscrow right now.
              </h2>
              <p className="mt-2.5 text-sm text-slate-300 leading-relaxed">
                Click any exploit below to send a real <code className="font-mono text-emerald-300">eth_call</code> directly to our live contract on ME Network (<code className="font-mono">chainId: 400</code>). Watch the EVM revert atomically with zero funds moved.
              </p>

              <div className="mt-6 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={simLoading}
                  onClick={() => void runAttack('spoofed_payee')}
                  className="inline-flex items-center gap-2 rounded-full bg-[#34d399] px-4 py-2.5 text-xs font-bold text-[#052e1f] hover:bg-[#6ee7b7] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {simLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Terminal className="h-3.5 w-3.5" />
                  )}
                  Attack: Spoofed AI Payee
                </button>
                <button
                  type="button"
                  disabled={simLoading}
                  onClick={() => void runAttack('over_per_tx_cap')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Over Per-Tx Cap
                </button>
                <button
                  type="button"
                  disabled={simLoading}
                  onClick={() => void runAttack('sybil_promo_farm')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Sybil Promo Bot
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl bg-[#111917] border border-white/10 p-5 font-mono text-xs">
                <div className="flex items-center justify-between text-[11px] text-slate-400 pb-3 border-b border-white/10">
                  <span>ME Network EVM · eth_call Trace</span>
                  <span className="text-emerald-400">
                    {simResult
                      ? `Block #${simResult.network.blockNumber?.toLocaleString('en-US')}`
                      : 'Ready'}
                  </span>
                </div>

                {simResult ? (
                  <div className="mt-3.5 space-y-2.5">
                    <p className="text-emerald-300 font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4" />
                      BLOCKED ON-CHAIN ({simResult.executionMode}) · 0 MOVED
                    </p>
                    <p className="text-rose-300 break-all">
                      Error: {simResult.scenario.expectedError}
                    </p>
                    <p className="text-slate-400 text-[11px] break-all">
                      Raw Revert: {simResult.rawRevertData}
                    </p>
                    <p className="font-sans text-xs text-slate-300 pt-1">
                      {simResult.scenario.explanation}
                    </p>
                  </div>
                ) : (
                  <div className="mt-3.5 space-y-2 text-slate-300">
                    <p className="text-emerald-300">
                      // Contract: 0xf512Ffc14767F4A9Ee3B837d936D47B42c836304
                    </p>
                    <p className="text-slate-400">
                      // Policy: maxPerTx=100 tUSDT · dailyCap=300 tUSDT · ME_ID=true
                    </p>
                    <p className="text-slate-200 pt-1">
                      Click any red-team attack button to execute a live revert proof on ME Network Testnet.
                    </p>
                  </div>
                )}

                <div className="mt-5 pt-3.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 font-sans">
                  <Link
                    href="/demo-shop"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 hover:text-emerald-200"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    Try 2-Line Demo Shop
                  </Link>
                  <Link
                    href="/app?tab=proof"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-white hover:text-emerald-300"
                  >
                    View all 12 live tx proofs <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
