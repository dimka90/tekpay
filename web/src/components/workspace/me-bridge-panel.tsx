'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import {
  BscBridgeTxError,
  bscScanAddressUrl,
  executeBscToMeBridgeOnChain,
  ME_BSC_BRIDGE_CONTRACT,
  MIN_BRIDGE_AMOUNT,
  normalizeBridgeAmountInput,
  parseMeBridgeDestination,
  type BridgeTokenSymbol,
  type ExecuteBscBridgeResult,
} from '@/lib/me-bridge';
import { formatWalletError } from '@/lib/wallet-errors';

interface BridgeTelemetryResponse {
  ok: boolean;
  pool?: {
    contractAddress: string;
    bscChainId: number;
    bscPool: { usdt: number | null; usdc: number | null };
    tronPool: { usdt: number | null; usdc: number | null };
    lastObservedBscBlock: number | null;
    lastObservedEventNonce: number | null;
    bscContractEventNonce: number | null;
    nonceLag: number | null;
    activeRelayers: number;
    relayerHealthy: boolean;
    live: boolean;
  };
  walletBalances?: {
    wallet: string;
    meAddress: string | null;
    bsc: {
      usdt: string | null;
      usdc: string | null;
      usdtMax: string | null;
      usdcMax: string | null;
      bnb: string | null;
    };
    meMainnet: {
      usdt: string | null;
      usdc: string | null;
      mec: string | null;
    };
    degraded: {
      bscRpc: boolean;
      meHub: boolean;
    };
  } | null;
}

interface PersistedBridgeReceipt extends ExecuteBscBridgeResult {
  wallet: string;
  createdAtIso: string;
}

const BRIDGE_RECEIPT_STORAGE_KEY = 'tekpay.bridge.lastReceipt.v1';

