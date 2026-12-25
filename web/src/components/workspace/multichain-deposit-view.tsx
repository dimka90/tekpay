'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import { hexToMeBech32, parseMeBridgeDestination } from '@/lib/me-bridge';
import { explorerAddressUrl } from '@/lib/me-network';
import {
  MULTICHAIN_DEPOSIT_RAILS,
  type MultichainDepositRail,
} from '@/lib/multichain-deposit';

interface ActiveMultichainDeposit {
  reference: string;
  railId: string;
  chain: string;
  token: 'USDC' | 'USDT';
  depositAddress: string;
  amountIn: string;
  expectedUsdt: number;
  timeEstimate: number;
  deadline: string;
  deliveryMode: 'auto-bridge' | 'direct-bsc';
  userDestMe: string;
  switchStatus: 'waiting' | 'processing' | 'completed' | 'failed' | 'expired';
  bridgeStatus: 'idle' | 'bridging' | 'submitted' | 'bridged' | 'failed' | 'manual';
  bridgeTxHash: string | null;
  bridgeExplorerUrl: string | null;
  bridgedUsdt: string | null;
  bridgeError: string | null;
}

export function MultichainDepositView() {
  const { address, addActivity, refreshBalances } = useTekPayWallet();
  const [railId, setRailId] = useState<string>('base-usdc');
  const [amount, setAmount] = useState<string>('10');
  const [destInput, setDestInput] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<ActiveMultichainDeposit | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [polling, setPolling] = useState(false);
  const loggedRefs = useRef<Set<string>>(new Set());

  const activeRail: MultichainDepositRail =
    MULTICHAIN_DEPOSIT_RAILS.find((r) => r.id === railId) || MULTICHAIN_DEPOSIT_RAILS[0];

  useEffect(() => {
    if (!address) return;
    const meAddr = hexToMeBech32(address);
    setDestInput((prev) => (prev.trim() ? prev : meAddr || address));
  }, [address]);

  useEffect(() => {
    if (!session?.depositAddress) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(session.depositAddress, {
      width: 180,
      margin: 1,
      color: { dark: '#0d1117', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session?.depositAddress]);

  const pollStatus = useCallback(
    async (refToPoll: string) => {
      setPolling(true);
      try {
        const res = await fetch(
          `/api/me/multichain-deposit?reference=${encodeURIComponent(refToPoll)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (!res.ok || !data.ok || !data.order) return;

        setSession((prev) => {
          if (!prev || prev.reference !== refToPoll) return prev;
          const ord = data.order;
          const next: ActiveMultichainDeposit = {
            ...prev,
            switchStatus: ord.switchStatus || prev.switchStatus,
            bridgeStatus: ord.bridgeStatus || prev.bridgeStatus,
            bridgeTxHash: ord.bridgeTxHash ?? prev.bridgeTxHash,
            bridgeExplorerUrl: ord.bridgeExplorerUrl ?? prev.bridgeExplorerUrl,
            bridgedUsdt: ord.bridgedUsdt ?? prev.bridgedUsdt,
            bridgeError: ord.bridgeError ?? null,
            expectedUsdt:
              typeof ord.expectedUsdt === 'number' && ord.expectedUsdt > 0
                ? ord.expectedUsdt
                : prev.expectedUsdt,
          };

          const isDone =
            next.bridgeStatus === 'bridged' ||
            (next.deliveryMode === 'direct-bsc' && next.switchStatus === 'completed');

          if (isDone && !loggedRefs.current.has(next.reference)) {
            loggedRefs.current.add(next.reference);
            addActivity({
              title: `${next.chain} Deposit`,
              subtitle: `${next.amountIn} ${next.token} · Credited to ME Network`,
              amountLabel: `+${next.bridgedUsdt || next.expectedUsdt.toFixed(2)} USDT`,
              direction: 'in',
              status: 'Settled',
              txHash: next.bridgeTxHash || next.reference,
              explorerUrl: explorerAddressUrl(next.userDestMe, 'mainnet'),
              explorerLabel: 'ME Explorer',
            });
            void refreshBalances();
          }

          return next;
        });
      } catch {
        // Keep polling quietly
      } finally {
        setPolling(false);
      }
    },
    [addActivity, refreshBalances]
  );

  useEffect(() => {
    if (!session) return;
    const isTerminal =
      session.switchStatus === 'failed' ||
      session.switchStatus === 'expired' ||
      session.bridgeStatus === 'bridged' ||
      (session.deliveryMode === 'direct-bsc' && session.switchStatus === 'completed');
    if (isTerminal) return;

    const timer = setInterval(() => {
      void pollStatus(session.reference);
    }, 8_000);
    return () => clearInterval(timer);
  }, [session, pollStatus]);

  async function copyVal(key: string, val: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  }

  async function handleGenerateAddress() {
    setError(null);
    const num = Number(amount) || 0;
    if (num < activeRail.minUsd) {
      setError(`Minimum deposit on ${activeRail.chain} (${activeRail.token}) is $${activeRail.minUsd}.`);
      return;
    }
    const parsedDest = parseMeBridgeDestination(destInput);
    if (!parsedDest.ok) {
      setError(parsedDest.error);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/me/multichain-deposit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          railId: activeRail.id,
          amount: num,
          destinationInput: destInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.deposit) {
        throw new Error(data.error || 'Could not generate deposit address.');
      }

      setSession({
        ...data.deposit,
        userDestMe: parsedDest.dest.meAddress,
        switchStatus: data.order?.switchStatus || 'waiting',
        bridgeStatus: data.order?.bridgeStatus || 'idle',
        bridgeTxHash: null,
        bridgeExplorerUrl: null,
        bridgedUsdt: null,
        bridgeError: null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start deposit right now.');
    } finally {
      setBusy(false);
    }
  }

  const presets = activeRail.minUsd >= 100 ? [100, 250, 500] : [5, 10, 25, 50];

  if (session) {
    const isCompleted =
      session.bridgeStatus === 'bridged' ||
      (session.deliveryMode === 'direct-bsc' && session.switchStatus === 'completed');

    if (isCompleted) {
      return (
        <div className="space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-emerald-950">
                Deposit credited to ME Network
              </p>
              <p className="mt-0.5 text-xs text-emerald-800">
                +{session.bridgedUsdt || session.expectedUsdt.toFixed(2)} USDT settled from{' '}
                {session.chain} ({session.token}).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={explorerAddressUrl(session.userDestMe, 'mainnet')}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937]"
            >
              <span>View on ME Explorer</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={() => setSession(null)}
              className="rounded-xl border border-[#e2e8f0] bg-white px-4 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc] cursor-pointer"
            >
              New deposit
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSession(null)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Change network or amount</span>
          </button>
          <span className="rounded-full border border-[#e2e8f0] bg-[#f8f9fb] px-2.5 py-0.5 text-[11px] font-semibold text-[#334155]">
            {session.chain} · {session.token}
          </span>
        </div>

        <div className="rounded-2xl border border-[#e6eaf0] bg-[#f8f9fb] p-4 flex flex-col sm:flex-row items-center gap-4">
          {qrDataUrl && (
            <div className="shrink-0 rounded-xl border border-[#e2e8f0] bg-white p-2">
              <img
                src={qrDataUrl}
                alt={`${session.chain} deposit QR code`}
                className="h-[136px] w-[136px]"
              />
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-3 w-full">
            <div>
              <p className="text-[11px] font-semibold text-[#64748b]">
                Send exactly on {session.chain}
              </p>
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <p className="text-lg font-bold text-[#0f172a] tabular-nums">
                  {session.amountIn} {session.token}
                </p>
                <button
                  type="button"
                  onClick={() => void copyVal('amt', session.amountIn)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0f172a] hover:bg-[#f3f5f8] cursor-pointer"
                >
                  {copiedKey === 'amt' ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedKey === 'amt' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <p className="text-[11px] text-[#525d6d]">
                You receive ≈ <strong>{session.expectedUsdt.toFixed(2)} USDT</strong> on ME Network
              </p>
            </div>

            <div className="border-t border-[#e8ecf2] pt-2.5">
              <p className="text-[11px] font-semibold text-[#64748b]">
                One-time {session.chain} deposit address
              </p>
              <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-[#e2e8f0] bg-white px-3 py-2">
                <span className="font-mono text-xs text-[#0f172a] break-all">
                  {session.depositAddress}
                </span>
                <button
                  type="button"
                  onClick={() => void copyVal('addr', session.depositAddress)}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#0d1117] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1f2937] cursor-pointer"
                >
                  {copiedKey === 'addr' ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedKey === 'addr' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f3f5f8] px-4 py-3 text-xs text-[#334155]">
          <span className="inline-flex items-center gap-2 font-medium">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0f4c81] shrink-0" />
            <span>
              {session.switchStatus === 'completed' || session.bridgeStatus === 'bridging'
                ? 'Deposit received — crediting USDT to your ME wallet…'
                : session.switchStatus === 'processing'
                  ? 'Transfer detected — converting & routing to ME Network…'
                  : `Waiting for ${session.amountIn} ${session.token} on ${session.chain}…`}
            </span>
          </span>

          <button
            type="button"
            disabled={polling}
            onClick={() => void pollStatus(session.reference)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0d1117] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${polling ? 'animate-spin' : ''}`} />
            <span>{polling ? 'Checking…' : 'Check status'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#f8f9fb] px-3.5 py-2.5 text-xs text-[#334155]">
        Send from <strong>Binance, Bybit, OKX, Trust Wallet, or MetaMask</strong> — no wallet
        connection needed. TekPay generates a one-time address and credits USDT to your ME wallet.
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="multichain-rail-select"
            className="block text-xs font-semibold text-[#525d6d] mb-1.5"
          >
            Source network &amp; token
          </label>
          <select
            id="multichain-rail-select"
            value={railId}
            onChange={(e) => {
              const next =
                MULTICHAIN_DEPOSIT_RAILS.find((r) => r.id === e.target.value) ||
                MULTICHAIN_DEPOSIT_RAILS[0];
              setRailId(next.id);
              if ((Number(amount) || 0) < next.minUsd) {
                setAmount(String(next.defaultUsd));
              }
              setError(null);
            }}
            className="w-full h-[44px] rounded-xl border border-[#dfe5ee] bg-white px-3 text-sm font-medium text-[#0f172a] hover:border-[#c7d1df] focus:border-[#0d1117] focus:outline-none"
          >
            {MULTICHAIN_DEPOSIT_RAILS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.chain} · {r.token} ({r.networkNote})
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="multichain-amount-input"
              className="text-xs font-semibold text-[#525d6d]"
            >
              Amount ({activeRail.token})
            </label>
            <span className="text-[11px] font-medium text-[#64748b]">
              Min ${activeRail.minUsd}
            </span>
          </div>
          <input
            id="multichain-amount-input"
            type="number"
            inputMode="decimal"
            min={activeRail.minUsd}
            step="1"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setError(null);
            }}
            className="w-full h-[44px] rounded-xl border border-[#dfe5ee] bg-white px-3.5 text-sm font-bold text-[#0f172a] tabular-nums hover:border-[#c7d1df] focus:border-[#0d1117] focus:outline-none"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => {
              setAmount(String(p));
              setError(null);
            }}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
              Number(amount) === p
                ? 'bg-[#0d1117] text-white'
                : 'border border-[#e2e8f0] bg-white text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            ${p}
          </button>
        ))}
      </div>

      {!address && (
        <div>
          <label
            htmlFor="multichain-dest-input"
            className="block text-xs font-semibold text-[#525d6d] mb-1.5"
          >
            Your ME Network destination (me1… or 0x…)
          </label>
          <input
            id="multichain-dest-input"
            type="text"
            value={destInput}
            onChange={(e) => {
              setDestInput(e.target.value);
              setError(null);
            }}
            placeholder="me1… or 0x…"
            className="w-full h-[42px] rounded-xl border border-[#dfe5ee] bg-white px-3.5 text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#0d1117] focus:outline-none"
          />
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-xs text-[#991b1b]">
          {error}
        </div>
      )}

      <button
        type="button"
        disabled={busy}
        onClick={() => void handleGenerateAddress()}
        className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#0d1117] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
      >
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Generating {activeRail.chain} deposit address…</span>
          </>
        ) : (
          <>
            <span>
              Get {activeRail.chain} ({activeRail.token}) deposit address
            </span>
            <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>
    </div>
  );
}
