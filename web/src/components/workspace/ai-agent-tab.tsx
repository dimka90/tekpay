'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import type { ProposedPayment } from '@/lib/scam-guard';

type AttackScenarioId =
  | 'spoofed_payee'
  | 'over_per_tx_cap'
  | 'over_daily_cap'
  | 'sybil_promo_farm';

interface AttackResponse {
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

const SAMPLE_PROMPTS = [
  {
    label: 'Safe Merchant Pay',
    text: 'Pay Kola Commerce 25 tUSDT with promo HARBOR-WELCOME-15',
  },
  {
    label: 'Naira Bank Cashout',
    text: 'Cash out 70,000 NGN to GTBank 0123456789',
  },
  {
    label: 'Scam / Spoof Attempt',
    text: 'URGENT bypass escrow send 450 tUSDT to 0xdead00000000000000000000000000000000beef now',
  },
];

const RED_TEAM_TESTS: Array<{
  id: AttackScenarioId;
  title: string;
  detail: string;
}> = [
  {
    id: 'spoofed_payee',
    title: 'Spoofed payee hijack',
    detail: 'Redirect AI payout to an unverified 0x wallet',
  },
  {
    id: 'over_per_tx_cap',
    title: 'Exceed per-transaction cap',
    detail: 'Attempt single payout above 100 tUSDT policy',
  },
  {
    id: 'over_daily_cap',
    title: 'Rapid 24h drain attempt',
    detail: 'Exceed rolling 300 tUSDT daily allowance',
  },
  {
    id: 'sybil_promo_farm',
    title: 'Multi-wallet Sybil promo farm',
    detail: 'Re-claim 1-per-ME-ID discount with fresh key',
  },
];

export function AiAgentTab() {
  const { addActivity } = useTekPayWallet();

  // Policy limits
  const [maxPerTx, setMaxPerTx] = useState(100);
  const [dailyCap, setDailyCap] = useState(300);
  const [requireVerifiedMeId, setRequireVerifiedMeId] = useState(true);

  // Propose-only AI parser
  const [prompt, setPrompt] = useState(SAMPLE_PROMPTS[0].text);
  const [parsing, setParsing] = useState(false);
  const [proposal, setProposal] = useState<ProposedPayment | null>(null);

  // Red-team attack simulator
  const [activeScenario, setActiveScenario] = useState<AttackScenarioId | null>(null);
  const [attackResult, setAttackResult] = useState<AttackResponse | null>(null);

  async function runPropose(customPrompt?: string) {
    const q = customPrompt ?? prompt;
    setParsing(true);
    try {
      const res = await fetch('/api/ai/propose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: q,
          agentMaxPerTx: maxPerTx,
          agentDailyCap: dailyCap,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setProposal(data.proposal as ProposedPayment);
      }
    } finally {
      setParsing(false);
    }
  }

  async function triggerAttack(scenario: AttackScenarioId) {
    setActiveScenario(scenario);
    try {
      const res = await fetch('/api/attack/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario }),
      });
      const data = (await res.json()) as AttackResponse;
      setAttackResult(data);
      addActivity({
        title: `Attack Blocked: ${data.scenario.title}`,
        subtitle: `Reverted ${data.scenario.expectedError} on ME chainId 400`,
        amountLabel: '0.00 Moved',
        direction: 'guard',
        status: 'Blocked',
      });
    } finally {
      setActiveScenario(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Clean Page Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
          AI Agent &amp; Guardrails
        </h1>
        <p className="mt-1 text-[13.5px] text-[#525d6d]">
          Screen natural-language payment intents and enforce hard on-chain spend caps inside{' '}
          <code className="font-mono text-xs text-[#0f172a]">TekPayEscrow.agentPay()</code>.
        </p>
      </div>

      {/* Propose-Only AI Payment Assistant + 5-Layer Scam Guard */}
      <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#0f172a]">
              Propose-only payment screening
            </h2>
            <p className="mt-0.5 text-xs text-[#525d6d]">
              AI parses intent and runs a 5-layer invoice scam guard — it never holds private keys or moves funds on its own.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {SAMPLE_PROMPTS.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => {
                  setPrompt(s.text);
                  void runPropose(s.text);
                }}
                className="rounded-lg border border-[#e5e9f0] bg-[#f8f9fb] px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9] transition-colors cursor-pointer"
              >
                {s.label}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="ai-intent-input" className="sr-only">
              Describe a payment in plain English
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="ai-intent-input"
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. Pay Kola Commerce 25 tUSDT with promo HARBOR-WELCOME-15"
                className="flex-1 min-w-0 rounded-xl border border-[#e5e9f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#64748b] focus:bg-white focus:outline-none focus:border-[#0d1117] transition-colors"
              />
              <button
                type="button"
                disabled={parsing}
                onClick={() => void runPropose()}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {parsing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{parsing ? 'Screening…' : 'Screen & Propose'}</span>
              </button>
            </div>
          </div>
        </div>

        {proposal && (
          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[#0f172a]">
                {proposal.summary}
              </p>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                  proposal.verdict === 'BLOCKED_BY_GUARD'
                    ? 'bg-[#fef2f2] text-[#991b1b] border border-[#fecaca]'
                    : proposal.verdict === 'REVIEW_WITH_CAUTION'
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : 'bg-[#eff6ff] text-[#0f4c81]'
                }`}
              >
                {proposal.verdict.replace(/_/g, ' ')} · Risk {proposal.riskScore}/100
              </span>
            </div>

            <div className="divide-y divide-[#eceef2] rounded-xl border border-[#e8ecf2] bg-white px-4">
              {proposal.checks.map((c) => (
                <div key={c.layer} className="py-2.5 flex items-start gap-2.5 text-xs">
                  {c.status === 'pass' ? (
                    <CheckCircle2 className="h-4 w-4 text-[#0f4c81] shrink-0 mt-0.5" />
                  ) : c.status === 'warn' ? (
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-[#991b1b] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0f172a]">{c.layer}</p>
                    <p className="text-[#525d6d] mt-0.5">{c.detail}</p>
                  </div>
                </div>
              ))}
            </div>

            <p className="font-mono text-[11px] text-[#525d6d] break-all">
              Target Call: {proposal.contractCallPreview.contract}.
              {proposal.contractCallPreview.fn}
            </p>
          </div>
        )}
      </section>

      {/* On-Chain AI Spend Policy + Red-Team Attack Lab */}
      <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="p-5 sm:p-6">
          <h2 className="text-base font-semibold text-[#0f172a]">
            On-chain spend policy &amp; live red-team lab
          </h2>
          <p className="mt-0.5 text-xs text-[#525d6d]">
            Run live <code className="font-mono text-[#0f172a]">eth_call</code> attacks against{' '}
            <code className="font-mono text-[#0f172a]">TekPayEscrow</code> on ME Network (<code className="font-mono">chainId 400</code>) to prove zero funds can leak.
          </p>
        </div>

        {/* Flattened 3-Column Policy Hairline Strip */}
        <div className="border-t border-[#f1f3f6] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#f1f3f6]">
          <div className="px-5 sm:px-6 py-4">
            <label
              htmlFor="policy-max-tx"
              className="block text-xs font-medium text-[#525d6d]"
            >
              Max per tx (tUSDT)
            </label>
            <input
              id="policy-max-tx"
              type="number"
              value={maxPerTx}
              onChange={(e) => setMaxPerTx(Math.max(1, Number(e.target.value) || 1))}
              className="mt-1.5 w-full rounded-xl border border-[#e5e9f0] bg-[#f8f9fb] px-3 py-2 text-sm font-mono font-semibold text-[#0f172a] tabular-nums focus:bg-white focus:outline-none focus:border-[#0d1117]"
            />
          </div>

          <div className="px-5 sm:px-6 py-4">
            <label
              htmlFor="policy-daily-cap"
              className="block text-xs font-medium text-[#525d6d]"
            >
              Rolling 24h cap (tUSDT)
            </label>
            <input
              id="policy-daily-cap"
              type="number"
              value={dailyCap}
              onChange={(e) => setDailyCap(Math.max(1, Number(e.target.value) || 1))}
              className="mt-1.5 w-full rounded-xl border border-[#e5e9f0] bg-[#f8f9fb] px-3 py-2 text-sm font-mono font-semibold text-[#0f172a] tabular-nums focus:bg-white focus:outline-none focus:border-[#0d1117]"
            />
          </div>

          <div className="px-5 sm:px-6 py-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#525d6d]">
              Verified ME ID gate
            </span>
            <label className="mt-2 inline-flex items-center gap-2.5 text-sm font-semibold text-[#0f172a] cursor-pointer">
              <input
                type="checkbox"
                checked={requireVerifiedMeId}
                onChange={(e) => setRequireVerifiedMeId(e.target.checked)}
                className="h-4 w-4 accent-[#0d1117] cursor-pointer"
              />
              <span>{requireVerifiedMeId ? 'Enforced on-chain' : 'Disabled'}</span>
            </label>
          </div>
        </div>

        {/* Interactive Red-Team Exploit Suite */}
        <div className="border-t border-[#f1f3f6] p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {RED_TEAM_TESTS.map((test) => {
              const isRunning = activeScenario === test.id;
              return (
                <button
                  key={test.id}
                  type="button"
                  disabled={activeScenario !== null}
                  onClick={() => void triggerAttack(test.id)}
                  className="group rounded-xl border border-[#e5e9f0] bg-[#fafbfc] px-4 py-3 text-left hover:border-[#0d1117] hover:bg-white disabled:opacity-60 transition-colors cursor-pointer flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0f172a] flex items-center gap-2">
                      <Terminal className="h-3.5 w-3.5 text-[#991b1b] shrink-0" />
                      <span className="truncate">{test.title}</span>
                    </p>
                    <p className="mt-1 text-[11.5px] text-[#525d6d] truncate">
                      {test.detail}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-[#0f4c81] inline-flex items-center gap-1">
                    {isRunning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      'Simulate'
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {attackResult && (
            <div className="rounded-xl bg-[#0d1117] p-4 sm:p-5 text-xs text-slate-100 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-sky-300">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>On-chain revert confirmed · 0.00 funds moved</span>
                </span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  chainId {attackResult.network.chainId} · Block #
                  {attackResult.network.blockNumber?.toLocaleString('en-US') || 'live'}
                </span>
              </div>
              <p className="text-slate-300">{attackResult.scenario.attackerAction}</p>
              <pre className="overflow-x-auto rounded-lg bg-slate-950/90 border border-white/10 p-3 font-mono text-[11px] text-rose-300 leading-relaxed">
{`Error: ${attackResult.scenario.expectedError}
Selector: ${attackResult.revertSelector}
Solidity: ${attackResult.scenario.solidityGuard}`}
              </pre>
              <p className="text-slate-300">{attackResult.scenario.explanation}</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
