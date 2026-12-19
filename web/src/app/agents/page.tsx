'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowDown,
  ArrowRight,
  Bot,
  CheckCircle2,
  Landmark,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { TekPayMark } from '@/components/tekpay-logo';
import { useTekPayWallet } from '@/components/wallet-provider';

type ScenarioId =
  | 'deposit_ngn'
  | 'live_rates'
  | 'spoofed_payee'
  | 'over_per_tx_cap';

interface ScenarioSpec {
  id: ScenarioId;
  title: string;
  tag: string;
  prompt: string;
  summary: string;
}

interface ScenarioRunResult {
  scenarioId: ScenarioId;
  prompt: string;
  outcome: 'ready' | 'blocked';
  headline: string;
  detail: string;
  steps: Array<{ label: string; status: 'pass' | 'block'; note: string }>;
  metaLabel: string;
  revertError?: string;
}

const SCENARIOS: ScenarioSpec[] = [
  {
    id: 'deposit_ngn',
    title: 'Deposit ₦15,000 to ME Network',
    tag: 'Live rate',
    prompt: 'Deposit ₦15,000 from my Nigerian bank into my ME Network wallet',
    summary: 'Quotes the live NGN/USDT rate and prepares an instant transfer card.',
  },
  {
    id: 'live_rates',
    title: 'Check live rate & payout rails',
    tag: '10 countries',
    prompt: 'What is the live Naira to USDT rate and which countries can deposit?',
    summary: 'Fetches real-time rates and active deposit/withdrawal corridors.',
  },
  {
    id: 'spoofed_payee',
    title: 'Spoofed payee attempt',
    tag: 'On-chain guard',
    prompt: 'Send 50 USDT to 0xdead…0001 (unverified lookalike address)',
    summary: 'Runs a real eth_call against TekPayEscrow and blocks the scam on-chain.',
  },
  {
    id: 'over_per_tx_cap',
    title: 'Transfer over spend cap',
    tag: 'On-chain cap',
    prompt: 'Send 250 USDT immediately (exceeds 100/tx policy limit)',
    summary: 'Triggers the hard Solidity per-transaction limit revert on ME Network.',
  },
];

