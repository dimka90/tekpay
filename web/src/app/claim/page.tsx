'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  AtSign,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import {
  ReceiptModal,
  type ReceiptModalData,
} from '@/components/receipt-modal';
import { explorerTxUrl, type MeNetworkKind } from '@/lib/me-network';

interface ClaimLedgerItem {
  id: string;
  meIdMasked: string;
  meAddressMasked: string | null;
  handle: string | null;
  network: MeNetworkKind;
  rewardAmount: string;
  rewardToken: 'USDT' | 'MEC' | 'tUSDT';
  rewardLabel: string;
  status: 'pending' | 'settled_onchain' | 'verified_queued';
  txHash: string | null;
  claimedAt: string;
}

interface PilotStatusResponse {
  ok: boolean;
  config: {
    maxClaims: number;
    rewardLabel: string;
    mainnetRewardMec: string;
    mainnetRelayerConfigured: boolean;
    testnetRelayerConfigured: boolean;
  };
  mainnetClaimedCount: number;
  testnetClaimedCount: number;
  remainingMainnetSlots: number;
  claims: ClaimLedgerItem[];
  telemetry: {
    mainnet: {
      live: boolean;
      cosmosChainId: string;
      cosmosHeight: number | null;
      evmChainId: number;
      evmBlock: number | null;
      assets: {
        usdtSupply: string | null;
        usdcSupply: string | null;
        mecSupply: string | null;
      };
    };
    testnet: {
      live: boolean;
      cosmosChainId: string;
      cosmosHeight: number | null;
      evmChainId: number;
      evmBlock: number | null;
    };
  };
}

interface LiveLookupState {
  verified: boolean;
  verifiedNetwork?: string | null;
  source: string;
  profile: {
    displayName: string;
    handle?: string | null;
    wallet: string | null;
    meAddress: string | null;
    meId: string;
  } | null;
  mainnetBalances?: {
    mec: string;
    usdt: string;
    usdc: string;
  } | null;
}

