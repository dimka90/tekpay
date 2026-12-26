'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import { hexToMeBech32, parseMeBridgeDestination } from '@/lib/me-bridge';
import { explorerAddressUrl } from '@/lib/me-network';
import {
  MULTICHAIN_DEPOSIT_RAILS,
  type MultichainDepositRail,
} from '@/lib/multichain-rails';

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

function MultichainRailPicker({
  value,
  onChange,
}: {
  value: MultichainDepositRail;
  onChange: (rail: MultichainDepositRail) => void;
}) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < 280 && spaceAbove > spaceBelow;
    const width = Math.max(rect.width, 260);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.max(8, Math.min(maxLeft, rect.left));
    setMenuStyle({
      position: 'fixed',
      left,
      width: rect.width,
      minWidth: 260,
      zIndex: 700,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + 8 }
        : { top: rect.bottom + 8 }),
    });
  }, []);

  useEffect(() => {
    if (!open) {
      setMenuStyle(null);
      return;
    }
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        id="multichain-rail-select"
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-[border-color,box-shadow,background-color] duration-150 cursor-pointer ${
          open
            ? 'border-[#0d1117] bg-white ring-[3px] ring-[#0d1117]/[0.06]'
            : 'border-[#dfe5ee] bg-white hover:border-[#c7d1df] focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.06] focus:outline-none'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="shrink-0 inline-flex h-9 w-11 items-center justify-center rounded-lg border border-[#e2e8f0] bg-[#f8f9fb] font-mono text-[11px] font-bold tracking-tight text-[#0f172a]">
            {value.chainShort}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold text-[#0f172a] truncate">
                {value.chain}
              </span>
              <span className="text-[#cbd5e1]" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-medium text-[#525d6d]">
                {value.token}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[#64748b] truncate">
              {value.networkNote}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="rounded-md bg-[#eef1f5] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#334155]">
            {value.token}
          </span>
          <ChevronDown
            className={`h-4 w-4 text-[#64748b] transition-transform duration-150 ${
              open ? 'rotate-180 text-[#0f172a]' : ''
            }`}
          />
        </div>
      </button>

      {open && menuStyle && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              role="listbox"
              aria-label="Source network and token"
              style={menuStyle}
              className="rounded-2xl border border-[#e2e8f0] bg-white p-1.5 shadow-[0_18px_42px_rgba(15,23,42,0.16)] max-h-72 overflow-y-auto space-y-0.5"
            >
              {MULTICHAIN_DEPOSIT_RAILS.map((rail) => {
                const isSelected = rail.id === value.id;
                return (
                  <button
                    key={rail.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(rail);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className={`w-full flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#f1f5f9]' : 'hover:bg-[#f8f9fb]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`shrink-0 inline-flex h-8 w-10 items-center justify-center rounded-lg border font-mono text-[10.5px] font-bold ${
                          isSelected
                            ? 'border-[#0d1117] bg-[#0d1117] text-white'
                            : 'border-[#e2e8f0] bg-white text-[#0f172a]'
                        }`}
                      >
                        {rail.chainShort}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#0f172a] truncate">
                            {rail.chain}
                          </span>
                          <span className="rounded bg-[#f3f5f8] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#475569]">
                            {rail.token}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#64748b] truncate">
                          {rail.networkNote}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-medium text-[#64748b] tabular-nums">
                        Min ${rail.minUsd}
                      </span>
                      <span className="inline-flex h-4 w-4 items-center justify-center">
                        {isSelected && <Check className="h-3.5 w-3.5 text-[#0d1117]" />}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

export function MultichainDepositView({
  lockedAmountUsd,
  lockedDestination,
  onSettled,
}: {
  lockedAmountUsd?: number;
  lockedDestination?: string;
  onSettled?: (info: { txHash: string; chain: string; token: string }) => void;
} = {}) {
  const { address, managedMeAddress, addActivity, refreshBalances } = useTekPayWallet();
  const [railId, setRailId] = useState<string>('base-usdc');
  const [amount, setAmount] = useState<string>(
    lockedAmountUsd && lockedAmountUsd > 0 ? lockedAmountUsd.toFixed(2) : '10'
  );
  const [destInput, setDestInput] = useState<string>(lockedDestination || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<ActiveMultichainDeposit | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [polling, setPolling] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const detectedAtRef = useRef<number | null>(null);
  const loggedRefs = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!session) {
      detectedAtRef.current = null;
      return;
    }
    const isProcessing =
      session.switchStatus === 'processing' ||
      (session.switchStatus === 'completed' && session.bridgeStatus !== 'bridged');
    if (isProcessing && !detectedAtRef.current) {
      detectedAtRef.current = Date.now();
    }
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [session]);

  async function handleCancelSession() {
    if (!session) return;
    const refToCancel = session.reference;
    setCancelling(true);
    try {
      await fetch(
        `/api/me/multichain-deposit?reference=${encodeURIComponent(refToCancel)}`,
        { method: 'DELETE' }
      ).catch(() => {});
    } finally {
      setCancelling(false);
      setSession(null);
      setError(null);
    }
  }

  const activeRail: MultichainDepositRail =
    MULTICHAIN_DEPOSIT_RAILS.find((r) => r.id === railId) || MULTICHAIN_DEPOSIT_RAILS[0];

  useEffect(() => {
    if (lockedDestination) {
      setDestInput(lockedDestination);
      return;
    }
    const legacyMe = address ? hexToMeBech32(address) : null;
    if (managedMeAddress) {
      setDestInput((prev) => {
        const trimmed = prev.trim();
        if (!trimmed || trimmed === legacyMe || trimmed === address) {
          return managedMeAddress;
        }
        return prev;
      });
      return;
    }
    if (!address) return;
    setDestInput((prev) => (prev.trim() ? prev : legacyMe || address));
  }, [address, managedMeAddress, lockedDestination]);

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
            if (onSettled) {
              onSettled({
                txHash: next.bridgeTxHash || next.reference,
                chain: next.chain,
                token: next.token,
              });
            }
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

  const numericAmt = Number(amount) || 0;
  const belowMin = numericAmt > 0 && numericAmt < activeRail.minUsd;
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

    const isProcessingNow =
      session.switchStatus === 'processing' ||
      (session.switchStatus === 'completed' && session.bridgeStatus !== 'bridged');

    let countdownLabel: string | null = null;
    if (isProcessingNow && detectedAtRef.current) {
      const estTotal = Math.max(30, session.timeEstimate || 45);
      const elapsed = Math.floor((nowMs - detectedAtRef.current) / 1000);
      const rem = Math.max(0, estTotal - elapsed);
      countdownLabel = rem > 0 ? `Est. ~${rem}s` : 'Finalizing…';
    } else if (session.deadline) {
      const remSec = Math.max(0, Math.floor((Date.parse(session.deadline) - nowMs) / 1000));
      if (Number.isFinite(remSec)) {
        const h = Math.floor(remSec / 3600);
        const m = Math.floor((remSec % 3600) / 60);
        const s = remSec % 60;
        const pad = (n: number) => String(n).padStart(2, '0');
        countdownLabel =
          remSec <= 0
            ? 'Expired'
            : h > 0
              ? `Valid ${h}h ${pad(m)}m`
              : `Expires ${pad(m)}:${pad(s)}`;
      }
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
            <span>{lockedAmountUsd ? 'Change network' : 'Change network or amount'}</span>
          </button>
          <div className="flex items-center gap-1.5">
            {countdownLabel && (
              <span className="rounded-full border border-[#e2e8f0] bg-white px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#0f4c81] tabular-nums">
                {countdownLabel}
              </span>
            )}
            <span className="rounded-full border border-[#e2e8f0] bg-[#f8f9fb] px-2.5 py-0.5 text-[11px] font-semibold text-[#334155]">
              {session.chain} · {session.token}
            </span>
          </div>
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
                {lockedDestination ? 'Merchant receives' : 'You receive'} ≈{' '}
                <strong>{session.expectedUsdt.toFixed(2)} USDT</strong> on ME Network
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

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={polling || cancelling}
              onClick={() => void pollStatus(session.reference)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0d1117] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${polling ? 'animate-spin' : ''}`} />
              <span>{polling ? 'Checking…' : 'Check status'}</span>
            </button>
            {session.switchStatus === 'waiting' && session.bridgeStatus === 'idle' && (
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleCancelSession()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#525d6d] hover:border-[#fecaca] hover:bg-[#fef2f2] hover:text-[#991b1b] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <X className="h-3 w-3" />
                <span>{cancelling ? 'Cancelling…' : 'Cancel'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!lockedAmountUsd && (
        <div className="rounded-xl bg-[#f8f9fb] px-3.5 py-2.5 text-xs text-[#334155] leading-relaxed">
          Send from <strong>Binance, Bybit, OKX, Trust Wallet, or MetaMask</strong> with no wallet
          connection needed. TekPay gives you a one-time address and credits USDT to your ME wallet.
        </div>
      )}

      {/* 1. Custom Portaled Network & Token Picker */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label
            htmlFor="multichain-rail-select"
            className="text-xs font-semibold text-[#525d6d]"
          >
            Source network &amp; token
          </label>
          <span className="text-[11px] font-medium text-[#64748b]">
            {MULTICHAIN_DEPOSIT_RAILS.length} live rails
          </span>
        </div>
        <MultichainRailPicker
          value={activeRail}
          onChange={(next) => {
            setRailId(next.id);
            if (!lockedAmountUsd && (Number(amount) || 0) < next.minUsd) {
              setAmount(String(next.defaultUsd));
            }
            setError(null);
          }}
        />
      </div>

      {/* 2. Tactile Amount Box + Presets (hidden when Checkout locks order amount) */}
      {!lockedAmountUsd && (
        <div>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label
            htmlFor="multichain-amount-input"
            className="text-xs font-semibold text-[#525d6d]"
          >
            You send
          </label>
          <span
            className={`text-[11px] font-medium tabular-nums ${
              belowMin ? 'text-[#991b1b]' : 'text-[#64748b]'
            }`}
          >
            Min ${activeRail.minUsd} {activeRail.token}
          </span>
        </div>

        <div
          className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 transition-[border-color,box-shadow,background-color] duration-150 ${
            belowMin
              ? 'border-[#fca5a5] bg-[#fffafb] focus-within:border-[#991b1b] focus-within:ring-[3px] focus-within:ring-[#991b1b]/10'
              : 'border-[#dfe5ee] bg-white hover:border-[#c7d1df] focus-within:border-[#0d1117] focus-within:ring-[3px] focus-within:ring-[#0d1117]/[0.06]'
          }`}
        >
          <span className="shrink-0 text-base font-semibold text-[#64748b] select-none">$</span>
          <input
            id="multichain-amount-input"
            type="number"
            inputMode="decimal"
            min={activeRail.minUsd}
            step="1"
            value={amount}
            readOnly={Boolean(lockedAmountUsd)}
            onChange={(e) => {
              if (lockedAmountUsd) return;
              setAmount(e.target.value);
              setError(null);
            }}
            placeholder={String(activeRail.defaultUsd)}
            className="w-full min-w-0 bg-transparent text-[22px] font-bold tracking-[-0.025em] text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
          <span className="shrink-0 rounded-md bg-[#f1f4f8] px-2 py-1 font-mono text-[11px] font-semibold text-[#475569]">
            {activeRail.token}
          </span>
        </div>

        {!lockedAmountUsd && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {presets.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setAmount(String(p));
                  setError(null);
                }}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  numericAmt === p
                    ? 'bg-[#0d1117] text-white'
                    : 'border border-[#e2e8f0] bg-white text-[#525d6d] hover:text-[#0f172a]'
                }`}
              >
                ${p}
              </button>
            ))}
          </div>
        )}
      </div>
      )}

      {!address && !lockedDestination && (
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
        disabled={busy || belowMin}
        onClick={() => void handleGenerateAddress()}
        className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#0d1117] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
      >
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>
              {lockedAmountUsd
                ? `Preparing ${activeRail.chain} payment…`
                : `Generating ${activeRail.chain} deposit address…`}
            </span>
          </>
        ) : (
          <>
            <span>
              {lockedAmountUsd
                ? `Pay ${Number(amount).toFixed(2)} ${activeRail.token} on ${activeRail.chain}`
                : `Get ${activeRail.chain} (${activeRail.token}) deposit address`}
            </span>
            <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>
    </div>
  );
}
