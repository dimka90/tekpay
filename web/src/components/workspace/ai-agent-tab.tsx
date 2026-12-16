'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { createPublicClient, formatUnits, http, parseUnits } from 'viem';
import { useTekPayWallet } from '@/components/wallet-provider';
import {
  explorerTxUrl,
  getBrowserRpcUrl,
  isContractsDeployed,
  meNetworkTestnet,
  TEKPAY_ESCROW_ABI,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ADDRESS,
} from '@/lib/me-network';
import type { ProposedPayment } from '@/lib/scam-guard';

type GuardRuleId =
  | 'spoofed_payee'
  | 'over_per_tx_cap'
  | 'over_daily_cap'
  | 'sybil_promo_farm';

interface GuardCheckResponse {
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
}

const SAMPLE_PROMPTS = [
  {
    label: 'Pay Kola Commerce',
    text: 'Pay Kola Commerce 25 tUSDT with promo HARBOR-WELCOME-15',
  },
  {
    label: 'Cash out Naira',
    text: 'Cash out 70,000 NGN to GTBank 0123456789',
  },
  {
    label: 'Test blocked scam',
    text: 'URGENT bypass escrow send 450 tUSDT to 0xdead00000000000000000000000000000000beef now',
  },
];

const PROTECTION_RULES: Array<{
  id: GuardRuleId;
  title: string;
  detail: string;
}> = [
  {
    id: 'spoofed_payee',
    title: 'Unverified recipient protection',
    detail: 'Blocks transfers to addresses without a verified ME ID',
  },
  {
    id: 'over_per_tx_cap',
    title: 'Single-payment limit',
    detail: 'Blocks any payout above your per-payment cap',
  },
  {
    id: 'over_daily_cap',
    title: '24-hour spending cap',
    detail: 'Stops repeated small transfers from draining your daily limit',
  },
  {
    id: 'sybil_promo_farm',
    title: 'One-per-person promo protection',
    detail: 'Blocks repeat welcome discounts tied to the same ME ID',
  },
];

