'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  Terminal,
} from 'lucide-react';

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

const STEPS = [
  {
    num: '01',
    title: 'Sign in in seconds',
    body: 'Continue with Email, Google, or your wallet. Your ME Network address and @tag are ready immediately.',
  },
  {
    num: '02',
    title: 'Deposit, sell, or withdraw',
    body: 'Fund via Bank & MoMo across 10 African countries or deposit from ME Network, BNB, and TRON—then spend, launch a shop, or cash out to a Nigerian bank.',
  },
  {
    num: '03',
    title: 'Settled on ME Network',
    body: 'Instant Mainnet finality, instant Nigerian bank payouts, and printable receipts verified on ME Explorer.',
  },
];

const PILLARS = [
  {
    title: '10 African countries & Nigerian banks',
    body: 'Deposit from Bank or Mobile Money across 10 African markets at live exchange rates, and withdraw straight to 360+ Nigerian banks.',
    href: '/app?tab=deposit',
    cta: 'Deposit or withdraw',
  },
  {
    title: 'My Shop, QR Till & Embed Studio',
    body: 'Launch storefronts in a minute, print a counter QR standee, or drop a live checkout button into any website with 2 lines of HTML or React.',
    href: '/shop',
    cta: 'Open My Shop',
  },
  {
    title: 'AI assistant & ME ID guardrails',
    body: 'Deposit, withdraw, check balances, verify @tags, or send payments in plain English—backed by hard on-chain spend caps and spoofed-payee protection.',
    href: '/app?tab=ai',
    cta: 'Open AI',
  },
];

export function BentoShowcase() {
  const [activeAttack, setActiveAttack] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<AttackSimResponse | null>(null);

  async function runAttack(
    scenario: 'spoofed_payee' | 'over_per_tx_cap' | 'sybil_promo_farm'
  ) {
    setActiveAttack(scenario);
    try {
      const res = await fetch('/api/attack/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario }),
      });
      const data = (await res.json()) as AttackSimResponse;
      setSimResult(data);
    } finally {
      setActiveAttack(null);
    }
  }

  return (
    <div id="how-it-works" className="bg-white">
      {/* Section 1: Pure Editorial 3-Step Flow (Zero Boxed Clutter) */}
      <section className="mx-auto max-w-[1120px] px-4 sm:px-6 pt-24 pb-20">
        <h2 className="text-3xl sm:text-[36px] font-bold tracking-[-0.032em] text-[#0d1117]">
          How it works
        </h2>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-10 border-t border-[#eceef2] pt-9">
          {STEPS.map((step) => (
            <div key={step.num}>
              <span className="font-mono text-xs font-semibold text-[#0f4c81]">
                {step.num}
              </span>
              <h3 className="mt-3 text-[17px] font-semibold text-[#0d1117]">
                {step.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#525d6d]">
                {step.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 2: Clean Hairline Feature Columns (No Duplicate Card Grids) */}
      <section className="mx-auto max-w-[1120px] px-4 sm:px-6 pb-24">
        <h2 className="text-3xl sm:text-[36px] font-bold tracking-[-0.032em] text-[#0d1117]">
          Everything you need, kept simple
        </h2>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-10 border-t border-[#eceef2] pt-9">
          {PILLARS.map((item) => (
            <div key={item.title} className="flex flex-col justify-between">
              <div>
                <h3 className="text-[17px] font-semibold text-[#0d1117]">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#525d6d]">
                  {item.body}
                </p>
              </div>
              <Link
                href={item.href}
                className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#0d1117] hover:text-[#0f4c81] transition-colors"
              >
                <span>{item.cta}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* Section 3: Full-Bleed Quiet On-Chain Proof Band (Zero Nested Cards) */}
      <section className="border-t border-[#eceef2] bg-[#f8f9fb] py-20">
        <div className="mx-auto max-w-[1120px] px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5">
            <h2 className="text-2xl sm:text-[30px] font-bold tracking-[-0.032em] text-[#0d1117]">
              Verify the guardrails live.
            </h2>
            <p className="mt-2.5 text-sm text-[#525d6d] leading-relaxed">
              Run a real <code className="font-mono text-xs text-[#0d1117]">eth_call</code> against our deployed contract on ME Network Chain 400 and watch each exploit revert.
            </p>

            <div className="mt-6 flex flex-wrap gap-2">
              {[
                { id: 'spoofed_payee', label: 'Spoofed payee', primary: true },
                { id: 'over_per_tx_cap', label: 'Over cap', primary: false },
                { id: 'sybil_promo_farm', label: 'Sybil promo', primary: false },
              ].map((btn) => {
                const running = activeAttack === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    disabled={activeAttack !== null}
                    onClick={() =>
                      void runAttack(
                        btn.id as 'spoofed_payee' | 'over_per_tx_cap' | 'sybil_promo_farm'
                      )
                    }
                    className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                      btn.primary
                        ? 'bg-[#0d1117] text-white hover:bg-[#1e293b]'
                        : 'border border-[#dce2ec] bg-white text-[#0d1117] hover:bg-[#f1f5f9]'
                    }`}
                  >
                    {running ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : btn.primary ? (
                      <Terminal className="h-3.5 w-3.5" />
                    ) : null}
                    <span>{btn.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-2xl bg-[#0d1117] p-5 sm:p-6 font-mono text-xs text-slate-200">
              <div className="flex items-center justify-between text-[11px] text-slate-400 pb-3 border-b border-white/10">
                <span>TekPayEscrow · 0xf512…6304</span>
                <span className="text-sky-300 tabular-nums">
                  {simResult
                    ? `Block #${simResult.network.blockNumber?.toLocaleString('en-US')}`
                    : 'ME Network Ready'}
                </span>
              </div>

              {simResult ? (
                <div className="mt-4 space-y-2">
                  <p className="text-emerald-400 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>BLOCKED ON-CHAIN · 0.00 MOVED</span>
                  </p>
                  <p className="text-rose-300 break-all">
                    Revert: {simResult.scenario.expectedError}
                  </p>
                  <p className="font-sans text-xs text-slate-300 pt-1 leading-relaxed">
                    {simResult.scenario.explanation}
                  </p>
                </div>
              ) : (
                <div className="mt-4 space-y-1.5 text-slate-400">
                  <p className="text-slate-200">
                    Policy: maxPerTx=100 tUSDT · dailyCap=300 tUSDT · verifiedMeId=true
                  </p>
                  <p className="font-sans text-xs text-slate-400 pt-1">
                    Select any exploit to trigger a live revert proof on ME Network Testnet.
                  </p>
                </div>
              )}

              <div className="mt-5 pt-3 border-t border-white/10 flex items-center justify-between gap-3 font-sans text-xs">
                <Link
                  href="/demo-shop"
                  className="text-sky-300 font-medium hover:underline"
                >
                  Try Demo Shop
                </Link>
                <Link
                  href="/proof"
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                >
                  <span>Full proof ledger</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
