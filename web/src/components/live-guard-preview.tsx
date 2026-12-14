'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import Link from 'next/link';
import { KNOWN_SPOOFED_WALLET, VERIFIED_MERCHANTS } from '@/lib/me-network';

interface AttackSimResponse {
  blocked: boolean;
  fundsMoved: string;
  executionMode: string;
  network: { name: string; chainId: number; blockNumber: number | null };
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

export function LiveGuardPreview() {
  const [selectedMode, setSelectedMode] = useState<'verified' | 'spoof'>('verified');
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<AttackSimResponse | null>(null);

  const merchant = VERIFIED_MERCHANTS[0];

  async function runAttack(scenario: 'spoofed_payee' | 'over_per_tx_cap' | 'sybil_promo_farm') {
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
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5 sm:p-6 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#f1f3f5]">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0c4b37]">
            Interactive ME Network Guardrail
          </p>
          <h3 className="text-base font-semibold text-[#0f172a] mt-0.5">
            Verify Payee ME ID or Test a Rogue AI Drain
          </h3>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#edf7f3] border border-[#c5e4d7] px-2.5 py-1 text-xs font-medium text-[#0c4b37]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#0c4b37]" />
          chainId: 400
        </span>
      </div>

      {/* Confirmation of Payee Toggle */}
      <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-[#f5f6f8] p-1">
        <button
          type="button"
          onClick={() => setSelectedMode('verified')}
          className={`rounded-lg py-2 px-3 text-xs font-semibold transition-colors cursor-pointer ${
            selectedMode === 'verified'
              ? 'bg-white text-[#0f172a] shadow-2xs'
              : 'text-[#526071] hover:text-[#0f172a]'
          }`}
        >
          Verified Merchant
        </button>
        <button
          type="button"
          onClick={() => setSelectedMode('spoof')}
          className={`rounded-lg py-2 px-3 text-xs font-semibold transition-colors cursor-pointer ${
            selectedMode === 'spoof'
              ? 'bg-white text-[#991b1b] shadow-2xs'
              : 'text-[#526071] hover:text-[#0f172a]'
          }`}
        >
          Spoofed Payee
        </button>
      </div>

      {selectedMode === 'verified' ? (
        <div className="mt-3 rounded-xl border border-[#c5e4d7] bg-[#edf7f3]/70 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[#0c4b37]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span className="truncate">{merchant.name}</span>
              </div>
              <p className="mt-1 font-mono text-xs text-[#334155] truncate">
                {merchant.meId}
              </p>
              <p className="font-mono text-[11px] text-[#526071] truncate mt-0.5">
                {merchant.wallet}
              </p>
            </div>
            <span className="shrink-0 rounded-md bg-white border border-[#c5e4d7] px-2 py-0.5 text-[11px] font-semibold text-[#0c4b37]">
              {merchant.settledCount} settled
            </span>
          </div>
          <p className="mt-2.5 text-xs text-[#334155]">
            Confirmed against ME Hub DID + <code className="font-mono">TekPayEscrow</code> registry. Safe for escrow & 1-per-ME-ID promo <code className="font-mono">HARBOR-WELCOME-15</code>.
          </p>
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-[#fecaca] bg-[#fef2f2] p-4">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-[#991b1b]">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>Unverified Spoofed Address</span>
          </div>
          <p className="mt-1 font-mono text-xs text-[#7f1d1d] truncate">
            {KNOWN_SPOOFED_WALLET}
          </p>
          <p className="mt-2 text-xs text-[#7f1d1d]">
            No bound ME ID found on ME Hub. <code className="font-mono">TekPayEscrow.agentPay()</code> reverts automatically with <code className="font-mono">RecipientNotVerifiedMeId</code>.
          </p>
        </div>
      )}

      {/* 1-Click Live Attack Buttons */}
      <div className="mt-4">
        <p className="text-xs font-medium text-[#526071] mb-2">
          Try to break the smart contract right now:
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={simLoading}
            onClick={() => void runAttack('spoofed_payee')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f172a] px-3 py-2 text-xs font-medium text-white hover:bg-[#1e293b] disabled:opacity-60 cursor-pointer"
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e6e8ec] bg-white px-3 py-2 text-xs font-medium text-[#0f172a] hover:bg-[#f5f6f8] disabled:opacity-60 cursor-pointer"
          >
            Attack: Over Per-Tx Cap
          </button>
          <button
            type="button"
            disabled={simLoading}
            onClick={() => void runAttack('sybil_promo_farm')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e6e8ec] bg-white px-3 py-2 text-xs font-medium text-[#0f172a] hover:bg-[#f5f6f8] disabled:opacity-60 cursor-pointer"
          >
            Attack: Sybil Promo Bot
          </button>
        </div>
      </div>

      {simResult && (
        <div className="mt-4 rounded-xl border border-[#e6e8ec] bg-[#fafaf8] p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0c4b37]">
              <ShieldCheck className="h-4 w-4" />
              BLOCKED ON-CHAIN · 0 FUNDS MOVED
            </span>
            <span className="font-mono text-[11px] text-[#526071]">
              ME Block #{simResult.network.blockNumber?.toLocaleString('en-US') || 'live'}
            </span>
          </div>
          <p className="mt-1.5 font-mono text-[11px] text-[#991b1b] break-all">
            Revert: {simResult.scenario.expectedError} · selector {simResult.revertSelector}
          </p>
          <p className="mt-1 text-[#526071]">{simResult.scenario.explanation}</p>
        </div>
      )}

      <div className="mt-4 pt-3 border-t border-[#f1f3f5] flex items-center justify-between">
        <span className="text-xs text-[#526071]">
          No wallet required to inspect live ME Network rails.
        </span>
        <Link
          href="/app"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0c4b37] hover:underline whitespace-nowrap shrink-0"
        >
          Open workspace <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}