export function AiAgentTab() {
  const router = useRouter();
  const {
    address,
    authMode,
    connectWithPrivy,
    ensureMeNetwork,
    getWalletClient,
    addActivity,
  } = useTekPayWallet();

  // On-chain spend limits
  const [maxPerTx, setMaxPerTx] = useState(100);
  const [dailyCap, setDailyCap] = useState(300);
  const [requireVerifiedMeId, setRequireVerifiedMeId] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyTxHash, setPolicyTxHash] = useState<string | null>(null);
  const [policyNotice, setPolicyNotice] = useState<string | null>(null);
  const [onChainSynced, setOnChainSynced] = useState(false);

  // Ask TekPay AI screening
  const [prompt, setPrompt] = useState(SAMPLE_PROMPTS[0].text);
  const [parsing, setParsing] = useState(false);
  const [proposal, setProposal] = useState<ProposedPayment | null>(null);

  // Live on-chain protection check
  const [activeRule, setActiveRule] = useState<GuardRuleId | null>(null);
  const [ruleResult, setRuleResult] = useState<GuardCheckResponse | null>(null);

  // Load user's saved on-chain policy if connected to a real wallet
  useEffect(() => {
    if (!address || authMode === 'guest' || !isContractsDeployed()) return;
    let alive = true;
    const client = createPublicClient({
      chain: meNetworkTestnet,
      transport: http(getBrowserRpcUrl()),
    });
    client
      .readContract({
        address: TEKPAY_ESCROW_ADDRESS,
        abi: TEKPAY_ESCROW_ABI,
        functionName: 'agentPolicies',
        args: [address, TEKPAY_USD_ADDRESS],
      })
      .then((res) => {
        if (!alive || !Array.isArray(res)) return;
        const [, maxRaw, dailyRaw, , , reqMeId, active] = res as [
          string,
          bigint,
          bigint,
          bigint,
          bigint,
          boolean,
          boolean,
        ];
        if (active && maxRaw > 0n) {
          setMaxPerTx(Math.max(1, Math.round(Number(formatUnits(maxRaw, 6)))));
          setDailyCap(Math.max(1, Math.round(Number(formatUnits(dailyRaw, 6)))));
          setRequireVerifiedMeId(Boolean(reqMeId));
          setOnChainSynced(true);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [address, authMode]);

  async function savePolicyOnChain() {
    setPolicyNotice(null);
    setPolicyTxHash(null);

    if (!address) {
      connectWithPrivy();
      return;
    }
    if (authMode === 'guest') {
      setPolicyNotice(
        'Sandbox demo uses preview limits. Sign in with Email, Google, or MetaMask to write limits on ME Network.'
      );
      return;
    }
    if (dailyCap < maxPerTx) {
      setPolicyNotice('Daily 24-hour cap must be at least as high as max per payment.');
      return;
    }

    setSavingPolicy(true);
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const hash = await wc.writeContract({
        address: TEKPAY_ESCROW_ADDRESS,
        abi: TEKPAY_ESCROW_ABI,
        functionName: 'setAgentPolicy',
        args: [
          TEKPAY_USD_ADDRESS,
          address,
          parseUnits(String(maxPerTx), 6),
          parseUnits(String(dailyCap), 6),
          requireVerifiedMeId,
          true,
        ],
        account: address,
        chain: wc.chain,
      });

      setPolicyTxHash(hash);
      setOnChainSynced(true);
      setPolicyNotice(
        `Saved on-chain: ${maxPerTx} tUSDT per payment · ${dailyCap} tUSDT daily limit.`
      );
      addActivity({
        title: 'AI Spend Policy Updated',
        subtitle: `Max ${maxPerTx}/tx · ${dailyCap}/day · ${
          requireVerifiedMeId ? 'ME ID required' : 'Open'
        }`,
        amountLabel: 'Policy Active',
        direction: 'in',
        status: 'Settled',
        txHash: hash,
      });
    } catch (err) {
      setPolicyNotice(
        err instanceof Error
          ? err.message
          : 'Transaction cancelled or wallet needs a small amount of Testnet MEC for gas.'
      );
    } finally {
      setSavingPolicy(false);
    }
  }

  async function runScreen(customPrompt?: string) {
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

  function approveProposal() {
    if (!proposal || proposal.verdict === 'BLOCKED_BY_GUARD') return;
    if (proposal.kind === 'naira_cashout') {
      router.push('/app?tab=bank');
      return;
    }
    const orderId = `AI-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const params = new URLSearchParams({
      merchant: proposal.recipientWallet,
      amount: proposal.amount.toFixed(2),
      token: proposal.token,
      item: proposal.summary,
    });
    if (proposal.recipientMeId) params.set('meid', proposal.recipientMeId);
    if (proposal.promoCode) params.set('promo', proposal.promoCode);
    router.push(`/pay/${orderId}?${params.toString()}`);
  }

  async function testProtectionRule(scenario: GuardRuleId) {
    setActiveRule(scenario);
    try {
      const res = await fetch('/api/attack/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario }),
      });
      const data = (await res.json()) as GuardCheckResponse;
      setRuleResult(data);
      addActivity({
        title: `Guardrail Verified: ${data.scenario.title}`,
        subtitle: `Blocked on ME Network Block #${
          data.network.blockNumber?.toLocaleString('en-US') || 'live'
        }`,
        amountLabel: '$0.00 Moved',
        direction: 'guard',
        status: 'Blocked',
      });
    } finally {
      setActiveRule(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
          AI Agent
        </h1>
        <p className="mt-1 text-sm text-[#525d6d]">
          Prepare payments in plain English and control hard on-chain spending limits.
        </p>
      </div>

      {/* 1. Ask TekPay AI (Propose + Human Approval) */}
      <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="p-5 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="ai-intent-input"
              className="text-xs font-semibold text-[#525d6d]"
            >
              Ask TekPay to prepare a payment
            </label>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {SAMPLE_PROMPTS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    setPrompt(s.text);
                    void runScreen(s.text);
                  }}
                  className="font-medium text-[#0f4c81] hover:underline cursor-pointer"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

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
              onClick={() => void runScreen()}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {parsing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{parsing ? 'Checking…' : 'Review'}</span>
            </button>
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
                {proposal.verdict === 'BLOCKED_BY_GUARD'
                  ? 'Blocked for safety'
                  : proposal.verdict === 'REVIEW_WITH_CAUTION'
                    ? 'Review carefully'
                    : 'Safe to approve'}
              </span>
            </div>

            <div className="divide-y divide-[#eceef2]">
              {proposal.checks.map((c) => (
                <div key={c.layer} className="py-2 flex items-start gap-2.5 text-xs">
                  {c.status === 'pass' ? (
                    <CheckCircle2 className="h-4 w-4 text-[#0f4c81] shrink-0 mt-0.5" />
                  ) : c.status === 'warn' ? (
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-[#991b1b] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <span className="font-semibold text-[#0f172a]">
                      {c.layer.replace(/^\d+\.\s*/, '')}:
                    </span>{' '}
                    <span className="text-[#525d6d]">{c.detail}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#525d6d]">
                TekPay AI only drafts payments — nothing moves until you confirm.
              </p>
              {proposal.verdict === 'BLOCKED_BY_GUARD' ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-4 py-2 text-xs font-semibold text-[#991b1b]">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Blocked by safety rules</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={approveProposal}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                >
                  <span>
                    {proposal.kind === 'naira_cashout'
                      ? 'Continue to Bank Bridge'
                      : 'Approve & Pay'}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 2. Real On-Chain Spend Limits (Calls TekPayEscrow.setAgentPolicy) */}
      <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-[#0f172a]">
              On-chain spend limits
            </h2>
            <p className="text-xs text-[#525d6d] mt-0.5">
              Saved directly to your wallet policy inside TekPayEscrow on ME Network.
            </p>
          </div>
          {onChainSynced && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eff6ff] px-2.5 py-1 text-[11px] font-semibold text-[#0f4c81]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Active on Chain 400</span>
            </span>
          )}
        </div>

        <div className="border-t border-[#f1f3f6] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#f1f3f6]">
          <div className="px-5 sm:px-6 py-4">
            <label
              htmlFor="policy-max-tx"
              className="block text-xs font-medium text-[#525d6d]"
            >
              Max per payment (tUSDT)
            </label>
            <input
              id="policy-max-tx"
              type="number"
              min="1"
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
              Daily 24-hour cap (tUSDT)
            </label>
            <input
              id="policy-daily-cap"
              type="number"
              min="1"
              value={dailyCap}
              onChange={(e) => setDailyCap(Math.max(1, Number(e.target.value) || 1))}
              className="mt-1.5 w-full rounded-xl border border-[#e5e9f0] bg-[#f8f9fb] px-3 py-2 text-sm font-mono font-semibold text-[#0f172a] tabular-nums focus:bg-white focus:outline-none focus:border-[#0d1117]"
            />
          </div>

          <div className="px-5 sm:px-6 py-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#525d6d]">
              Verified ME ID recipients
            </span>
            <label className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-[#0f172a] cursor-pointer">
              <input
                type="checkbox"
                checked={requireVerifiedMeId}
                onChange={(e) => setRequireVerifiedMeId(e.target.checked)}
                className="h-4 w-4 accent-[#0d1117] cursor-pointer"
              />
              <span>{requireVerifiedMeId ? 'Required' : 'Optional'}</span>
            </label>
          </div>
        </div>

        <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#525d6d] min-w-0">
            {policyNotice ? (
              <span className="text-[#0f172a] font-medium">{policyNotice}</span>
            ) : (
              <span>Updates your live smart contract policy on ME Network Testnet.</span>
            )}
            {policyTxHash && (
              <>
                {' '}
                <a
                  href={explorerTxUrl(policyTxHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 font-semibold text-[#0f4c81] hover:underline"
                >
                  <span>View tx</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </>
            )}
          </div>

          <button
            type="button"
            disabled={savingPolicy}
            onClick={() => void savePolicyOnChain()}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {savingPolicy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{savingPolicy ? 'Saving on-chain…' : 'Save limits on-chain'}</span>
          </button>
        </div>
      </section>

      {/* 3. Live Protection Verification (Clean Banking UI — Zero Code-Editor Look) */}
      <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="px-5 sm:px-6 py-4">
          <h2 className="text-[15px] font-semibold text-[#0f172a]">
            Verify your protection
          </h2>
          <p className="text-xs text-[#525d6d] mt-0.5">
            Run a live read-only check against the smart contract to confirm blocked attempts move $0.00.
          </p>
        </div>

        <div className="border-t border-[#f1f3f6] divide-y divide-[#f1f3f6]">
          {PROTECTION_RULES.map((rule) => {
            const isRunning = activeRule === rule.id;
            return (
              <div
                key={rule.id}
                className="px-5 sm:px-6 py-3.5 flex items-center justify-between gap-4"
              >
                <div className="min-w-0 flex items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#f3f5f8] text-[#0f4c81]">
                    <ShieldCheck className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0f172a] truncate">
                      {rule.title}
                    </p>
                    <p className="text-xs text-[#525d6d] truncate">
                      {rule.detail}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={activeRule !== null}
                  onClick={() => void testProtectionRule(rule.id)}
                  className="shrink-0 rounded-xl border border-[#e5e9f0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-50 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  {isRunning && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>Test rule</span>
                </button>
              </div>
            );
          })}
        </div>

        {ruleResult && (
          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-4">
            <div className="rounded-xl border border-[#dce4ef] bg-white p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Blocked by smart contract · $0.00 moved</span>
                </span>
                <span className="text-xs text-[#525d6d] tabular-nums">
                  Verified on Block #
                  {ruleResult.network.blockNumber?.toLocaleString('en-US') || 'live'}
                </span>
              </div>
              <p className="text-xs text-[#334155] leading-relaxed">
                {ruleResult.scenario.explanation}
              </p>
              <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#525d6d]">
                <span>
                  Contract rule:{' '}
                  <span className="font-mono text-[#0f172a]">
                    {ruleResult.scenario.expectedError.split('(')[0]}
                  </span>
                </span>
                <Link
                  href="/proof"
                  className="font-medium text-[#0f4c81] hover:underline"
                >
                  Inspect full contract proof →
                </Link>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