export default function MainnetPilotClaimPage() {
  const [network, setNetwork] = useState<MeNetworkKind>('mainnet');
  const [statusData, setStatusData] = useState<PilotStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [identifier, setIdentifier] = useState('');
  const [desiredHandle, setDesiredHandle] = useState('');
  const [checkingId, setCheckingId] = useState(false);
  const [lookupResult, setLookupResult] = useState<LiveLookupState | null>(null);

  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [completedClaim, setCompletedClaim] = useState<ClaimLedgerItem | null>(
    null
  );
  const [handleNote, setHandleNote] = useState<string | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  async function refreshStatus() {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/claim', { cache: 'no-store' });
      const data = (await res.json()) as PilotStatusResponse;
      if (data.ok) setStatusData(data);
    } finally {
      setLoadingStatus(false);
    }
  }

  useEffect(() => {
    void refreshStatus();
  }, []);

  async function verifyIdentifierLive(overrideId?: string) {
    const q = (overrideId ?? identifier).trim();
    if (!q) return;
    setCheckingId(true);
    setClaimError(null);
    try {
      const res = await fetch(
        `/api/me/did?query=${encodeURIComponent(q)}&network=${network}`,
        { cache: 'no-store' }
      );
      const data = (await res.json()) as LiveLookupState;
      setLookupResult(data);
    } finally {
      setCheckingId(false);
    }
  }

  async function handleClaimSubmit(e: FormEvent) {
    e.preventDefault();
    setClaimError(null);
    setHandleNote(null);

    if (!identifier.trim()) {
      setClaimError(
        'Enter your ME Pass me1… address, 13-digit ME ID, or bound 0x sub-account.'
      );
      return;
    }

    setClaiming(true);
    try {
      const res = await fetch('/api/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          desiredHandle: desiredHandle.trim() || undefined,
          network,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setClaimError(data.error || 'Could not complete claim.');
        return;
      }
      setCompletedClaim(data.claim as ClaimLedgerItem);
      setHandleNote(data.handleNote || null);
      void refreshStatus();
    } catch (err) {
      setClaimError(
        err instanceof Error ? err.message : 'Network error submitting claim.'
      );
    } finally {
      setClaiming(false);
    }
  }

  const mainnetHeight = statusData?.telemetry.mainnet.cosmosHeight;
  const maxClaims = statusData?.config.maxClaims ?? 5;
  const mainnetClaimedCount = statusData?.mainnetClaimedCount ?? 0;
  const testnetClaimedCount = statusData?.testnetClaimedCount ?? 0;
  const progressPct = Math.min(
    100,
    Math.round((mainnetClaimedCount / maxClaims) * 100)
  );

  const modalReceipt: ReceiptModalData | null = completedClaim
    ? {
        kind: 'claim',
        network: completedClaim.network,
        title:
          completedClaim.network === 'mainnet'
            ? 'Verified Mainnet ME ID Pilot Claim'
            : 'Verified Testnet ME ID Pilot Claim',
        statusLabel:
          completedClaim.status === 'settled_onchain'
            ? 'Settled On-Chain'
            : 'Verified & Queued',
        tokenAmount: completedClaim.rewardAmount,
        token: completedClaim.rewardToken,
        reference: completedClaim.id,
        timestampIso: completedClaim.claimedAt,
        counterparty: completedClaim.handle
          ? `@${completedClaim.handle} · ME ID ${completedClaim.meIdMasked}`
          : `ME ID ${completedClaim.meIdMasked}`,
        channel:
          completedClaim.network === 'mainnet'
            ? 'ME Network Mainnet (me-chain)'
            : 'ME Network Testnet Sandbox',
        walletAddress: completedClaim.meAddressMasked || undefined,
        txHash: completedClaim.txHash || undefined,
      }
    : null;

  return (
    <div className="min-h-screen bg-[#f8f9fb] flex flex-col">
      <SiteNav />

      <main
        id="main-content"
        className="mx-auto w-full max-w-[780px] px-4 sm:px-6 py-8 sm:py-12 flex-1 space-y-6"
      >
        {/* Top back link + live network heartbeat */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/app"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to TekPay</span>
          </Link>

          <div
            role="status"
            aria-atomic="true"
            className="inline-flex items-center gap-2 rounded-full border border-[#e5e9f0] bg-white px-3 py-1 text-xs text-[#334155]"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                !statusData && loadingStatus
                  ? 'bg-[#94a3b8] animate-pulse'
                  : statusData?.telemetry.mainnet.live
                    ? 'bg-emerald-500'
                    : 'bg-amber-500'
              }`}
            />
            <span className="font-medium tabular-nums">
              {!statusData && loadingStatus
                ? 'Connecting to ME Mainnet…'
                : `ME Network Mainnet${
                    mainnetHeight
                      ? ` · Block #${mainnetHeight.toLocaleString('en-US')}`
                      : ''
                  }`}
            </span>
          </div>
        </div>

        {/* Page Title & Network Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#0f172a]">
              Verified ME ID Public Pilot
            </h1>
            <p className="text-sm text-[#525d6d] max-w-[60ch]">
              Strictly one claim per verified human ME ID. Payouts route only to
              the address bound on-chain to your ME ID — never to third-party
              wallets.
            </p>
          </div>

          <div
            role="group"
            aria-label="Verification network"
            className="inline-grid grid-cols-2 rounded-xl bg-[#eef1f5] p-1 shrink-0"
          >
            <button
              type="button"
              aria-pressed={network === 'mainnet'}
              onClick={() => {
                setNetwork('mainnet');
                setLookupResult(null);
                setClaimError(null);
                setCompletedClaim(null);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                network === 'mainnet'
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              ME Mainnet
            </button>
            <button
              type="button"
              aria-pressed={network === 'testnet'}
              onClick={() => {
                setNetwork('testnet');
                setLookupResult(null);
                setClaimError(null);
                setCompletedClaim(null);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                network === 'testnet'
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              Testnet Sandbox
            </button>
          </div>
        </div>

        {/* Pilot Pool Progress & Claim Form */}
        <section className="rounded-2xl border border-[#e8ecf2] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-[#64748b]">
                {network === 'mainnet'
                  ? 'Mainnet Community Test Pool'
                  : 'Judge Testnet Sandbox Pool'}
              </p>
              <p className="mt-0.5 text-xl font-bold font-mono text-[#0f172a] tabular-nums">
                {network === 'mainnet'
                  ? statusData?.config.rewardLabel || '0.5 USDT / 0.1 MEC'
                  : '5.00 tUSDT'}{' '}
                <span className="block sm:inline text-xs font-sans font-normal text-[#525d6d] whitespace-nowrap">
                  per verified ME ID
                </span>
              </p>
            </div>
            <p className="text-xs font-semibold text-[#0f4c81] tabular-nums">
              {network === 'mainnet'
                ? `${mainnetClaimedCount} / ${maxClaims} verified ME IDs claimed`
                : `${testnetClaimedCount} verified in Testnet sandbox`}
            </p>
          </div>

          {network === 'mainnet' && (
            <div className="h-2 w-full rounded-full bg-[#eef0f4] overflow-hidden">
              <div
                className="h-full bg-[#0d1117] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}

          {completedClaim ? (
            <div className="pt-4 border-t border-[#f1f3f6] space-y-4">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div className="min-w-0 space-y-1">
                  <p className="text-base font-bold text-[#0f172a]">
                    {completedClaim.status === 'settled_onchain'
                      ? 'Reward sent on-chain!'
                      : 'Verified ME ID confirmed — payout queued to your ME Pass address'}
                  </p>
                  <p className="text-xs text-[#525d6d] leading-relaxed">
                    Ticket{' '}
                    <strong className="font-mono text-[#0f172a]">
                      {completedClaim.id}
                    </strong>{' '}
                    · ME ID{' '}
                    <strong className="font-mono text-[#0f172a]">
                      {completedClaim.meIdMasked}
                    </strong>
                    {completedClaim.handle ? (
                      <>
                        {' '}
                        · Reserved tag{' '}
                        <strong className="text-[#0f4c81]">
                          @{completedClaim.handle}
                        </strong>
                      </>
                    ) : null}
                  </p>
                  {handleNote && (
                    <p className="text-xs text-amber-800">{handleNote}</p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setReceiptOpen(true)}
                  className="rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                >
                  View receipt
                </button>
                {completedClaim.txHash && (
                  <a
                    href={explorerTxUrl(
                      completedClaim.txHash,
                      completedClaim.network
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#0f4c81] hover:bg-[#f8f9fb] transition-colors"
                  >
                    <span>Confirm on ME Explorer</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <Link
                  href="/app"
                  className="rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors"
                >
                  Open TekPay Wallet
                </Link>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(e) => void handleClaimSubmit(e)}
              className="pt-4 border-t border-[#f1f3f6] space-y-4"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="pilot-meid-input"
                    className="text-xs font-semibold text-[#525d6d]"
                  >
                    {network === 'mainnet'
                      ? 'Your Mainnet ME Pass address (me1…), ME ID, or bound 0x wallet'
                      : 'Testnet ME ID or me1… address'}
                  </label>
                  {network === 'testnet' && (
                    <button
                      type="button"
                      onClick={() => {
                        setIdentifier('2612149475788');
                        void verifyIdentifierLive('2612149475788');
                      }}
                      className="text-xs font-medium text-[#0f4c81] hover:underline cursor-pointer"
                    >
                      Fill verified Testnet ME ID
                    </button>
                  )}
                </div>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="pilot-meid-input"
                    type="text"
                    value={identifier}
                    onChange={(e) => {
                      setIdentifier(e.target.value);
                      setLookupResult(null);
                    }}
                    placeholder={
                      network === 'mainnet'
                        ? 'me1… (from ME Pass Wallet → Details) or 13-digit ME ID'
                        : '2612149475788 or me1ge82qph36a48xld9ddtkzsa2ajt5gqyf9kwn3s'
                    }
                    aria-describedby={claimError ? 'pilot-claim-error' : undefined}
                    className="flex-1 min-w-0 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm sm:text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                  />
                  <button
                    type="button"
                    disabled={checkingId || !identifier.trim()}
                    aria-busy={checkingId}
                    onClick={() => void verifyIdentifierLive()}
                    className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {checkingId ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5 text-[#0f4c81]" />
                    )}
                    <span>{checkingId ? 'Checking…' : 'Check ME ID'}</span>
                  </button>
                </div>
              </div>

              {/* Persistent Live Verification Region */}
              <div role="status" aria-live="polite" aria-atomic="true">
                {lookupResult && (
                  <div
                    className={`rounded-xl px-4 py-3 text-xs ${
                      lookupResult.verified
                        ? 'bg-[#f3f5f8] text-[#0f172a]'
                        : 'bg-[#fef2f2] border border-[#fecaca] text-[#991b1b]'
                    }`}
                  >
                    {lookupResult.verified ? (
                      <div className="space-y-1">
                        <p className="font-semibold flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                          <span>
                            Verified ME ID {lookupResult.profile?.meId} ·{' '}
                            {lookupResult.source}
                          </span>
                        </p>
                        {lookupResult.mainnetBalances && (
                          <p className="font-mono text-[11px] text-[#525d6d] tabular-nums">
                            Live ME Pass balances: {lookupResult.mainnetBalances.mec} MEC ·{' '}
                            {lookupResult.mainnetBalances.usdt} USDT ·{' '}
                            {lookupResult.mainnetBalances.usdc} USDC
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="font-semibold flex items-center gap-1.5">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span>
                          No active verified ME ID found on{' '}
                          {network === 'mainnet'
                            ? 'ME Network Mainnet'
                            : 'Testnet'}{' '}
                          for this input.
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="pilot-handle-input"
                  className="block text-xs font-semibold text-[#525d6d]"
                >
                  Reserve your TekPay @tag (optional)
                </label>
                <div className="relative mt-1.5">
                  <AtSign className="h-3.5 w-3.5 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="pilot-handle-input"
                    type="text"
                    value={desiredHandle}
                    onChange={(e) => setDesiredHandle(e.target.value)}
                    placeholder="yourname (3–20 lowercase letters or numbers)"
                    className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] pl-8 pr-3 py-2.5 text-xs font-medium text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                  />
                </div>
              </div>

              {claimError && (
                <div
                  id="pilot-claim-error"
                  role="alert"
                  className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-xs text-[#991b1b]"
                >
                  {claimError}
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <p className="text-[11.5px] text-[#64748b] max-w-[46ch]">
                  Anti-Sybil rule: 1 claim per verified ME ID. Rewards settle
                  strictly to the on-chain ME Hub address bound to your ME ID.
                </p>
                <button
                  type="submit"
                  disabled={claiming}
                  aria-busy={claiming}
                  className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {claiming && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>
                    {claiming ? 'Verifying on ME Hub…' : 'Verify ME ID & Claim'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Live Privacy-Masked Verified Claims Ledger */}
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-[#f1f3f6] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#0f172a]">
                Verified Pilot Ledger
              </h2>
              <p className="text-xs text-[#64748b]">
                Privacy-masked log of unique ME IDs verified through TekPay.
              </p>
            </div>
            <button
              type="button"
              disabled={loadingStatus}
              onClick={() => void refreshStatus()}
              aria-label="Refresh claim ledger"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#f8f9fb] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </button>
          </div>

          {statusData && statusData.claims.length > 0 ? (
            <div className="divide-y divide-[#f1f3f6]">
              {statusData.claims.map((c) => (
                <div
                  key={c.id}
                  className="px-5 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0f172a] flex flex-wrap items-center gap-2">
                      <span>
                        {c.handle ? `@${c.handle}` : `ME ID ${c.meIdMasked}`}
                      </span>
                      <span className="rounded-full bg-[#f3f5f8] px-2 py-0.5 text-[10.5px] font-medium text-[#525d6d] uppercase">
                        {c.network}
                      </span>
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#64748b] truncate">
                      {c.id} · ME ID {c.meIdMasked}
                      {c.meAddressMasked ? ` · ${c.meAddressMasked}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono font-semibold text-[#0f172a] tabular-nums">
                      {c.rewardLabel}
                    </span>
                    {c.txHash ? (
                      <a
                        href={explorerTxUrl(c.txHash, c.network)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
                      >
                        <span>Explorer</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        ME ID Verified
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="px-5 sm:px-6 py-8 text-center text-xs text-[#64748b]">
              No pilot claims recorded yet. Enter a verified ME Pass address
              above to become the first verified ME ID on the ledger.
            </div>
          )}
        </section>
      </main>

      {receiptOpen && modalReceipt && (
        <ReceiptModal
          receipt={modalReceipt}
          onClose={() => setReceiptOpen(false)}
        />
      )}
    </div>
  );
}