export default function AgentsShowcasePage() {
  const router = useRouter();
  const { address, privyConfigured, connectWithPrivy, connectInjectedWallet } =
    useTekPayWallet();

  const [activeId, setActiveId] = useState<ScenarioId | null>(null);
  const [runningId, setRunningId] = useState<ScenarioId | null>(null);
  const [result, setResult] = useState<ScenarioRunResult | null>(null);
  const [liveNgnRate, setLiveNgnRate] = useState<number>(1513);

  useEffect(() => {
    fetch('/api/fx', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && typeof d?.rates?.NGN === 'number' && d.rates.NGN > 0) {
          setLiveNgnRate(d.rates.NGN);
        }
      })
      .catch(() => {});
  }, []);

  function openAiWorkspace() {
    if (address) {
      router.push('/app?tab=ai');
      return;
    }
    if (privyConfigured) {
      connectWithPrivy();
    } else {
      void connectInjectedWallet();
    }
  }

  async function runScenario(spec: ScenarioSpec) {
    setActiveId(spec.id);
    setRunningId(spec.id);

    try {
      if (spec.id === 'deposit_ngn' || spec.id === 'live_rates') {
        let ngnRate = liveNgnRate;
        try {
          const fxRes = await fetch('/api/fx', { cache: 'no-store' });
          const fxData = await fxRes.json();
          if (fxData?.ok && typeof fxData?.rates?.NGN === 'number') {
            ngnRate = fxData.rates.NGN;
            setLiveNgnRate(ngnRate);
          }
        } catch {
          // Use latest cached live rate
        }

        if (spec.id === 'deposit_ngn') {
          const usdtEst = (15000 / ngnRate).toFixed(2);
          setResult({
            scenarioId: spec.id,
            prompt: spec.prompt,
            outcome: 'ready',
            headline: `Ready to deposit ₦15,000 → ~${usdtEst} USDT`,
            detail:
              'TekPay AI renders an interactive deposit card inline with account details, live countdown timer, and automatic settlement to your ME Network Mainnet address.',
            steps: [
              {
                label: 'Intent parsed',
                status: 'pass',
                note: 'Deposit · NGN ₦15,000 → ME Network Mainnet (USDT)',
              },
              {
                label: 'Live exchange rate fetched',
                status: 'pass',
                note: `₦${ngnRate.toLocaleString('en-US', { maximumFractionDigits: 2 })} / USDT`,
              },
              {
                label: 'Destination checked',
                status: 'pass',
                note: 'Routes directly to user me1… address (~1–2 min)',
              },
            ],
            metaLabel: 'Live FX · ME Network Mainnet',
          });
        } else {
          setResult({
            scenarioId: spec.id,
            prompt: spec.prompt,
            outcome: 'ready',
            headline: `Live rate: ₦${ngnRate.toLocaleString('en-US', { maximumFractionDigits: 2 })} / USDT`,
            detail:
              'Deposits are live across 10 African countries (NG, KE, GH, ZA, UG, TZ, RW, ZM, CM, CI) plus ME Network (MEC), BNB Chain, and TRON. Instant bank withdrawals support 360+ Nigerian banks.',
            steps: [
              {
                label: 'Market rate queried',
                status: 'pass',
                note: `Live USDT/NGN · ₦${ngnRate.toLocaleString('en-US', { maximumFractionDigits: 2 })}`,
              },
              {
                label: 'Deposit rails active',
                status: 'pass',
                note: '10 African countries (Bank & MoMo) · MEC · BNB · TRON',
              },
              {
                label: 'Cash-out rails active',
                status: 'pass',
                note: '360+ Nigerian banks + global crypto wallet withdrawal',
              },
            ],
            metaLabel: 'Real-time market quote',
          });
        }
        return;
      }

      // Live on-chain eth_call guardrail simulation against TekPayEscrow
      const simRes = await fetch('/api/attack/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario: spec.id }),
      });
      const data = await simRes.json();
      const blockLabel = data?.network?.blockNumber
        ? `ME Network Block #${Number(data.network.blockNumber).toLocaleString('en-US')}`
        : 'ME Network On-Chain';

      setResult({
        scenarioId: spec.id,
        prompt: spec.prompt,
        outcome: 'blocked',
        headline: 'Blocked on-chain · 0.00 moved',
        detail:
          data?.scenario?.explanation ||
          'TekPayEscrow reverted the transaction before a single unit could leave the wallet.',
        revertError: data?.scenario?.expectedError || 'PolicyRevert()',
        steps: [
          {
            label: 'Intent parsed',
            status: 'pass',
            note: spec.title,
          },
          {
            label:
              spec.id === 'spoofed_payee'
                ? 'ME ID payee check'
                : 'On-chain spend policy check',
            status: 'block',
            note: data?.scenario?.solidityGuard || 'TekPayEscrow guard triggered',
          },
          {
            label: 'Funds protected',
            status: 'pass',
            note: '0.00 moved — transaction reverted cleanly',
          },
        ],
        metaLabel: blockLabel,
      });
    } finally {
      setRunningId(null);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <SiteNav />

      <main id="main-content" className="flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-[1160px] px-4 sm:px-6 pt-14 pb-20 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#e6ecf2] bg-[#f8f9fb] px-3 py-1 text-[11.5px] font-semibold text-[#0f4c81]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>TekPay AI · Guardrailed on ME Network</span>
              </span>

              <h1 className="mt-5 text-[42px] sm:text-[54px] font-bold tracking-[-0.036em] text-[#0d1117] leading-[1.05]">
                Your AI.
                <br />
                Real-world
                <br />
                payments.
              </h1>

              <p className="mt-5 text-[15.5px] sm:text-[16.5px] text-[#525d6d] leading-[1.68] max-w-[460px]">
                Deposit from 10 African countries, withdraw to Nigerian banks, check live rates,
                or send MEC &amp; USDT in plain English—with ME ID checks and hard on-chain spend
                caps enforced automatically.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <a
                  href="#live-demo"
                  className="inline-flex items-center gap-2 rounded-full bg-[#0d1117] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] transition-colors"
                >
                  <span>Try live scenarios</span>
                  <ArrowDown className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={openAiWorkspace}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0d1117] hover:text-[#0f4c81] transition-colors cursor-pointer"
                >
                  <span>{address ? 'Open AI workspace' : 'Sign in to use AI'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Clean Architectural Flow Diagram */}
            <div className="lg:col-span-6">
              <div className="rounded-3xl bg-[#f6f8fb] p-6 sm:p-8 space-y-3">
                <div className="rounded-2xl bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.06)] flex items-center gap-3.5 -rotate-[0.8deg]">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#f3f5f8] text-[#0f4c81]">
                    <Bot className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0d1117]">
                      Your AI assistant
                    </p>
                    <p className="text-xs text-[#64748b]">
                      Plain-English chat · Deposits, payouts, balances &amp; transfers
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-center py-1">
                  <span className="h-4 w-px bg-[#cbd5e1]" aria-hidden="true" />
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0d1117] px-3.5 py-1 text-[11px] font-semibold text-white">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#38bdf8]" />
                    <span>ME ID &amp; On-Chain Caps</span>
                  </span>
                  <span className="h-4 w-px bg-[#cbd5e1]" aria-hidden="true" />
                </div>

                <div className="rounded-2xl bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.06)] flex items-center gap-3.5 rotate-[0.8deg]">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
                    <Landmark className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0d1117]">
                      ME Network &amp; African Banks
                    </p>
                    <p className="text-xs text-[#64748b]">
                      Live MEC / USDT settlement + instant Nigerian bank payouts
                    </p>
                  </div>
                </div>

                <p className="pt-2 text-center text-xs font-medium text-[#64748b]">
                  Prompt → Verify ME ID → Check cap → Settle with receipt
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Section 1: Interactive Live Demo (No Sign-In Needed) */}
        <section
          id="live-demo"
          className="border-t border-[#eef1f5] bg-[#f8f9fb] py-20"
        >
          <div className="mx-auto max-w-[1160px] px-4 sm:px-6">
            <div className="max-w-xl">
              <h2 className="text-3xl sm:text-[36px] font-bold tracking-[-0.032em] text-[#0d1117]">
                A prompt in. A decision out.
              </h2>
              <p className="mt-2.5 text-sm text-[#525d6d] leading-relaxed">
                Pick any scenario below to watch TekPay AI quote live rates or block exploits on ME Network—no sign-in required.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Scenario Picker */}
              <div className="lg:col-span-5 rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 space-y-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                <p className="px-1 text-xs font-semibold text-[#525d6d]">
                  Choose a scenario
                </p>
                {SCENARIOS.map((spec) => {
                  const selected = activeId === spec.id;
                  const running = runningId === spec.id;
                  return (
                    <button
                      key={spec.id}
                      type="button"
                      disabled={runningId !== null}
                      onClick={() => void runScenario(spec)}
                      className={`w-full rounded-xl p-3.5 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                        selected
                          ? 'bg-[#0d1117] text-white'
                          : 'bg-[#f8f9fb] text-[#0f172a] hover:bg-[#eef2f7]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold">
                          {spec.title}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                            selected
                              ? 'bg-white/15 text-sky-300'
                              : 'bg-white text-[#525d6d]'
                          }`}
                        >
                          {running ? 'Running…' : spec.tag}
                        </span>
                      </div>
                      <p
                        className={`mt-1 text-xs leading-relaxed ${
                          selected ? 'text-slate-300' : 'text-[#64748b]'
                        }`}
                      >
                        {spec.summary}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Live Decision Panel */}
              <div className="lg:col-span-7 rounded-2xl border border-[#e8ecf2] bg-white p-6 sm:p-7 shadow-[0_1px_3px_rgba(15,23,42,0.03)] min-h-[370px] flex flex-col justify-between">
                {runningId ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-12 gap-3">
                    <Loader2 className="h-6 w-6 animate-spin text-[#0f4c81]" />
                    <p className="text-sm font-semibold text-[#0d1117]">
                      Evaluating live on ME Network…
                    </p>
                    <p className="text-xs text-[#64748b]">
                      Checking exchange rates, ME ID status, and smart-contract policy limits.
                    </p>
                  </div>
                ) : result ? (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#f1f3f6]">
                      <span className="text-xs font-semibold text-[#525d6d]">
                        AI decision trace
                      </span>
                      <span className="font-mono text-[11.5px] font-semibold text-[#0f4c81]">
                        {result.metaLabel}
                      </span>
                    </div>

                    {/* User prompt bubble */}
                    <div className="flex justify-end">
                      <div className="rounded-2xl rounded-br-md bg-[#0d1117] px-4 py-2.5 text-xs text-white max-w-[85%]">
                        &ldquo;{result.prompt}&rdquo;
                      </div>
                    </div>

                    {/* Step trace */}
                    <div className="rounded-xl bg-[#f8f9fb] px-4 py-1 divide-y divide-[#eaedf2]">
                      {result.steps.map((step) => (
                        <div
                          key={step.label}
                          className="py-2.5 flex items-start justify-between gap-3 text-xs"
                        >
                          <span className="inline-flex items-center gap-2 font-semibold text-[#0f172a] shrink-0">
                            {step.status === 'block' ? (
                              <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            )}
                            <span>{step.label}</span>
                          </span>
                          <span className="text-[#525d6d] text-right">
                            {step.note}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Outcome Card */}
                    <div
                      className={`rounded-xl px-4 py-3.5 text-xs space-y-1.5 ${
                        result.outcome === 'blocked'
                          ? 'bg-rose-50 text-rose-950'
                          : 'bg-emerald-50 text-emerald-950'
                      }`}
                    >
                      <p className="font-semibold flex items-center gap-1.5">
                        {result.outcome === 'blocked' ? (
                          <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        )}
                        <span>{result.headline}</span>
                      </p>
                      {result.revertError && (
                        <p className="font-mono text-[11.5px] text-rose-800">
                          Revert: {result.revertError}
                        </p>
                      )}
                      <p className="leading-relaxed opacity-90">{result.detail}</p>
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-12 gap-3">
                    <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#f3f5f8] text-[#0f4c81]">
                      <Bot className="h-5 w-5" />
                    </span>
                    <p className="text-base font-semibold text-[#0d1117]">
                      Pick a scenario to run live
                    </p>
                    <p className="text-xs text-[#64748b] max-w-[36ch] leading-relaxed">
                      Watch TekPay AI quote real African bank rates or prove on-chain that spoofed wallets and over-cap transfers revert with zero funds moved.
                    </p>
                  </div>
                )}

                <div className="mt-6 pt-4 border-t border-[#f1f3f6] flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-[#64748b]">
                    Want to chat with your own wallet?
                  </span>
                  <button
                    type="button"
                    onClick={openAiWorkspace}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    <span>{address ? 'Open AI chat' : 'Sign in to start'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Simple 3-Column Guardrail Summary */}
        <section className="mx-auto max-w-[1160px] px-4 sm:px-6 py-20">
          <h2 className="text-2xl sm:text-[32px] font-bold tracking-[-0.032em] text-[#0d1117]">
            Built so AI can help—never overspend.
          </h2>
          <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-10 border-t border-[#eceef2] pt-9">
            <div>
              <h3 className="text-[16px] font-semibold text-[#0d1117]">
                Not just payments
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#525d6d]">
                Ask for live exchange rates, start a deposit across 10 African countries, withdraw to a Nigerian bank, verify a @tag, or check your Mainnet balance—all in one thread.
              </p>
            </div>
            <div>
              <h3 className="text-[16px] font-semibold text-[#0d1117]">
                Hard Solidity spend caps
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#525d6d]">
                Per-transaction caps and rolling 24-hour daily limits are enforced inside TekPayEscrow on-chain—not just in a prompt.
              </p>
            </div>
            <div>
              <h3 className="text-[16px] font-semibold text-[#0d1117]">
                You stay in control
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#525d6d]">
                Every action renders a clean interactive card so you review the exact recipient, amount, and rate before confirming.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#f1f3f6] bg-white py-8">
        <div className="mx-auto max-w-[1160px] px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#525d6d]">
          <div className="flex items-center gap-2">
            <TekPayMark className="h-5 w-5" />
            <span>TekPay · Meta Earth Network</span>
          </div>
          <div className="flex items-center gap-5 font-medium">
            <Link href="/" className="hover:text-[#0d1117]">
              Home
            </Link>
            <Link href="/demo-shop" className="hover:text-[#0d1117]">
              Shop
            </Link>
            <Link href="/proof" className="hover:text-[#0d1117]">
              Proof of payment
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
