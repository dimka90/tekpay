'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import {
  BscBridgeTxError,
  connectTronLink,
  executeBscToMeBridgeOnChain,
  executeTronToMeBridgeOnChain,
  getTronLinkAddress,
  hexToMeBech32,
  isTronLinkInstalled,
  MIN_BRIDGE_AMOUNT,
  normalizeBridgeAmountInput,
  parseMeBridgeDestination,
  type BridgeChain,
  type BridgeTokenSymbol,
  type ExecuteBscBridgeResult,
} from '@/lib/me-bridge';
import { explorerAddressUrl } from '@/lib/me-network';
import { formatWalletError } from '@/lib/wallet-errors';
import { MultichainDepositView } from './multichain-deposit-view';

export type DepositCryptoChain = 'me' | 'any-chain' | BridgeChain;

interface BridgeTelemetryResponse {
  ok: boolean;
  pool?: {
    contractAddress: string;
    tronContractAddress: string;
    bscChainId: number;
    bscPool: { usdt: number | null; usdc: number | null };
    tronPool: { usdt: number | null; usdc: number | null };
    nonceLag: number | null;
    activeRelayers: number;
    relayerHealthy: boolean;
    tronNonceLag: number | null;
    tronActiveRelayers: number;
    tronRelayerHealthy: boolean;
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
  tronBalances?: {
    address: string;
    usdt: string | null;
    usdc: string | null;
    usdtMax: string | null;
    usdcMax: string | null;
    trx: string | null;
    degraded: boolean;
  } | null;
}

interface PersistedBridgeReceipt extends ExecuteBscBridgeResult {
  wallet: string;
  createdAtIso: string;
}

const BRIDGE_RECEIPT_STORAGE_KEY = 'tekpay.bridge.lastReceipt.v2';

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
    // Ignore storage quota errors
  }
}

function shortAddr(addr: string): string {
  if (addr.length <= 16) return addr;
  return `${addr.slice(0, 10)}…${addr.slice(-6)}`;
}