function readPersistedReceipt(wallet?: string | null): PersistedBridgeReceipt | null {
  if (typeof window === 'undefined' || !wallet) return null;
  try {
    const raw = window.localStorage.getItem(BRIDGE_RECEIPT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedBridgeReceipt;
    if (
      !parsed?.txHash ||
      !parsed?.wallet ||
      parsed.wallet.toLowerCase() !== wallet.toLowerCase()
    ) {
      return null;
    }
    // Keep persisted receipts for up to 24 hours
    const ageMs = Date.now() - Date.parse(parsed.createdAtIso || '');
    if (!Number.isFinite(ageMs) || ageMs > 24 * 60 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writePersistedReceipt(receipt: PersistedBridgeReceipt | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!receipt) {
      window.localStorage.removeItem(BRIDGE_RECEIPT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(BRIDGE_RECEIPT_STORAGE_KEY, JSON.stringify(receipt));
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function InlineMetaEarthBridgePanel() {
  const {
    address,
    authMode,
    connectInjectedWallet,
    connectWithPrivy,
    ensureBscMainnet,
    getBscWalletClient,
    addActivity,
  } = useTekPayWallet();

  const [token, setToken] = useState<BridgeTokenSymbol>('USDT');
  const [amountInput, setAmountInput] = useState('10');
  const [destInput, setDestInput] = useState('');
  const [destTouched, setDestTouched] = useState(false);
  const [customDestConfirmed, setCustomDestConfirmed] = useState(false);

  const [telemetry, setTelemetry] = useState<BridgeTelemetryResponse | null>(
    null
  );
  const [loadingTelemetry, setLoadingTelemetry] = useState(true);

  const [busy, setBusy] = useState(false);
  const [stepLabel, setStepLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorTxUrl, setErrorTxUrl] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PersistedBridgeReceipt | null>(null);

  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const canSignEvm = Boolean(
    address && (authMode === 'wallet' || authMode === 'privy')
  );

  // Hydrate persisted real-mainnet bridge receipt for connected wallet (survives refresh)
  useEffect(() => {
    setReceipt(readPersistedReceipt(address));
  }, [address]);

  // Default destination to user's own connected address (unless manually edited)
  useEffect(() => {
    if (address && !destTouched) {
      setDestInput(address);
      setCustomDestConfirmed(false);
    }
  }, [address, destTouched]);

  const loadTelemetry = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoadingTelemetry(true);
    try {
      const qs = address ? `?wallet=${encodeURIComponent(address)}` : '';
      const res = await fetch(`/api/me/bridge${qs}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      const data = (await res.json()) as BridgeTelemetryResponse;
      if (seq !== reqSeqRef.current) return;
      if (data?.ok) {
        // Guard against stale wallet balance overwrite on rapid account switch
        if (
          data.walletBalances &&
          address &&
          data.walletBalances.wallet.toLowerCase() !== address.toLowerCase()
        ) {
          return;
        }
        setTelemetry(data);
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
    } finally {
      if (seq === reqSeqRef.current) {
        setLoadingTelemetry(false);
      }
    }
  }, [address]);

  useEffect(() => {
    void loadTelemetry();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadTelemetry]);

  // Auto-poll ME Mainnet balance every 15s (up to 2 min) while a bridge receipt is visible
  useEffect(() => {
    if (!receipt) return;
    let polls = 0;
    const interval = setInterval(() => {
      polls += 1;
      void loadTelemetry();
      if (polls >= 8) clearInterval(interval);
    }, 15_000);
    return () => clearInterval(interval);
  }, [receipt, loadTelemetry]);

  const parsedDest = destInput.trim()
    ? parseMeBridgeDestination(destInput)
    : null;
  const parsedAmount = normalizeBridgeAmountInput(amountInput);

  const isCustomDestination = Boolean(
    parsedDest?.ok &&
      address &&
      parsedDest.dest.hexAddress.toLowerCase() !== address.toLowerCase()
  );

  const bscBalances = telemetry?.walletBalances?.bsc;
  const meMainnetBalances = telemetry?.walletBalances?.meMainnet;
  const bscRpcDegraded = Boolean(telemetry?.walletBalances?.degraded?.bscRpc);
  const meHubDegraded = Boolean(telemetry?.walletBalances?.degraded?.meHub);

  const bscAvailableStr =
    token === 'USDT' ? bscBalances?.usdt ?? null : bscBalances?.usdc ?? null;
  const bscMaxStr =
    token === 'USDT' ? bscBalances?.usdtMax ?? null : bscBalances?.usdcMax ?? null;
  const bscAvailableNum = bscAvailableStr !== null ? Number(bscAvailableStr) || 0 : 0;
  const bscBnbStr = bscBalances?.bnb ?? null;

  const pool = telemetry?.pool;
  const relayerLagWarning = Boolean(
    pool && pool.live && !pool.relayerHealthy
  );

  async function handleBridgeSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setErrorTxUrl(null);

    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }
    if (!canSignEvm) {
      await connectInjectedWallet();
      return;
    }
    if (!parsedAmount.ok) {
      setError(
        parsedAmount.error.includes('Minimum')
          ? `Minimum Meta Earth Bridge transfer is ${MIN_BRIDGE_AMOUNT} ${token}.`
          : parsedAmount.error
      );
      return;
    }
    if (!parsedDest || !parsedDest.ok) {
      setError(
        parsedDest && !parsedDest.ok
          ? parsedDest.error
          : 'Enter a valid Meta Earth destination (me1… or 0x…).'
      );
      return;
    }
    if (isCustomDestination && !customDestConfirmed) {
      setError(
        'Confirm that you control the custom destination address on ME Network Mainnet.'
      );
      return;
    }

    setBusy(true);
    setStepLabel('Switching wallet to BNB Smart Chain…');
    try {
      const switched = await ensureBscMainnet();
      if (!switched) {
        throw new Error(
          'Please approve switching to BNB Smart Chain (Chain ID 56) to bridge.'
        );
      }
      const wc = await getBscWalletClient();
      if (!wc) {
        throw new Error(
          'Connect MetaMask or a Privy wallet to sign BNB Smart Chain transactions.'
        );
      }

      const res = await executeBscToMeBridgeOnChain({
        walletClient: wc,
        account: address,
        token,
        amount: parsedAmount.normalized,
        destinationInput: destInput,
        onStatus: (s) => setStepLabel(s),
        onSubmitted: (txHash, bscScanUrl) => {
          // Persist immediately on broadcast so refresh or timeout NEVER loses a real-asset tx hash
          const pendingRecord: PersistedBridgeReceipt = {
            status: 'pending',
            txHash,
            bscScanUrl,
            symbol: token,
            amount: parsedAmount.numeric,
            amountDisplay: parsedAmount.normalized,
            destination: parsedDest.dest,
            wallet: address,
            createdAtIso: new Date().toISOString(),
          };
          writePersistedReceipt(pendingRecord);
        },
      });

      const finalRecord: PersistedBridgeReceipt = {
        ...res,
        wallet: address,
        createdAtIso: new Date().toISOString(),
      };
      writePersistedReceipt(finalRecord);
      setReceipt(finalRecord);
      addActivity({
        title: `Meta Earth Bridge (${res.symbol})`,
        subtitle: `BSC Mainnet → ME Mainnet (${res.destination.meAddress.slice(0, 12)}…)`,
        amountLabel: `${res.amountDisplay} ${res.symbol} (Mainnet)`,
        direction: 'in',
        status: 'Bridge Submitted',
        txHash: res.txHash,
        explorerUrl: res.bscScanUrl,
        explorerLabel: 'BscScan',
      });
      void loadTelemetry();
    } catch (err) {
      if (err instanceof BscBridgeTxError) {
        if (err.reverted) {
          writePersistedReceipt(null);
        }
        setError(err.message);
        setErrorTxUrl(err.bscScanUrl || null);
      } else {
        setError(
          formatWalletError(err, 'Meta Earth Bridge transaction could not be completed.')
        );
      }
    } finally {
      setBusy(false);
      setStepLabel(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Unified Live Pool + Real Mainnet Status Strip (single cohesive block, no stacked boxes) */}
      <div className="rounded-xl bg-[#f8f9fb] border border-[#e8ecf2] divide-y divide-[#eaedf2] text-xs">
        <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0f172a]">
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  relayerLagWarning
                    ? 'bg-amber-500'
                    : pool?.live
                      ? 'bg-emerald-500'
                      : 'bg-[#94a3b8]'
                }`}
              />
              <span>BSC Pool</span>
            </span>
            <span className="font-mono font-semibold text-[#0f172a] tabular-nums">
              {pool && pool.bscPool.usdt !== null && pool.bscPool.usdc !== null
                ? `${pool.bscPool.usdt.toLocaleString('en-US')} USDT · ${pool.bscPool.usdc.toLocaleString('en-US')} USDC`
                : loadingTelemetry
                  ? 'Loading live pool…'
                  : 'BSC Mainnet Bridge'}
            </span>
            {pool && pool.activeRelayers > 0 && (
              <span className="text-[#64748b]">
                · {pool.activeRelayers} relayers
                {pool.nonceLag === 0 ? ' synced' : ''}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <a
              href={bscScanAddressUrl(ME_BSC_BRIDGE_CONTRACT)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#0f4c81] hover:underline"
            >
              <span>
                {ME_BSC_BRIDGE_CONTRACT.slice(0, 6)}…{ME_BSC_BRIDGE_CONTRACT.slice(-4)}
              </span>
              <ExternalLink className="h-3 w-3" />
            </a>
            <button
              type="button"
              disabled={loadingTelemetry}
              onClick={() => void loadTelemetry()}
              aria-label="Refresh bridge balances"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#64748b] hover:bg-black/5 hover:text-[#0f172a] cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingTelemetry ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>

        <p className="px-4 py-2 text-[11.5px] text-[#525d6d]">
          <strong className="font-semibold text-[#0f172a]">Real Mainnet transfer:</strong>{' '}
          Moves real BEP-20 USDT/USDC to{' '}
          <strong className="font-semibold text-[#0f172a]">ME Network Mainnet</strong>{' '}
          (separate from Testnet <span className="font-mono">tUSDT</span> balances).
        </p>
      </div>

      {/* Relayer lag / health warning if ME Hub orchestrators are lagging behind BSC contract */}
      {relayerLagWarning && (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2"
        >
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Meta Earth relayers appear delayed
            {pool?.nonceLag !== null && pool?.nonceLag !== undefined
              ? ` (${pool.nonceLag} events behind BSC)`
              : ''}. Check BscScan or try again in a few minutes before bridging real funds.
          </span>
        </div>
      )}

      {/* Confirmed or Submitted-Pending Bridge Receipt (persisted in localStorage) */}
      {receipt ? (
        <div
          className={`rounded-xl border p-4 space-y-3 text-xs ${
            receipt.status === 'pending'
              ? 'border-amber-200 bg-amber-50/70'
              : 'border-emerald-200 bg-emerald-50/70'
          }`}
        >
          <div className="flex items-start gap-2">
            {receipt.status === 'pending' ? (
              <Clock className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1">
              <p
                className={`font-semibold ${
                  receipt.status === 'pending'
                    ? 'text-amber-950'
                    : 'text-emerald-900'
                }`}
              >
                {receipt.status === 'pending'
                  ? `Bridge transaction submitted on BSC (${receipt.amountDisplay} ${receipt.symbol})`
                  : `Deposited ${receipt.amountDisplay} ${receipt.symbol} on BNB Smart Chain`}
              </p>
              <p
                className={`mt-0.5 ${
                  receipt.status === 'pending'
                    ? 'text-amber-900'
                    : 'text-emerald-800'
                }`}
              >
                {receipt.status === 'pending' ? (
                  <>
                    Your BSC transaction was broadcast and may still confirm. Check
                    BscScan before retrying so you don’t bridge twice. Destination:{' '}
                    <code className="font-mono break-all">
                      {receipt.destination.meAddress}
                    </code>
                    .
                  </>
                ) : (
                  <>
                    Meta Earth’s mainnet relayers will mint{' '}
                    <strong className="font-semibold">
                      {receipt.amountDisplay} {receipt.symbol}
                    </strong>{' '}
                    to{' '}
                    <code className="font-mono break-all">
                      {receipt.destination.meAddress}
                    </code>{' '}
                    on ME Network Mainnet (~1–2 minutes).
                  </>
                )}
              </p>

              {/* Live ME Mainnet balance right inside receipt view (auto-polls every 15s) */}
              {address &&
                receipt.destination.hexAddress.toLowerCase() ===
                  address.toLowerCase() && (
                  <p className="mt-2 font-mono text-[11.5px] text-[#0f172a] tabular-nums">
                    ME Mainnet balance:{' '}
                    <strong>
                      {meHubDegraded || !meMainnetBalances
                        ? 'Unavailable'
                        : `${meMainnetBalances.usdt ?? '—'} USDT · ${meMainnetBalances.usdc ?? '—'} USDC`}
                    </strong>
                  </p>
                )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <a
              href={receipt.bscScanUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
            >
              <span>View on BscScan</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            <button
              type="button"
              disabled={loadingTelemetry}
              onClick={() => void loadTelemetry()}
              className="font-semibold text-[#0f172a] hover:underline cursor-pointer disabled:opacity-50"
            >
              {loadingTelemetry ? 'Refreshing…' : 'Refresh ME Mainnet balance'}
            </button>
            <button
              type="button"
              onClick={() => {
                writePersistedReceipt(null);
                setReceipt(null);
                setError(null);
                setErrorTxUrl(null);
              }}
              className="font-medium text-[#525d6d] hover:text-[#0f172a] cursor-pointer ml-auto"
            >
              {receipt.status === 'pending' ? 'Dismiss & start new' : 'Bridge more'}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleBridgeSubmit(e)} className="space-y-4">
          {/* Unified Amount + BSC Token Selector */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label
                htmlFor="bridge-amount-input"
                className="font-semibold text-[#525d6d]"
              >
                Amount to bridge (BSC Mainnet)
              </label>
              {address && (
                <div className="flex items-center gap-2 text-[11.5px] text-[#64748b] tabular-nums">
                  <span>
                    BSC balance:{' '}
                    <strong className="font-mono font-semibold text-[#0f172a]">
                      {bscAvailableStr !== null ? `${bscAvailableStr} ${token}` : '—'}
                    </strong>{' '}
                    · {bscBnbStr !== null ? `${bscBnbStr} BNB` : '— BNB'}
                    {bscRpcDegraded ? ' (RPC degraded)' : ''}
                  </span>
                  {bscMaxStr && bscAvailableNum >= MIN_BRIDGE_AMOUNT && (
                    <button
                      type="button"
                      onClick={() => {
                        setAmountInput(bscMaxStr);
                        setError(null);
                        setErrorTxUrl(null);
                      }}
                      className="font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                    >
                      Max
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] p-1.5 focus-within:bg-white focus-within:border-[#0d1117] focus-within:ring-[3px] focus-within:ring-[#0d1117]/[0.07] transition-[border-color,box-shadow,background-color] duration-150">
              <input
                id="bridge-amount-input"
                type="number"
                min={MIN_BRIDGE_AMOUNT}
                step="any"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setError(null);
                  setErrorTxUrl(null);
                }}
                placeholder="10.00"
                className="flex-1 min-w-0 border-0 bg-transparent px-2.5 py-1.5 text-base font-mono font-bold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums focus:outline-none"
              />
              <div
                role="group"
                aria-label="BSC bridge token"
                className="inline-grid grid-cols-2 rounded-lg bg-[#e9edf3] p-0.5 shrink-0"
              >
                {(['USDT', 'USDC'] as const).map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    aria-pressed={token === sym}
                    onClick={() => {
                      setToken(sym);
                      setError(null);
                      setErrorTxUrl(null);
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      token === sym
                        ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                        : 'text-[#525d6d] hover:text-[#0f172a]'
                    }`}
                  >
                    {sym}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Destination on ME Network Mainnet */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label
                htmlFor="bridge-dest-input"
                className="font-semibold text-[#525d6d]"
              >
                Receive on ME Network Mainnet (me1… or 0x…)
              </label>
              {address && destInput.trim().toLowerCase() !== address.toLowerCase() && (
                <button
                  type="button"
                  onClick={() => {
                    setDestInput(address);
                    setDestTouched(false);
                    setCustomDestConfirmed(false);
                    setError(null);
                    setErrorTxUrl(null);
                  }}
                  className="text-[11.5px] font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                >
                  Use my wallet
                </button>
              )}
            </div>
            <input
              id="bridge-dest-input"
              type="text"
              value={destInput}
              onChange={(e) => {
                setDestTouched(true);
                setCustomDestConfirmed(false);
                setDestInput(e.target.value);
                setError(null);
                setErrorTxUrl(null);
              }}
              placeholder="me1… ME Pass address or 0x… wallet"
              className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
            />
            {parsedDest?.ok ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#525d6d]">
                  <span className="truncate">
                    ME Mainnet receiver:{' '}
                    <code className="font-mono font-semibold text-[#0f172a]">
                      {parsedDest.dest.meAddress}
                    </code>
                  </span>
                  {meMainnetBalances &&
                    address &&
                    parsedDest.dest.hexAddress.toLowerCase() ===
                      address.toLowerCase() && (
                      <span className="font-mono tabular-nums text-[#64748b] shrink-0">
                        Derived ME Mainnet:{' '}
                        {meHubDegraded
                          ? 'Unavailable'
                          : `${meMainnetBalances.usdt ?? '—'} USDT · ${meMainnetBalances.usdc ?? '—'} USDC`}
                      </span>
                    )}
                </div>

                {/* Explicit confirmation when sending real mainnet assets to a different address */}
                {isCustomDestination && (
                  <label className="flex items-start gap-2 rounded-lg bg-[#f8f9fb] border border-[#e2e8f0] px-3 py-2 text-[11.5px] text-[#334155] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={customDestConfirmed}
                      onChange={(e) => {
                        setCustomDestConfirmed(e.target.checked);
                        setError(null);
                      }}
                      className="mt-0.5 h-3.5 w-3.5 rounded border-[#cbd5e1] accent-[#0d1117]"
                    />
                    <span>
                      I control{' '}
                      <code className="font-mono font-semibold text-[#0f172a]">
                        {parsedDest.dest.meAddress.slice(0, 14)}…
                      </code>{' '}
                      on ME Network Mainnet (do not bridge directly to an exchange
                      deposit address or smart contract).
                    </span>
                  </label>
                )}
              </div>
            ) : parsedDest && !parsedDest.ok ? (
              <p role="alert" className="text-[11.5px] text-[#991b1b]">
                {parsedDest.error}
              </p>
            ) : null}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-xs text-[#991b1b] flex items-start justify-between gap-2"
            >
              <div className="space-y-1">
                <p>{error}</p>
                {errorTxUrl && (
                  <a
                    href={errorTxUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
                  >
                    <span>Inspect tx on BscScan</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setErrorTxUrl(null);
                }}
                aria-label="Dismiss error"
                className="shrink-0 inline-flex h-5 w-5 items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Action Row */}
          <div className="pt-2 border-t border-[#f1f3f6] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-[11.5px] text-[#64748b] flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[#0f4c81] shrink-0" />
              <span>
                Calls official Meta Earth{' '}
                <code className="font-mono text-[#0f172a]">sendToMe()</code> on BSC
                Mainnet (exact approval, min {MIN_BRIDGE_AMOUNT} {token}).
              </span>
            </p>

            {canSignEvm ? (
              <button
                type="submit"
                disabled={
                  busy ||
                  !parsedDest?.ok ||
                  !parsedAmount.ok ||
                  (isCustomDestination && !customDestConfirmed)
                }
                aria-busy={busy}
                className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-40 transition-colors cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="h-3.5 w-3.5" />
                )}
                <span>
                  {busy
                    ? stepLabel || 'Bridging…'
                    : `Bridge ${parsedAmount.ok ? parsedAmount.normalized : ''} ${token} to ME`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void connectInjectedWallet()}
                className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>Connect MetaMask to bridge</span>
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
