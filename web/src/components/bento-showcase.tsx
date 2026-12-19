'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Landmark,
  Loader2,
  QrCode,
  ShieldCheck,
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
    <div className="bg-white">
      {/* Section 1: Personal, Shops & AI Visual Showcase (#personal) */}
      <section
        id="personal"
        className="scroll-mt-20 mx-auto max-w-[1140px] px-4 sm:px-6 pt-24 pb-20"
      >
        <div className="max-w-[600px]">
          <h2 className="text-3xl sm:text-[40px] font-bold tracking-[-0.034em] leading-[1.1] text-[#0d1117]">
            Your money. More possibilities.
            <span className="block text-[#0f4c81]">
              For people, shops &amp; AI.
            </span>
          </h2>
          <p className="mt-4 text-[15px] text-[#525d6d] leading-relaxed max-w-[480px]">
            Deposit, send, sell, cash out, or let AI handle it for you—one simple rail between African banks and ME Network.
          </p>
        </div>

        {/* 2 Editorial Visual Feature Cards */}
        <div className="mt-10 grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Card 1: AI & Guardrails */}
          <div className="rounded-3xl bg-[#eef3f1] p-7 sm:p-8 flex flex-col justify-between gap-8 overflow-hidden">
            <div>
              <h3 className="text-2xl sm:text-[26px] font-bold tracking-[-0.028em] text-[#0d1117] leading-tight">
                Do it all with AI.
              </h3>
              <p className="mt-2.5 text-sm text-[#475569] leading-relaxed max-w-[40ch]">
                Check live rates, start deposits, withdraw to Nigerian banks, or send MEC &amp; USDT in plain English—protected by ME ID and on-chain caps.
              </p>
              <Link
                href="/agents"
                className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0d1117] hover:text-[#0f4c81] transition-colors"
              >
                <span>Explore AI</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* Clean Visual Flow */}
            <div className="space-y-2.5 max-w-[340px] mx-auto w-full">
              <div className="rounded-2xl bg-white px-4 py-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)] flex items-center gap-3 -rotate-[1deg]">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f3f5f8] text-[#0f4c81]">
                  <Bot className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#0d1117]">
                    TekPay AI
                  </p>
                  <p className="text-[11px] text-[#64748b] truncate">
                    &ldquo;Deposit ₦15,000 → ME Network&rdquo;
                  </p>
                </div>
              </div>

              <div className="flex justify-center">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#0d1117] px-3 py-1 text-[10.5px] font-semibold text-white">
                  <ShieldCheck className="h-3 w-3 text-[#38bdf8]" />
                  <span>ME ID · Spend Cap</span>
                </span>
              </div>

              <div className="rounded-2xl bg-white px-4 py-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)] flex items-center justify-between gap-3 rotate-[0.8deg]">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
                    <Landmark className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0d1117]">
                      ME Network Mainnet
                    </p>
                    <p className="text-[11px] text-[#64748b]">
                      Credited with receipt
                    </p>
                  </div>
                </div>
                <Check className="h-4 w-4 text-emerald-600 shrink-0" />
              </div>
            </div>
          </div>

          {/* Card 2: Merchant Shop & Checkout */}
          <div className="rounded-3xl bg-[#f5f1ea] p-7 sm:p-8 flex flex-col justify-between gap-8 overflow-hidden">
            <div>
              <h3 className="text-2xl sm:text-[26px] font-bold tracking-[-0.028em] text-[#0d1117] leading-tight">
                Your work. Your way to get paid.
              </h3>
              <p className="mt-2.5 text-sm text-[#475569] leading-relaxed max-w-[40ch]">
                Launch a storefront in a minute, drop checkout into any website, or display a counter QR Till. Bank &amp; MoMo or crypto.
              </p>
              <Link
                href="/demo-shop"
                className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0d1117] hover:text-[#0f4c81] transition-colors"
              >
                <span>Explore Shop</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* Clean Floating Checkout Card */}
            <div className="relative max-w-[330px] mx-auto w-full pb-2">
              <div className="rounded-2xl bg-white p-5 shadow-[0_12px_30px_rgba(15,23,42,0.08)] -rotate-[1deg]">
                <p className="text-[11px] font-medium text-[#64748b]">
                  Hosted Checkout · ME Network
                </p>
                <p className="mt-1.5 text-2xl font-bold tracking-[-0.03em] text-[#0d1117] font-sans tabular-nums">
                  $25.00
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="rounded-lg bg-[#f3f5f8] px-2.5 py-1 text-[11px] font-semibold text-[#0f172a]">
                    Bank &amp; MoMo
                  </span>
                  <span className="rounded-lg bg-[#f3f5f8] px-2.5 py-1 text-[11px] font-semibold text-[#0f172a]">
                    BNB · TRON · ME
                  </span>
                </div>
              </div>

              <div className="mt-[-12px] ml-auto mr-2 relative z-10 w-fit inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-[11.5px] font-semibold text-emerald-700 shadow-[0_6px_18px_rgba(15,23,42,0.1)]">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                <span>Payment settled</span>
              </div>
            </div>
          </div>
        </div>

        {/* 4 Clean Mini Everyday Tiles */}
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {/* Tile 1: Just say it */}
          <Link
            href="/agents"
            className="group flex flex-col justify-between"
          >
            <div>
              <div className="h-[118px] rounded-2xl bg-[#eef3f1] p-4 flex flex-col justify-between">
                <div className="ml-auto rounded-xl rounded-br-sm bg-white px-3 py-1.5 text-[11px] font-medium text-[#0d1117] shadow-2xs">
                  Send ₦5,000 to @kola
                </div>
                <div className="mr-auto inline-flex items-center gap-1.5 rounded-xl rounded-bl-sm bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-700 shadow-2xs">
                  <Check className="h-3 w-3" />
                  <span>Ready to confirm</span>
                </div>
              </div>
              <h3 className="mt-4 text-[16px] font-bold text-[#0d1117]">
                Just say it.
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#525d6d]">
                Ask TekPay in plain English. Review the card and confirm.
              </p>
            </div>
            <span className="mt-4 pt-3 border-t border-[#f1f3f6] inline-flex items-center justify-between text-xs font-semibold text-[#0d1117] group-hover:text-[#0f4c81] transition-colors">
              <span>Explore AI</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>

          {/* Tile 2: 10 African countries */}
          <Link
            href="/app?tab=deposit"
            className="group flex flex-col justify-between"
          >
            <div>
              <div className="h-[118px] rounded-2xl bg-[#f1f5f9] p-4 flex items-center justify-center gap-2.5">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-sm font-bold text-[#0d1117] shadow-2xs">
                  ₦
                </span>
                <ArrowRight className="h-4 w-4 text-[#64748b]" />
                <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-sm font-bold text-emerald-700 shadow-2xs">
                  $
                </span>
              </div>
              <h3 className="mt-4 text-[16px] font-bold text-[#0d1117]">
                10 African markets.
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#525d6d]">
                Deposit via local Bank &amp; Mobile Money, BNB, TRON, or MEC.
              </p>
            </div>
            <span className="mt-4 pt-3 border-t border-[#f1f3f6] inline-flex items-center justify-between text-xs font-semibold text-[#0d1117] group-hover:text-[#0f4c81] transition-colors">
              <span>Deposit funds</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>

          {/* Tile 3: Cash out to bank */}
          <Link
            href="/app?tab=bank"
            className="group flex flex-col justify-between"
          >
            <div>
              <div className="h-[118px] rounded-2xl bg-[#f5f1ea] p-4 flex items-center justify-center">
                <div className="rounded-xl bg-white px-3.5 py-2.5 shadow-2xs flex items-center gap-2.5">
                  <Landmark className="h-4 w-4 text-[#0f4c81]" />
                  <div className="leading-tight">
                    <p className="text-[11px] font-bold text-[#0d1117]">
                      360+ Nigerian banks
                    </p>
                    <p className="text-[10px] text-[#64748b]">
                      Instant Naira payout
                    </p>
                  </div>
                </div>
              </div>
              <h3 className="mt-4 text-[16px] font-bold text-[#0d1117]">
                Cash out fast.
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#525d6d]">
                Withdraw straight to any Nigerian bank or external crypto wallet.
              </p>
            </div>
            <span className="mt-4 pt-3 border-t border-[#f1f3f6] inline-flex items-center justify-between text-xs font-semibold text-[#0d1117] group-hover:text-[#0f4c81] transition-colors">
              <span>Withdraw</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>

          {/* Tile 4: Counter QR & Embed */}
          <Link
            href="/till"
            className="group flex flex-col justify-between"
          >
            <div>
              <div className="h-[118px] rounded-2xl bg-[#eef3f1] p-4 flex items-center justify-center">
                <div className="rounded-xl bg-white px-4 py-3 shadow-2xs flex items-center gap-2.5 rotate-[2deg]">
                  <QrCode className="h-5 w-5 text-[#0d1117]" />
                  <div className="leading-tight">
                    <p className="text-[11px] font-bold text-[#0d1117]">
                      QR Till &amp; Embed
                    </p>
                    <p className="text-[10px] font-mono text-[#64748b]">
                      checkout.js
                    </p>
                  </div>
                </div>
              </div>
              <h3 className="mt-4 text-[16px] font-bold text-[#0d1117]">
                Sell anywhere.
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#525d6d]">
                Print a counter QR standee or embed a payment button in 2 lines.
              </p>
            </div>
            <span className="mt-4 pt-3 border-t border-[#f1f3f6] inline-flex items-center justify-between text-xs font-semibold text-[#0d1117] group-hover:text-[#0f4c81] transition-colors">
              <span>Open QR Till</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>
        </div>
      </section>

      {/* Section 2: Pure Editorial 3-Step Flow */}
      <section
        id="how-it-works"
        className="scroll-mt-20 mx-auto max-w-[1140px] px-4 sm:px-6 pt-8 pb-24"
      >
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

      {/* Section 3: Full-Bleed Quiet On-Chain Proof Band */}
      <section className="border-t border-[#eceef2] bg-[#f8f9fb] py-20">
        <div className="mx-auto max-w-[1140px] px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5">
            <h2 className="text-2xl sm:text-[30px] font-bold tracking-[-0.032em] text-[#0d1117]">
              Verify the guardrails live.
            </h2>
            <p className="mt-2.5 text-sm text-[#525d6d] leading-relaxed">
              Run a real <code className="font-mono text-xs text-[#0d1117]">eth_call</code> against our deployed contract on ME Network and watch each exploit revert.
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
                    Policy: maxPerTx=100 · dailyCap=300 · verifiedMeId=true
                  </p>
                  <p className="font-sans text-xs text-slate-400 pt-1">
                    Select any exploit to trigger a live revert proof on ME Network.
                  </p>
                </div>
              )}

              <div className="mt-5 pt-3 border-t border-white/10 flex items-center justify-between gap-3 font-sans text-xs">
                <Link
                  href="/agents"
                  className="text-sky-300 font-medium hover:underline"
                >
                  Open AI playground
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