export function InlineMetaEarthBridgePanel({
  initialChain = 'me',
  showTitle = true,
}: {
  initialChain?: DepositCryptoChain;
  showTitle?: boolean;
} = {}) {
  const {
    address,
    authMode,
    managedMeAddress,
    mainnetUsdtBalance,
    mainnetUsdcBalance,
    mainnetMecBalance,
    connectInjectedWallet,
    connectWithPrivy,
    ensureBscMainnet,
    getBscWalletClient,
    addActivity,
    refreshBalances,
  } = useTekPayWallet();

  const [chain, setChain] = useState<DepositCryptoChain>(initialChain);
  const [meToken, setMeToken] = useState<'MEC' | 'USDT' | 'USDC'>('MEC');
  const [meQrSvg, setMeQrSvg] = useState<string>('');
  const [copiedMeAddr, setCopiedMeAddr] = useState(false);
  const [copiedBscAddr, setCopiedBscAddr] = useState(false);
  const [checkingMe, setCheckingMe] = useState(false);
  const [meCheckNote, setMeCheckNote] = useState<string | null>(null);
  const [token, setToken] = useState<BridgeTokenSymbol>('USDT');
  const [amountInput, setAmountInput] = useState('10');
  const [destInput, setDestInput] = useState('');
  const [destTouched, setDestTouched] = useState(false);
  const [customDestConfirmed, setCustomDestConfirmed] = useState(false);

  const [tronAddress, setTronAddress] = useState<string | null>(null);
  const [tronInstalled, setTronInstalled] = useState(false);

  const [telemetry, setTelemetry] = useState<BridgeTelemetryResponse | null>(null);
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
  const activeWalletKey = chain === 'tron' ? tronAddress || address : address;
  const userMeAddress = managedMeAddress || (address ? hexToMeBech32(address) : null);

  useEffect(() => {
    if (!userMeAddress) {
      setMeQrSvg('');
      return;
    }
    let alive = true;
    QRCode.toString(userMeAddress, {
      type: 'svg',
      margin: 1,
      width: 140,
      color: { dark: '#0d1117', light: '#ffffff' },
    })
      .then((svg) => {
        if (alive) setMeQrSvg(svg);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [userMeAddress]);

  async function copyUserMeAddress() {
    if (!userMeAddress) return;
    try {
      await navigator.clipboard.writeText(userMeAddress);
      setCopiedMeAddr(true);
      window.setTimeout(() => setCopiedMeAddr(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  async function copyUserBscAddress() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopiedBscAddr(true);
      window.setTimeout(() => setCopiedBscAddr(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  // Detect TronLink availability and connected TRON address on client
  useEffect(() => {
    setTronInstalled(isTronLinkInstalled());
    setTronAddress(getTronLinkAddress());
  }, [chain]);

  useEffect(() => {
    setReceipt(readPersistedReceipt(activeWalletKey));
  }, [activeWalletKey]);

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
      const params = new URLSearchParams();
      if (address) params.set('wallet', address);
      if (tronAddress) params.set('tronWallet', tronAddress);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(`/api/me/bridge${qs}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      const data = (await res.json()) as BridgeTelemetryResponse;
      if (seq !== reqSeqRef.current) return;
      if (data?.ok) {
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
  }, [address, tronAddress]);

  useEffect(() => {
    void loadTelemetry();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadTelemetry]);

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

  const pool = telemetry?.pool;
  const bscBalances = telemetry?.walletBalances?.bsc;
  const tronBalances = telemetry?.tronBalances;
  const meMainnetBalances = telemetry?.walletBalances?.meMainnet;
  const meHubDegraded = Boolean(telemetry?.walletBalances?.degraded?.meHub);

  const availableStr =
    chain === 'bsc'
      ? token === 'USDT'
        ? bscBalances?.usdt ?? null
        : bscBalances?.usdc ?? null
      : token === 'USDT'
        ? tronBalances?.usdt ?? null
        : tronBalances?.usdc ?? null;

  const maxStr =
    chain === 'bsc'
      ? token === 'USDT'
        ? bscBalances?.usdtMax ?? null
        : bscBalances?.usdcMax ?? null
      : token === 'USDT'
        ? tronBalances?.usdtMax ?? null
        : tronBalances?.usdcMax ?? null;

  const availableNum = availableStr !== null ? Number(availableStr) || 0 : 0;
  const gasStr =
    chain === 'bsc'
      ? bscBalances?.bnb !== null && bscBalances?.bnb !== undefined
        ? `${bscBalances.bnb} BNB`
        : null
      : tronBalances?.trx !== null && tronBalances?.trx !== undefined
        ? `${tronBalances.trx} TRX`
        : null;

  const relayerLagWarning = Boolean(
    pool?.live &&
      (chain === 'bsc' ? !pool.relayerHealthy : !pool.tronRelayerHealthy)
  );

  async function handleConnectTron() {
    setError(null);
    setErrorTxUrl(null);
    const res = await connectTronLink();
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setTronInstalled(true);
    setTronAddress(res.address);
  }

  async function handleBridgeSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setErrorTxUrl(null);

    if (!parsedAmount.ok) {
      setError(
        parsedAmount.error.includes('Minimum')
          ? `Minimum deposit is ${MIN_BRIDGE_AMOUNT} ${token}.`
          : parsedAmount.error
      );
      return;
    }
    if (!parsedDest || !parsedDest.ok) {
      setError(
        parsedDest && !parsedDest.ok
          ? parsedDest.error
          : 'Enter a valid ME Pass (me1…) or 0x… address.'
      );
      return;
    }
    if (isCustomDestination && !customDestConfirmed) {
      setError('Confirm you control the recipient address on ME Network Mainnet.');
      return;
    }

    if (chain === 'tron') {
      if (!tronAddress) {
        await handleConnectTron();
        return;
      }
      setBusy(true);
      setStepLabel('Connecting TronLink…');
      try {
        const res = await executeTronToMeBridgeOnChain({
          token,
          amount: parsedAmount.normalized,
          destinationInput: destInput,
          onStatus: (s) => setStepLabel(s),
          onSubmitted: (txHash, explorerUrl) => {
            writePersistedReceipt({
              chain: 'tron',
              status: 'pending',
              txHash,
              bscScanUrl: explorerUrl,
              explorerUrl,
              explorerLabel: 'TronScan',
              symbol: token,
              amount: parsedAmount.numeric,
              amountDisplay: parsedAmount.normalized,
              destination: parsedDest.dest,
              wallet: tronAddress,
              createdAtIso: new Date().toISOString(),
            });
          },
        });
        const finalRec: PersistedBridgeReceipt = {
          ...res,
          wallet: tronAddress,
          createdAtIso: new Date().toISOString(),
        };
        writePersistedReceipt(finalRec);
        setReceipt(finalRec);
        addActivity({
          title: `Deposit ${res.symbol} (TRON)`,
          subtitle: `TRON → ME Mainnet (${shortAddr(res.destination.meAddress)})`,
          amountLabel: `${res.amountDisplay} ${res.symbol} (Mainnet)`,
          direction: 'in',
          status: 'Deposit Submitted',
          txHash: res.txHash,
          explorerUrl: res.explorerUrl,
          explorerLabel: 'TronScan',
        });
        void loadTelemetry();
      } catch (err) {
        if (err instanceof BscBridgeTxError) {
          if (err.reverted) writePersistedReceipt(null);
          setError(err.message);
          setErrorTxUrl(err.explorerUrl || null);
        } else {
          setError(
            formatWalletError(err, 'TRON deposit could not be completed.', {
              chainName: 'TRON',
              gasSymbol: 'TRX',
            })
          );
        }
      } finally {
        setBusy(false);
        setStepLabel(null);
      }
      return;
    }

    // BNB Smart Chain (BEP-20) path
    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }
    if (!canSignEvm) {
      await connectInjectedWallet();
      return;
    }

    if (availableStr !== null && parsedAmount.numeric > availableNum) {
      setError(
        `Insufficient ${token} on BNB Smart Chain. Your wallet holds ${availableStr} ${token} (need ${parsedAmount.normalized} ${token}). Send BEP-20 ${token} + a small amount of BNB for gas to ${shortAddr(address)}, or connect MetaMask.`
      );
      return;
    }

    setBusy(true);
    setStepLabel('Switching to BNB Chain…');
    try {
      const switched = await ensureBscMainnet();
      if (!switched) {
        throw new Error('Approve switching to BNB Smart Chain (Chain ID 56) in your wallet to deposit.');
      }
      const wc = await getBscWalletClient();
      if (!wc) {
        throw new Error('Connect MetaMask or Privy wallet to deposit from BNB Chain.');
      }

      const res = await executeBscToMeBridgeOnChain({
        walletClient: wc,
        account: address,
        token,
        amount: parsedAmount.normalized,
        destinationInput: destInput,
        onStatus: (s) => setStepLabel(s),
        onSubmitted: (txHash, bscScanUrl) => {
          writePersistedReceipt({
            chain: 'bsc',
            status: 'pending',
            txHash,
            bscScanUrl,
            explorerUrl: bscScanUrl,
            explorerLabel: 'BscScan',
            symbol: token,
            amount: parsedAmount.numeric,
            amountDisplay: parsedAmount.normalized,
            destination: parsedDest.dest,
            wallet: address,
            createdAtIso: new Date().toISOString(),
          });
        },
      });

      const finalRec: PersistedBridgeReceipt = {
        ...res,
        wallet: address,
        createdAtIso: new Date().toISOString(),
      };
      writePersistedReceipt(finalRec);
      setReceipt(finalRec);
      addActivity({
        title: `Deposit ${res.symbol} (BNB Chain)`,
        subtitle: `BNB Chain → ME Mainnet (${shortAddr(res.destination.meAddress)})`,
        amountLabel: `${res.amountDisplay} ${res.symbol} (Mainnet)`,
        direction: 'in',
        status: 'Deposit Submitted',
        txHash: res.txHash,
        explorerUrl: res.explorerUrl,
        explorerLabel: 'BscScan',
      });
      void loadTelemetry();
    } catch (err) {
      if (err instanceof BscBridgeTxError) {
        if (err.reverted) writePersistedReceipt(null);
        setError(err.message);
        setErrorTxUrl(err.explorerUrl || null);
      } else {
        setError(
          formatWalletError(err, 'BNB Chain deposit could not be completed.', {
            chainName: 'BNB Smart Chain (Chain ID 56)',
            gasSymbol: 'BNB',
          })
        );
      }
    } finally {
      setBusy(false);
      setStepLabel(null);
    }
  }

  const explorerName = chain === 'bsc' ? 'BscScan' : 'TronScan';
  const meAccountExplorerUrl = userMeAddress
    ? explorerAddressUrl(userMeAddress, 'mainnet')
    : null;

  async function handleCheckMeDeposit() {
    setCheckingMe(true);
    setMeCheckNote(null);
    try {
      await Promise.all([refreshBalances(), loadTelemetry()]);
      setMeCheckNote('Balance checked — live ME Network Mainnet balances are up to date.');
    } finally {
      setCheckingMe(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Clean Top Row: Title + ME Network | BNB Chain | TRON Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {showTitle ? (
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[#0f172a]">
              {chain === 'me'
                ? 'Deposit MEC / USDT / USDC'
                : chain === 'any-chain'
                  ? 'Deposit from any chain or exchange'
                  : chain === 'bsc'
                    ? 'Bridge USDT / USDC from BNB Chain'
                    : 'Bridge USDT / USDC from TRON'}
            </h2>
            <span className="rounded-md bg-[#f1f5f9] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#475569]">
              Mainnet
            </span>
          </div>
        ) : (
          <span className="rounded-md bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-semibold text-[#475569]">
            Mainnet · Real funds
          </span>
        )}

        <div
          role="group"
          aria-label="Deposit network"
          className="inline-grid grid-cols-4 rounded-lg bg-[#eef1f5] p-0.5 text-xs"
        >
          {(
            [
              { id: 'me', label: 'ME Network' },
              { id: 'any-chain', label: 'Any Chain' },
              { id: 'bsc', label: 'BNB Chain' },
              { id: 'tron', label: 'TRON' },
            ] as const
          ).map((net) => (
            <button
              key={net.id}
              type="button"
              aria-pressed={chain === net.id}
              onClick={() => {
                setChain(net.id);
                setError(null);
                setErrorTxUrl(null);
                setMeCheckNote(null);
              }}
              className={`rounded-md px-2 sm:px-2.5 py-1 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                chain === net.id
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              {net.label}
            </button>
          ))}
        </div>
      </div>

      {chain === 'any-chain' ? (
        <MultichainDepositView />
      ) : chain === 'me' ? (
        <div className="space-y-4">
          {/* Quiet Live Status Bar */}
          <div className="rounded-xl bg-[#f8f9fb] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#0f172a]">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-emerald-500"
              />
              <span>ME Network Mainnet · Direct transfer</span>
            </span>

            <div className="flex items-center gap-2">
              {meAccountExplorerUrl && (
                <a
                  href={meAccountExplorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#0f4c81] hover:underline"
                >
                  <span>ME Explorer</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              <button
                type="button"
                disabled={checkingMe || loadingTelemetry}
                onClick={() => void handleCheckMeDeposit()}
                aria-label="Refresh ME Network balances"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#64748b] hover:bg-black/5 hover:text-[#0f172a] cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${checkingMe || loadingTelemetry ? 'animate-spin' : ''}`}
                />
              </button>
            </div>
          </div>

          {/* Native Token Picker (MEC default) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#525d6d]">
              Token to deposit
            </span>
            <div
              role="group"
              aria-label="ME Network token"
              className="inline-grid grid-cols-3 rounded-lg bg-[#eef1f5] p-0.5 text-xs"
            >
              {(['MEC', 'USDT', 'USDC'] as const).map((sym) => (
                <button
                  key={sym}
                  type="button"
                  aria-pressed={meToken === sym}
                  onClick={() => setMeToken(sym)}
                  className={`rounded-md px-3 py-1 font-semibold transition-colors cursor-pointer ${
                    meToken === sym
                      ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                      : 'text-[#525d6d] hover:text-[#0f172a]'
                  }`}
                >
                  {sym}
                </button>
              ))}
            </div>
          </div>

          {!address || !userMeAddress ? (
            <div className="rounded-xl bg-[#f8f9fb] p-6 text-center space-y-3">
              <p className="text-xs text-[#525d6d]">
                Sign in to get your personal ME Network Mainnet address for MEC, USDT, and USDC deposits.
              </p>
              <button
                type="button"
                onClick={connectWithPrivy}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>Sign in to deposit {meToken}</span>
              </button>
            </div>
          ) : (
            <>
              <div className="rounded-xl bg-[#f8f9fb] p-4 flex flex-col sm:flex-row items-center gap-4">
                <div className="shrink-0 rounded-xl bg-white p-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.06)]">
                  {meQrSvg ? (
                    <div
                      className="h-[118px] w-[118px] [&>svg]:h-full [&>svg]:w-full"
                      dangerouslySetInnerHTML={{ __html: meQrSvg }}
                    />
                  ) : (
                    <div className="h-[118px] w-[118px] rounded-lg bg-[#f3f5f8]" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2.5 w-full">
                  <div>
                    <p className="text-[11.5px] font-semibold text-[#525d6d]">
                      Your ME Network address ({meToken})
                    </p>
                    <button
                      type="button"
                      onClick={() => void copyUserMeAddress()}
                      className="mt-1.5 w-full flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5 text-left font-mono text-xs font-semibold text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.05)] hover:bg-[#fcfdff] transition-colors cursor-pointer"
                    >
                      <span className="truncate">{userMeAddress}</span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-sans font-semibold text-[#0f4c81] shrink-0">
                        {copiedMeAddr ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="text-emerald-700">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </span>
                    </button>
                  </div>

                  <p className="text-[12px] leading-relaxed text-[#525d6d]">
                    Send <strong className="font-semibold text-[#0f172a]">{meToken}</strong> directly from ME Pass or any ME Network wallet to this address. Funds credit to your Live balance in ~6 seconds.
                  </p>

                  <p className="text-[11.5px] text-[#64748b] tabular-nums">
                    Live balance:{' '}
                    <strong className="font-sans font-semibold text-[#0f172a]">
                      {mainnetMecBalance} MEC · {mainnetUsdtBalance} USDT
                      {Number(mainnetUsdcBalance || 0) > 0
                        ? ` · ${mainnetUsdcBalance} USDC`
                        : ''}
                    </strong>
                  </p>
                </div>
              </div>

              {meCheckNote && (
                <p className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{meCheckNote}</span>
                </p>
              )}

              <div className="pt-2 border-t border-[#f1f3f6] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-[11.5px] text-[#64748b]">
                  Real mainnet funds · Direct ME Network transfer · ~6 sec
                </p>

                <button
                  type="button"
                  disabled={checkingMe}
                  onClick={() => void handleCheckMeDeposit()}
                  className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {checkingMe ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  <span>{checkingMe ? 'Checking…' : 'I have sent it'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          {/* Quiet Single-Line Live Status Bar */}
          <div className="rounded-xl bg-[#f8f9fb] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#0f172a]">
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
                <span>
                  {chain === 'bsc'
                    ? 'Bridges from your connected wallet — requires USDT/USDC + a little BNB for gas'
                    : 'Bridges from your connected TronLink wallet — requires USDT/USDC + a little TRX for gas'}
                </span>
              </span>
              {chain === 'tron' && tronAddress && (
                <span className="font-mono text-[11.5px] text-[#525d6d]">
                  {shortAddr(tronAddress)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setChain('me');
                  setMeToken('MEC');
                  setError(null);
                  setErrorTxUrl(null);
                }}
                className="text-[11.5px] font-semibold text-[#0f4c81] hover:underline cursor-pointer"
              >
                Deposit MEC instead?
              </button>
              <button
                type="button"
                disabled={loadingTelemetry}
                onClick={() => void loadTelemetry()}
                aria-label="Refresh balances"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#64748b] hover:bg-black/5 hover:text-[#0f172a] cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingTelemetry ? 'animate-spin' : ''}`}
                />
              </button>
            </div>
          </div>

          {relayerLagWarning && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2"
            >
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                ME Network settlement looks delayed right now. Wait a few minutes
                before depositing.
              </span>
            </div>
          )}

          {/* Confirmed / Pending Receipt */}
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
                <div className="min-w-0 flex-1 space-y-1">
                  <p
                    className={`font-semibold ${
                      receipt.status === 'pending'
                        ? 'text-amber-950'
                        : 'text-emerald-900'
                    }`}
                  >
                    {receipt.status === 'pending'
                      ? `Deposit submitted (${receipt.amountDisplay} ${receipt.symbol}) — confirming`
                      : `Deposited ${receipt.amountDisplay} ${receipt.symbol} from ${receipt.chain === 'tron' ? 'TRON' : 'BNB Chain'}`}
                  </p>
                  <p
                    className={
                      receipt.status === 'pending'
                        ? 'text-amber-900'
                        : 'text-emerald-800'
                    }
                  >
                    {receipt.status === 'pending'
                      ? `Confirming transfer to ${shortAddr(receipt.destination.meAddress)} on ME Mainnet.`
                      : `Arriving at ${shortAddr(receipt.destination.meAddress)} on ME Mainnet in ~1–2 min.`}
                  </p>
                  {address &&
                    receipt.destination.hexAddress.toLowerCase() ===
                      address.toLowerCase() && (
                      <p className="text-[11.5px] text-[#0f172a] tabular-nums">
                        ME balance:{' '}
                        <strong>
                          {meHubDegraded || !meMainnetBalances
                            ? '—'
                            : `${meMainnetBalances.mec ?? '0.0000'} MEC · ${meMainnetBalances.usdt ?? '0.00'} USDT · ${meMainnetBalances.usdc ?? '0.00'} USDC`}
                        </strong>
                      </p>
                    )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                {meAccountExplorerUrl && (
                  <a
                    href={meAccountExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
                  >
                    <span>View on ME Explorer</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <button
                  type="button"
                  disabled={loadingTelemetry}
                  onClick={() => void loadTelemetry()}
                  className="font-semibold text-[#0f172a] hover:underline cursor-pointer disabled:opacity-50"
                >
                  {loadingTelemetry ? 'Refreshing…' : 'Refresh balance'}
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
                  Deposit more
                </button>
              </div>
            </div>
          ) : (
            <form noValidate onSubmit={(e) => void handleBridgeSubmit(e)} className="space-y-4">
              {/* Amount + Token Selector */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label
                    htmlFor="bridge-amount-input"
                    className="font-semibold text-[#525d6d]"
                  >
                    Amount
                  </label>
                  {(chain === 'bsc' ? Boolean(address) : Boolean(tronAddress)) && (
                    <div className="flex items-center gap-2 text-[11.5px] text-[#64748b] tabular-nums">
                      <span>
                        Balance:{' '}
                        <strong className="font-sans font-semibold text-[#0f172a]">
                          {availableStr !== null ? `${availableStr} ${token}` : '—'}
                        </strong>
                        {gasStr ? ` · ${gasStr}` : ''}
                      </span>
                      {maxStr && availableNum >= MIN_BRIDGE_AMOUNT && (
                        <button
                          type="button"
                          onClick={() => {
                            setAmountInput(maxStr);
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

                <div
                  className={`flex items-center rounded-xl border bg-[#f8f9fb] p-1.5 focus-within:bg-white focus-within:ring-[3px] transition-[border-color,box-shadow,background-color] duration-150 ${
                    amountInput.trim() && !parsedAmount.ok
                      ? 'border-[#fca5a5] focus-within:border-[#dc2626] focus-within:ring-[#dc2626]/10'
                      : 'border-[#e2e8f0] focus-within:border-[#0d1117] focus-within:ring-[#0d1117]/[0.07]'
                  }`}
                >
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
                    className="flex-1 min-w-0 border-0 bg-transparent px-2.5 py-1.5 text-base font-sans font-bold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums focus:outline-none"
                  />
                  <div
                    role="group"
                    aria-label="Deposit token"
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

                {amountInput.trim() !== '' && !parsedAmount.ok && (
                  <p role="alert" className="text-[11.5px] font-medium text-[#b91c1c]">
                    {parsedAmount.error.includes('Minimum')
                      ? `Minimum deposit is ${MIN_BRIDGE_AMOUNT} ${token} on ${chain === 'bsc' ? 'BNB Chain' : 'TRON'}.`
                      : parsedAmount.error}
                  </p>
                )}

                {parsedAmount.ok &&
                  availableStr !== null &&
                  parsedAmount.numeric > availableNum && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f8f9fb] border border-[#e2e8f0] px-3 py-2 text-[11.5px] text-[#475569]">
                      <span>
                        Your connected wallet has{' '}
                        <strong className="font-semibold text-[#0f172a]">
                          {availableStr} {token}
                        </strong>
                        {gasStr ? ` · ${gasStr}` : ''} on {chain === 'bsc' ? 'BNB Chain' : 'TRON'}.
                        {chain === 'bsc' && address
                          ? ` Send ${token} + a little BNB for gas to this address first, or switch to MetaMask.`
                          : ` Add ${token} + a little TRX for gas in TronLink to bridge.`}
                      </span>
                      {chain === 'bsc' && address && (
                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            type="button"
                            onClick={() => void copyUserBscAddress()}
                            className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                          >
                            {copiedBscAddr ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-600" />
                                <span className="text-emerald-700">Copied {shortAddr(address)}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copy {shortAddr(address)}</span>
                              </>
                            )}
                          </button>
                          {authMode === 'privy' && (
                            <button
                              type="button"
                              onClick={() => void connectInjectedWallet()}
                              className="font-semibold text-[#0f172a] hover:underline cursor-pointer"
                            >
                              Use MetaMask
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
              </div>

              {/* Recipient */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label
                    htmlFor="bridge-dest-input"
                    className="font-semibold text-[#525d6d]"
                  >
                    Recipient (ME Pass)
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
                  placeholder="me1… or 0x… address"
                  className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
                {parsedDest?.ok ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#64748b]">
                      <span className="font-mono text-[#334155]">
                        → {shortAddr(parsedDest.dest.meAddress)}
                      </span>
                      {meMainnetBalances &&
                        address &&
                        parsedDest.dest.hexAddress.toLowerCase() ===
                          address.toLowerCase() && (
                          <span className="font-sans tabular-nums shrink-0">
                            ME balance:{' '}
                            {meHubDegraded
                              ? '—'
                              : `${meMainnetBalances.mec ?? '0.0000'} MEC · ${meMainnetBalances.usdt ?? '0.00'} USDT${Number(meMainnetBalances.usdc || 0) > 0 ? ` · ${meMainnetBalances.usdc} USDC` : ''}`}
                          </span>
                        )}
                    </div>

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
                            {shortAddr(parsedDest.dest.meAddress)}
                          </code>{' '}
                          on ME Mainnet (not an exchange deposit address).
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
                        <span>Inspect on {explorerName}</span>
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

              {/* Clean Single-Line Footer + Action Button */}
              <div className="pt-2 border-t border-[#f1f3f6] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-[11.5px] text-[#64748b]">
                  Real mainnet funds · Min {MIN_BRIDGE_AMOUNT} {token} · ~1–2 min
                </p>

                {chain === 'tron' ? (
                  tronAddress ? (
                    <button
                      type="submit"
                      disabled={
                        busy ||
                        !parsedDest?.ok ||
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
                          : `Bridge${parsedAmount.ok ? ` ${parsedAmount.normalized}` : ''} ${token}`}
                      </span>
                    </button>
                  ) : tronInstalled ? (
                    <button
                      type="button"
                      onClick={() => void handleConnectTron()}
                      className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      <span>Connect TronLink</span>
                    </button>
                  ) : (
                    <a
                      href="https://www.tronlink.org/"
                      target="_blank"
                      rel="noreferrer"
                      className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors"
                    >
                      <span>Install TronLink</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )
                ) : canSignEvm ? (
                  <button
                    type="submit"
                    disabled={
                      busy ||
                      !parsedDest?.ok ||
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
                        : `Bridge${parsedAmount.ok ? ` ${parsedAmount.normalized}` : ''} ${token}`}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void connectInjectedWallet()}
                    className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    <span>Connect MetaMask</span>
                  </button>
                )}
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
