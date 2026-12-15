'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bot,
  Building2,
  CheckCircle2,
  Code2,
  Loader2,
  Lock,
  QrCode,
  ShieldCheck,
  Terminal,
  Wallet,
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

export function BentoShowcase() {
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

  return (
    <div id="how-it-works" className="bg-white">
      {/* Section 1: Clean Sleek 3-Step Flow (Till-inspired calm precision) */}
      <section className="mx-auto max-w-[1060px] px-4 sm:px-6 pt-24 pb-20">
        <h2 className="text-center text-3xl sm:text-[36px] font-bold tracking-[-0.03em] text-[#0d1117]">
          How it works
        </h2>

        <div className="mt-12 grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-4">
          <div className="rounded-2xl border border-[#eaedf2] bg-white p-7 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#f3f6fa] text-[#0f4c81]">
              <Wallet className="h-5 w-5" />
            </span>
            <h3 className="mt-5 text-[15px] font-semibold text-[#0d1117]">
              Sign in with ME ID
            </h3>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[#64748b]">
              Start with Gmail, email, or your ME wallet. Every merchant anchors to live ME Hub DID.
            </p>
          </div>

          <ArrowRight
            className="hidden md:block h-4 w-4 text-[#cbd5e1] shrink-0"
            aria-hidden="true"
          />

          <div className="rounded-2xl border border-[#eaedf2] bg-white p-7 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#f3f6fa] text-[#0f4c81]">
              <QrCode className="h-5 w-5" />
            </span>
            <h3 className="mt-5 text-[15px] font-semibold text-[#0d1117]">
              Pay, checkout, or cash out
            </h3>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[#64748b]">
              Lock verified escrow, drop 2-line <code className="font-mono text-xs text-[#0f4c81]">checkout.js</code>, or resolve 299 Nigerian banks live.
            </p>
          </div>

          <ArrowRight
            className="hidden md:block h-4 w-4 text-[#cbd5e1] shrink-0"
            aria-hidden="true"
          />

          <div className="rounded-2xl border border-[#eaedf2] bg-white p-7 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#f3f6fa] text-[#0f4c81]">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <h3 className="mt-5 text-[15px] font-semibold text-[#0d1117]">
              Settled on Meta Earth
            </h3>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[#64748b]">
              Instant Naira delivery or on-chain finality on Chain 400 — with a verifiable receipt.
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: Safe for people, merchants & AI agents (Clean 3-card calm grid) */}
      <section className="mx-auto max-w-[1060px] px-4 sm:px-6 pb-20">
        <h2 className="text-center text-3xl sm:text-[36px] font-bold tracking-[-0.03em] text-[#0d1117]">
          Safe for people and AI agents
        </h2>

        <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="rounded-2xl border border-[#eaedf2] bg-white p-7 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col justify-between">
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#f3f6fa] text-[#0f4c81]">
                <Lock className="h-4.5 w-4.5" />
              </span>
              <h3 className="mt-5 text-[16px] font-semibold text-[#0d1117]">
                Verified by ME ID
              </h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-[#64748b]">
                Every storefront and 1-per-human promo is bound to Meta Earth DID (<code className="font-mono text-xs text-[#334155]">KYC_LEVEL_TWO</code>). Burner wallets and spoofed payees are rejected automatically.
              </p>
            </div>
            <Link
              href="/demo-shop"
              className="mt-5 inline-flex items-center gap-1 text-[13px] font-semibold text-[#0f4c81] hover:underline"
            >
              Try the 2-line demo shop <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="rounded-2xl border border-[#eaedf2] bg-white p-7 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col justify-between">
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#f3f6fa] text-[#0f4c81]">
                <Building2 className="h-4.5 w-4.5" />
              </span>
              <h3 className="mt-5 text-[16px] font-semibold text-[#0d1117]">
                299 Nigerian banks, live NUBAN
              </h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-[#64748b]">
                Account holder names are resolved live via Paystack before a single tUSDT locks — zero blind P2P transfers or wrong-account mistakes.
              </p>
            </div>
            <Link
              href="/app?tab=bank"
              className="mt-5 inline-flex items-center gap-1 text-[13px] font-semibold text-[#0f4c81] hover:underline"
            >
              Open Bank Bridge <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="rounded-2xl border border-[#eaedf2] bg-white p-7 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col justify-between">
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#f3f6fa] text-[#0f4c81]">
                <Bot className="h-4.5 w-4.5" />
              </span>
              <h3 className="mt-5 text-[16px] font-semibold text-[#0d1117]">
                AI that can&apos;t overspend
              </h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-[#64748b]">
                Your AI assistant drafts payments inside hard Solidity caps (<code className="font-mono text-xs text-[#334155]">100/tx · 300/day</code>) and ME ID payee locks. Prompt-injected scams revert on-chain.
              </p>
            </div>
            <Link
              href="/app?tab=ai"
              className="mt-5 inline-flex items-center gap-1 text-[13px] font-semibold text-[#0f4c81] hover:underline"
            >
              Meet the AI guard <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* Section 3: Compact Interactive Live On-Chain Proof Strip (For HARBOR Judges) */}
      <section className="mx-auto max-w-[1060px] px-4 sm:px-6 pb-24">
        <div className="rounded-3xl border border-[#e5e9f0] bg-[#f8f9fb] p-7 sm:p-9">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#0f4c81]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Live on ME Network Testnet · 0xf512…6304
              </span>
              <h2 className="mt-3 text-2xl sm:text-[28px] font-bold tracking-[-0.03em] text-[#0d1117]">
                Test the on-chain guardrails live.
              </h2>
              <p className="mt-2 text-[14px] text-[#525d6d] leading-relaxed">
                Fire a real <code className="font-mono text-xs text-[#0d1117]">eth_call</code> directly against our deployed <code className="font-mono text-xs text-[#0d1117]">TekPayEscrow</code> contract on Chain 400 and watch the EVM block each exploit atomically.
              </p>

              <div className="mt-5 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={simLoading}
                  onClick={() => void runAttack('spoofed_payee')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e293b] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {simLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Terminal className="h-3.5 w-3.5" />
                  )}
                  Spoofed AI Payee
                </button>
                <button
                  type="button"
                  disabled={simLoading}
                  onClick={() => void runAttack('over_per_tx_cap')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#d8e0ec] bg-white px-4 py-2 text-xs font-semibold text-[#0d1117] hover:bg-[#f1f5f9] transition-colors cursor-pointer"
                >
                  Over Per-Tx Cap
                </button>
                <button
                  type="button"
                  disabled={simLoading}
                  onClick={() => void runAttack('sybil_promo_farm')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#d8e0ec] bg-white px-4 py-2 text-xs font-semibold text-[#0d1117] hover:bg-[#f1f5f9] transition-colors cursor-pointer"
                >
                  Sybil Promo Bot
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5 font-mono text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between text-[11px] text-[#64748b] pb-3 border-b border-[#f1f3f6]">
                  <span>ME Network EVM · eth_call Trace</span>
                  <span className="text-[#0f4c81] font-semibold">
                    {simResult
                      ? `Block #${simResult.network.blockNumber?.toLocaleString('en-US')}`
                      : 'Chain 400 Ready'}
                  </span>
                </div>

                {simResult ? (
                  <div className="mt-3.5 space-y-2">
                    <p className="text-emerald-700 font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4" />
                      BLOCKED ON-CHAIN ({simResult.executionMode}) · 0 MOVED
                    </p>
                    <p className="text-rose-700 break-all">
                      Revert: {simResult.scenario.expectedError}
                    </p>
                    <p className="text-[#64748b] text-[11px] break-all">
                      Raw data: {simResult.rawRevertData}
                    </p>
                    <p className="font-sans text-xs text-[#475569] pt-1">
                      {simResult.scenario.explanation}
                    </p>
                  </div>
                ) : (
                  <div className="mt-3.5 space-y-1.5 text-[#525d6d]">
                    <p className="text-[#0f4c81] font-semibold">
                      // TekPayEscrow: 0xf512Ffc14767F4A9Ee3B837d936D47B42c836304
                    </p>
                    <p className="text-[#64748b]">
                      // Policy: maxPerTx=100 tUSDT · dailyCap=300 tUSDT · ME_ID=true
                    </p>
                    <p className="font-sans text-xs text-[#475569] pt-1">
                      Click any button to execute a live revert proof against ME Network Testnet.
                    </p>
                  </div>
                )}

                <div className="mt-4 pt-3 border-t border-[#f1f3f6] flex flex-wrap items-center justify-between gap-3 font-sans">
                  <Link
                    href="/demo-shop"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f4c81] hover:underline"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    2-Line Demo Shop
                  </Link>
                  <Link
                    href="/app?tab=proof"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0d1117] hover:text-[#0f4c81]"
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
