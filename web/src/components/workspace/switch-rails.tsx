'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import type { Address } from 'viem';
import { useTekPayWallet } from '@/components/wallet-provider';
import {
  BscBridgeTxError,
  hexToMeBech32,
  parseMeBridgeDestination,
  transferBscUsdtForSwitchOfframp,
} from '@/lib/me-bridge';
import {
  formatSwitchCurrency,
  getSwitchCountry,
  normalizeMobileMoneyPhone,
  type MobileMoneyNetworkOption,
  type SwitchCountryCode,
} from '@/lib/switch-countries';
import { explorerAddressUrl } from '@/lib/me-network';
import { formatWalletError } from '@/lib/wallet-errors';
import { SwitchCountryPicker } from './switch-country-picker';
import { MeWithdrawNairaView } from './me-withdraw-naira-view';

const COUNTRY_QUICK_AMOUNTS: Record<SwitchCountryCode, readonly number[]> = {
  NG: [1600, 5000, 15000, 50000],
  KE: [1500, 3000, 5000, 15000],
  GH: [150, 300, 750, 2000],
  UG: [45000, 100000, 250000, 500000],
  TZ: [30000, 75000, 150000, 500000],
  RW: [16000, 40000, 100000, 250000],
  ZM: [250, 500, 1500, 3000],
  CI: [650, 2500, 10000, 50000],
  SN: [6500, 15000, 50000, 100000],
  BJ: [6500, 15000, 50000, 100000],
};

interface SwitchBank {
  code: string;
  name: string;
}

interface SwitchQuote {
  country?: SwitchCountryCode;
  currency?: string;
  channel?: 'BANK' | 'MOBILEMONEY';
  rate: number;
  settlement: string;
  expiry: string | null;
  sourceAmount: number;
  sourceCurrency: string;
  destinationAmount: number;
  destinationCurrency: string;
}

interface ActiveOnrampSession {
  reference: string;
  country?: SwitchCountryCode;
  currency?: string;
  channel?: 'BANK' | 'MOBILEMONEY';
  sourceAmount?: number;
  amountNgn: number;
  expectedUsdt: number;
  rate: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
  paymentUrl?: string | null;
  note?: string[];
  expiresAt: string | null;
  userDestMe: string;
  deliveryMode: 'auto-bridge' | 'direct-bsc';
  switchStatus: 'waiting' | 'processing' | 'completed' | 'failed' | 'expired';
  bridgeStatus: 'idle' | 'bridging' | 'submitted' | 'bridged' | 'failed' | 'manual';
  bridgeTxHash: string | null;
  bridgeExplorerUrl: string | null;
  bridgeError: string | null;
  bridgedUsdt: string | null;
}

interface ActiveOfframpSession {
  reference: string;
  amountNgn: number;
  usdtAmount: number;
  bankName: string;
  accountName: string;
  accountNumber: string;
  txHash: string;
  bscScanUrl: string;
  status: 'waiting' | 'processing' | 'completed' | 'failed' | 'expired';
}

const ONRAMP_STORAGE_KEY = 'tekpay.switch.onramp.v1';
const OFFRAMP_STORAGE_KEY = 'tekpay.switch.offramp.v1';

function readStoredJson<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeStoredJson<T>(key: string, value: T | null) {
  if (typeof window === 'undefined') return;
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function isPastExpiry(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) && Date.now() >= ts;
}

function formatExpiry(iso: string | null): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCountdown(totalSec: number): string {
  const clamped = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function SwitchExpiryCountdown({
  expiresAt,
  stopped = false,
  compact = false,
  onExpired,
}: {
  expiresAt: string | null;
  stopped?: boolean;
  compact?: boolean;
  onExpired?: () => void;
}) {
  const targetMs = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  const validTarget = Number.isFinite(targetMs);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const expiredNotifiedRef = useRef(false);
  const onExpiredRef = useRef(onExpired);
  onExpiredRef.current = onExpired;

  useEffect(() => {
    expiredNotifiedRef.current = false;
    setNowMs(Date.now());
  }, [expiresAt]);

  useEffect(() => {
    if (!validTarget || stopped) return;
    if (Date.now() >= targetMs) {
      if (!expiredNotifiedRef.current) {
        expiredNotifiedRef.current = true;
        onExpiredRef.current?.();
      }
      return;
    }
    const id = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (now >= targetMs) {
        clearInterval(id);
        if (!expiredNotifiedRef.current) {
          expiredNotifiedRef.current = true;
          onExpiredRef.current?.();
        }
      }
    }, 1000);
    return () => clearInterval(id);
  }, [validTarget, targetMs, stopped]);

  if (!validTarget) return null;

  const remainingSec = Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
  const isExpired = remainingSec <= 0;
  const isUrgent = !isExpired && remainingSec <= 300;
  const clockLabel = formatExpiry(expiresAt);

  return (
    <div
      className={`${compact ? 'px-3.5 py-2.5' : 'px-4 py-3'} flex items-center justify-between gap-3 text-xs`}
    >
      <span className="text-[#525d6d]">Time remaining</span>
      <div className="flex items-center gap-2">
        {clockLabel && !isExpired && (
          <span className="text-[11px] text-[#94a3b8] tabular-nums">
            until {clockLabel}
          </span>
        )}
        {isExpired ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-[#fecaca] bg-[#fef2f2] px-2.5 py-0.5 text-[11px] font-semibold text-[#991b1b] tabular-nums">
            <Clock className="h-3 w-3" />
            <span>Expired</span>
          </span>
        ) : isUrgent ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 tabular-nums">
            <Clock className="h-3 w-3" />
            <span>{formatCountdown(remainingSec)}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-xs text-[#0f172a] tabular-nums">
            <Clock className="h-3.5 w-3.5 text-[#64748b]" />
            <span>{formatCountdown(remainingSec)}</span>
          </span>
        )}
      </div>
    </div>
  );
}

function shortAddr(addr: string): string {
  if (addr.length <= 18) return addr;
  return `${addr.slice(0, 10)}…${addr.slice(-6)}`;
}

// ---------------------------------------------------------------------------
// Live Switch Pan-African Deposit (10 Countries -> BSC USDT -> ME Mainnet)
// ---------------------------------------------------------------------------

export function SwitchLiveOnrampCard({
  autoBridgeReady,
  onOpenBscDeposit,
  headerSlot,
  initialCountry,
  initialAmount,
}: {
  autoBridgeReady: boolean;
  onOpenBscDeposit: () => void;
  headerSlot?: ReactNode;
  initialCountry?: SwitchCountryCode;
  initialAmount?: number | null;
}) {
  const uid = useId();
  const {
    address,
    managedMeAddress,
    authMode,
    fx,
    connectWithPrivy,
    addActivity,
    refreshBalances,
  } = useTekPayWallet();
  const hasRealWallet = Boolean(address && authMode !== 'guest');

  const startingCountry = initialCountry || 'NG';
  const [countryCode, setCountryCode] =
    useState<SwitchCountryCode>(startingCountry);
  const countryCfg = useMemo(() => getSwitchCountry(countryCode), [countryCode]);
  const liveNgRate = fx.switchOnrampRate || fx.rates.NGN || 1515;
  const [liveMinFiat, setLiveMinFiat] = useState<number | null>(null);
  const [liveMinUsd, setLiveMinUsd] = useState<number | null>(null);
  const effectiveMinAmount = useMemo(() => {
    if (liveMinFiat && liveMinFiat > 0) return liveMinFiat;
    if (countryCfg.code === 'NG') {
      return Math.max(countryCfg.minAmount, Math.ceil(liveNgRate));
    }
    return countryCfg.minAmount;
  }, [countryCfg, liveNgRate, liveMinFiat]);
  const effectiveMinUsd = liveMinUsd ?? countryCfg.minUsdExact;
  const minAmountLabel = `$${effectiveMinUsd} (≈ ${formatSwitchCurrency(effectiveMinAmount, countryCfg)})`;
  const [mobileProviders, setMobileProviders] = useState<MobileMoneyNetworkOption[]>(() => [
    ...getSwitchCountry(startingCountry).defaultNetworks,
  ]);
  const [mobileNetwork, setMobileNetwork] = useState<string>(
    () => getSwitchCountry(startingCountry).defaultNetworks[0]?.code || ''
  );
  const [mobileNumber, setMobileNumber] = useState('');
  const [amountFiat, setAmountFiat] = useState(() =>
    initialAmount && initialAmount > 0
      ? String(Math.round(initialAmount))
      : String(getSwitchCountry(startingCountry).defaultAmount)
  );
  const [destinationInput, setDestinationInput] = useState('');
  const [holderName, setHolderName] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [quote, setQuote] = useState<SwitchQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<ActiveOnrampSession | null>(null);
  const [countdownExpired, setCountdownExpired] = useState(false);
  const [polling, setPolling] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const loggedRefs = useRef<Set<string>>(new Set());
  const didAutoFillRef = useRef(false);
  const firstOnrampQuoteRef = useRef(true);

  // Restore active in-progress transfer session across reloads — auto-clear completed/expired/failed ones
  useEffect(() => {
    const saved = readStoredJson<ActiveOnrampSession>(ONRAMP_STORAGE_KEY);
    if (!saved || !saved.reference) return;
    const isUnpaidWaiting =
      saved.switchStatus === 'waiting' &&
      saved.bridgeStatus !== 'bridging' &&
      saved.bridgeStatus !== 'submitted' &&
      saved.bridgeStatus !== 'bridged';
    const isFinished =
      saved.bridgeStatus === 'bridged' ||
      (saved.deliveryMode === 'direct-bsc' && saved.switchStatus === 'completed');
    const isDeadSession =
      isFinished ||
      saved.switchStatus === 'expired' ||
      saved.switchStatus === 'failed' ||
      (isUnpaidWaiting && isPastExpiry(saved.expiresAt));
    if (isDeadSession) {
      writeStoredJson(ONRAMP_STORAGE_KEY, null);
      return;
    }
    setSession(saved);
  }, []);

  // Pre-fill TekPay managed ME Network wallet (so new deposits are 1-click withdrawable!)
  useEffect(() => {
    const legacyMe = address ? hexToMeBech32(address) : null;
    if (managedMeAddress) {
      setDestinationInput((prev) => {
        const trimmed = prev.trim();
        if (!trimmed || trimmed === legacyMe || trimmed === address) {
          return managedMeAddress;
        }
        return prev;
      });
      didAutoFillRef.current = true;
      return;
    }
    if (!address || didAutoFillRef.current) return;
    didAutoFillRef.current = true;
    setDestinationInput((prev) => (prev.trim() ? prev : legacyMe || address));
  }, [address, managedMeAddress]);

  // Fetch live Mobile Money providers when a MOBILEMONEY country is active
  useEffect(() => {
    if (countryCfg.channel !== 'MOBILEMONEY') {
      setMobileProviders([]);
      setMobileNetwork('');
      return;
    }
    let active = true;
    const defaults = [...countryCfg.defaultNetworks];
    setMobileProviders(defaults);
    setMobileNetwork((prev) =>
      defaults.some((d) => d.code === prev) ? prev : defaults[0]?.code || ''
    );
    fetch(`/api/switch/providers?country=${encodeURIComponent(countryCfg.code)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!active || !d.ok || !Array.isArray(d.providers) || d.providers.length === 0) {
          return;
        }
        const live = d.providers as MobileMoneyNetworkOption[];
        setMobileProviders(live);
        setMobileNetwork((prev) =>
          live.some((p) => p.code === prev) ? prev : live[0]?.code || ''
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [countryCfg]);

  // Live Switch Local Fiat -> USDT quote (immediate on first load / country switch, debounced on typing)
  useEffect(() => {
    if (session) return;
    const num = Number(amountFiat) || 0;
    if (num < effectiveMinAmount) {
      setQuote(null);
      setQuoteError(
        num > 0
          ? `Minimum live deposit for ${countryCfg.name} is ${minAmountLabel}.`
          : null
      );
      return;
    }

    let cancelled = false;
    setQuoteLoading(true);
    setQuoteError(null);
    const delay = firstOnrampQuoteRef.current ? 0 : 350;
    firstOnrampQuoteRef.current = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/switch/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            direction: 'onramp',
            country: countryCfg.code,
            amount: num,
          }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          setQuote(null);
          setQuoteError(data.error || 'Could not fetch live rate.');
        } else {
          setQuote(data.quote as SwitchQuote);
          if (typeof data.minFiat === 'number' && data.minFiat > 0) {
            setLiveMinFiat(data.minFiat);
          }
          if (typeof data.minUsd === 'number' && data.minUsd > 0) {
            setLiveMinUsd(data.minUsd);
          }
          setQuoteError(null);
        }
      } catch {
        if (!cancelled) {
          setQuote(null);
          setQuoteError('Could not load live conversion rate right now.');
        }
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [amountFiat, countryCfg, effectiveMinAmount, minAmountLabel, session]);

  const pollSessionStatus = useCallback(
    async (refToPoll: string) => {
      setPolling(true);
      try {
        const res = await fetch(
          `/api/switch/onramp/status?reference=${encodeURIComponent(refToPoll)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (!res.ok || !data.ok) return;

        setSession((prev) => {
          if (!prev || prev.reference !== refToPoll) return prev;
          const ord = data.order as Partial<ActiveOnrampSession> | null;
          const rawNextSwitch =
            (data.status?.normalized as ActiveOnrampSession['switchStatus']) ||
            prev.switchStatus;
          const nextSwitch: ActiveOnrampSession['switchStatus'] =
            rawNextSwitch === 'waiting' && isPastExpiry(prev.expiresAt)
              ? 'expired'
              : rawNextSwitch;
          const next: ActiveOnrampSession = {
            ...prev,
            switchStatus: nextSwitch,
            bridgeStatus: ord?.bridgeStatus ?? prev.bridgeStatus,
            bridgeTxHash: ord?.bridgeTxHash ?? prev.bridgeTxHash,
            bridgeExplorerUrl: ord?.bridgeExplorerUrl ?? prev.bridgeExplorerUrl,
            bridgeError: ord?.bridgeError ?? null,
            bridgedUsdt: ord?.bridgedUsdt ?? prev.bridgedUsdt,
            expectedUsdt:
              typeof data.status?.destinationAmount === 'number' &&
              data.status.destinationAmount > 0
                ? data.status.destinationAmount
                : prev.expectedUsdt,
          };
          const isCompleted =
            next.bridgeStatus === 'bridged' ||
            (next.deliveryMode === 'direct-bsc' && nextSwitch === 'completed');
          if (isCompleted || nextSwitch === 'expired' || nextSwitch === 'failed') {
            writeStoredJson(ONRAMP_STORAGE_KEY, null);
          } else {
            writeStoredJson(ONRAMP_STORAGE_KEY, next);
          }

          const sessCfg = getSwitchCountry(next.country || 'NG');
          const fiatLabel = formatSwitchCurrency(
            next.sourceAmount ?? next.amountNgn,
            sessCfg
          );

          // Log Activity once on final completion
          if (
            next.bridgeStatus === 'bridged' &&
            next.bridgeTxHash &&
            !loggedRefs.current.has(next.reference)
          ) {
            loggedRefs.current.add(next.reference);
            addActivity({
              title: `${sessCfg.name} Deposit`,
              subtitle: `${fiatLabel} · Credited to ME Network`,
              amountLabel: `+${next.bridgedUsdt || next.expectedUsdt.toFixed(2)} USDT`,
              direction: 'in',
              status: 'Settled',
              txHash: next.reference,
              explorerUrl: explorerAddressUrl(next.userDestMe, 'mainnet'),
              explorerLabel: 'ME Explorer',
            });
            void refreshBalances();
            window.setTimeout(() => void refreshBalances(), 12_000);
          } else if (
            next.deliveryMode === 'direct-bsc' &&
            next.switchStatus === 'completed' &&
            !loggedRefs.current.has(next.reference)
          ) {
            loggedRefs.current.add(next.reference);
            addActivity({
              title: `${sessCfg.name} Deposit`,
              subtitle: `${fiatLabel} · Settled`,
              amountLabel: `+${next.expectedUsdt.toFixed(2)} USDT`,
              direction: 'in',
              status: 'Settled',
            });
          }

          return next;
        });
      } catch {
        // Keep polling gracefully on transient network blip
      } finally {
        setPolling(false);
      }
    },
    [addActivity, refreshBalances]
  );

  // Automatic status polling while active session is pending
  useEffect(() => {
    if (!session) return;
    const isTerminal =
      session.switchStatus === 'failed' ||
      session.switchStatus === 'expired' ||
      (session.switchStatus === 'waiting' &&
        (countdownExpired || isPastExpiry(session.expiresAt))) ||
      session.bridgeStatus === 'bridged' ||
      (session.deliveryMode === 'direct-bsc' &&
        session.switchStatus === 'completed');
    if (isTerminal) return;

    const timer = setInterval(() => {
      void pollSessionStatus(session.reference);
    }, 8_000);

    return () => clearInterval(timer);
  }, [session, countdownExpired, pollSessionStatus]);

  async function copyValue(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  }

  const destValidation = useMemo(
    () =>
      destinationInput.trim()
        ? parseMeBridgeDestination(destinationInput)
        : null,
    [destinationInput]
  );

  function handleCountryChange(nextCode: SwitchCountryCode) {
    const nextCfg = getSwitchCountry(nextCode);
    firstOnrampQuoteRef.current = true;
    setCountryCode(nextCfg.code);
    setLiveMinFiat(null);
    setLiveMinUsd(null);
    setAmountFiat(String(nextCfg.defaultAmount));
    setMobileNumber('');
    setError(null);
    setQuoteError(null);
  }

  async function startLiveDeposit() {
    setError(null);
    const num = Number(amountFiat) || 0;
    if (num < effectiveMinAmount) {
      setError(
        `Minimum live deposit for ${countryCfg.name} is ${minAmountLabel}.`
      );
      return;
    }
    const parsedDest = parseMeBridgeDestination(destinationInput);
    if (!parsedDest.ok) {
      setError(parsedDest.error);
      return;
    }

    let normalizedMobileNumber: string | undefined;
    if (countryCfg.channel === 'MOBILEMONEY') {
      const checkedPhone = normalizeMobileMoneyPhone(countryCfg.code, mobileNumber);
      if (!checkedPhone.ok) {
        setError(checkedPhone.error);
        return;
      }
      normalizedMobileNumber = checkedPhone.phone;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/switch/onramp/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: num,
          country: countryCfg.code,
          destinationInput: destinationInput.trim(),
          holderName: holderName.trim() || undefined,
          ...(countryCfg.channel === 'MOBILEMONEY'
            ? {
                mobileNetwork: mobileNetwork || mobileProviders[0]?.code || 'MTN',
                mobileNumber: normalizedMobileNumber,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not generate payment instructions.');
      }

      const rawOrd = data.order as ActiveOnrampSession;
      const ord: ActiveOnrampSession = {
        ...rawOrd,
        expiresAt:
          rawOrd.expiresAt || new Date(Date.now() + 30 * 60_000).toISOString(),
      };
      setCountdownExpired(false);
      setSession(ord);
      writeStoredJson(ONRAMP_STORAGE_KEY, ord);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not start live deposit right now.'
      );
    } finally {
      setBusy(false);
    }
  }

  function resetSession() {
    setSession(null);
    setCountdownExpired(false);
    setError(null);
    setPolling(false);
    writeStoredJson(ONRAMP_STORAGE_KEY, null);
  }

  const fiatNum = Number(amountFiat) || 0;
  const belowMin = fiatNum > 0 && fiatNum < effectiveMinAmount;
  const quickAmounts = COUNTRY_QUICK_AMOUNTS[countryCfg.code];
  const needsDestinationInput = showDetails || !destValidation?.ok;
  const sessionCountry = getSwitchCountry(session?.country || 'NG');
  const sessionAmount = session ? (session.sourceAmount ?? session.amountNgn) : 0;
  const sessionAmountDisplay = session
    ? formatSwitchCurrency(sessionAmount, sessionCountry)
    : '';
  const isWaitingForTransfer = Boolean(
    session &&
      session.switchStatus === 'waiting' &&
      session.bridgeStatus !== 'bridging' &&
      session.bridgeStatus !== 'submitted' &&
      session.bridgeStatus !== 'bridged'
  );
  const isSessionExpired = Boolean(
    session &&
      (session.switchStatus === 'expired' ||
        (isWaitingForTransfer &&
          (countdownExpired || isPastExpiry(session.expiresAt))))
  );
  const isActiveWaiting = isWaitingForTransfer && !isSessionExpired;
  const isInFlight = Boolean(
    session &&
      (session.switchStatus === 'processing' ||
        session.bridgeStatus === 'bridging' ||
        session.bridgeStatus === 'submitted' ||
        (session.switchStatus === 'completed' &&
          session.deliveryMode === 'auto-bridge' &&
          session.bridgeStatus !== 'bridged' &&
          session.bridgeStatus !== 'failed'))
  );

  return (
    <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
      {headerSlot}

      {session ? (
        session.bridgeStatus === 'bridged' ? (
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-xs font-semibold text-emerald-700">
                    Deposit complete
                  </p>
                  <p className="mt-0.5 font-sans text-2xl font-bold tracking-[-0.025em] text-[#0f172a] tabular-nums">
                    +{session.bridgedUsdt || session.expectedUsdt.toFixed(2)} USDT
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={resetSession}
                className="inline-flex items-center gap-1 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc] transition-colors cursor-pointer"
              >
                New deposit
              </button>
            </div>

            <div className="rounded-xl bg-[#f8f9fb] divide-y divide-[#eef1f5] text-xs">
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-[#525d6d]">Paid</span>
                <span className="font-sans font-semibold text-[#0f172a] tabular-nums">
                  {sessionAmountDisplay} ({sessionCountry.name} ·{' '}
                  {sessionCountry.channelLabel})
                </span>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-[#525d6d]">Credited to</span>
                <span className="font-mono font-semibold text-[#0f172a]">
                  {shortAddr(session.userDestMe)}
                </span>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-[#525d6d]">Network</span>
                <span className="font-semibold text-[#0f172a]">
                  ME Network Mainnet
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href={explorerAddressUrl(session.userDestMe, 'mainnet')}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors"
              >
                <span>View on ME Explorer</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={resetSession}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc] transition-colors cursor-pointer"
              >
                Make another deposit
              </button>
            </div>
          </div>
        ) : (
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-[#0f172a]">
                Pay {sessionAmountDisplay} ({sessionCountry.name} ·{' '}
                {sessionCountry.channelLabel})
              </p>
              <p className="mt-0.5 text-xs text-[#525d6d]">
                Deposits ≈ {session.expectedUsdt.toFixed(2)} USDT to{' '}
                <span className="font-mono">{shortAddr(session.userDestMe)}</span>
              </p>
            </div>
            {!isActiveWaiting && !isInFlight && !isSessionExpired && (
              <button
                type="button"
                onClick={resetSession}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#525d6d] hover:border-[#cbd5e1] hover:bg-[#f8fafc] hover:text-[#0f172a] transition-colors cursor-pointer"
              >
                New deposit
              </button>
            )}
          </div>

          {session.paymentUrl && !isSessionExpired && (
            <a
              href={session.paymentUrl}
              target="_blank"
              rel="noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors"
            >
              <span>Complete via {sessionCountry.channelLabel}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}

          <div
            className={`rounded-xl bg-[#f8f9fb] divide-y divide-[#e8ecf2] text-xs transition-opacity ${
              isSessionExpired ? 'opacity-65' : ''
            }`}
          >
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-[#525d6d]">Exact amount</span>
              <div className="flex items-center gap-2">
                <span className="font-sans font-bold text-sm text-[#0f172a] tabular-nums">
                  {sessionAmountDisplay}
                </span>
                {!isSessionExpired && (
                  <button
                    type="button"
                    onClick={() => copyValue('amt', String(sessionAmount))}
                    aria-label="Copy amount"
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-[#0f172a] border border-[#e2e8f0] hover:bg-[#f3f5f8] cursor-pointer"
                  >
                    {copiedKey === 'amt' ? (
                      <Check className="h-3 w-3 text-emerald-700" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'amt' ? 'Copied' : 'Copy'}</span>
                  </button>
                )}
              </div>
            </div>

            {session.bankName && (
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-[#525d6d]">
                  {sessionCountry.channel === 'MOBILEMONEY' ? 'Provider' : 'Bank'}
                </span>
                <span className="font-semibold text-[#0f172a] text-right">
                  {session.bankName}
                </span>
              </div>
            )}

            {session.accountNumber && (
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-[#525d6d]">
                  {sessionCountry.channel === 'MOBILEMONEY'
                    ? 'Paybill / Number'
                    : 'Account number'}
                </span>
                <div className="flex items-center gap-2">
                  <span
                    className={`font-mono font-bold text-sm tracking-wide ${
                      isSessionExpired
                        ? 'text-[#64748b] line-through'
                        : 'text-[#0f172a]'
                    }`}
                  >
                    {session.accountNumber}
                  </span>
                  {!isSessionExpired && (
                    <button
                      type="button"
                      onClick={() => copyValue('acct', session.accountNumber)}
                      aria-label="Copy account or paybill number"
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-[#0f172a] border border-[#e2e8f0] hover:bg-[#f3f5f8] cursor-pointer"
                    >
                      {copiedKey === 'acct' ? (
                        <Check className="h-3 w-3 text-emerald-700" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedKey === 'acct' ? 'Copied' : 'Copy'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {session.accountName && (
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-[#525d6d]">Account name</span>
                <span className="font-semibold text-[#0f172a] text-right">
                  {session.accountName}
                </span>
              </div>
            )}

            {Array.isArray(session.note) && session.note.length > 0 && (
              <div className="px-4 py-3 space-y-1">
                <span className="block text-[#525d6d] font-medium">
                  Instructions
                </span>
                <ul className="space-y-1 text-[#0f172a]">
                  {session.note.map((line, i) => (
                    <li key={i} className="leading-relaxed">
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(isWaitingForTransfer || isSessionExpired) && session.expiresAt && (
              <SwitchExpiryCountdown
                expiresAt={session.expiresAt}
                stopped={!isActiveWaiting}
                onExpired={() => {
                  setCountdownExpired(true);
                  writeStoredJson(ONRAMP_STORAGE_KEY, null);
                  void pollSessionStatus(session.reference);
                }}
              />
            )}
          </div>

          {/* Live Status Banner */}
          {session.switchStatus === 'completed' &&
            session.deliveryMode === 'direct-bsc' ? (
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-4 py-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="font-semibold text-emerald-900 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>
                  Received {session.expectedUsdt.toFixed(2)} USDT — ready to credit ME Network
                </span>
              </p>
              <button
                type="button"
                onClick={() => {
                  resetSession();
                  onOpenBscDeposit();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] cursor-pointer whitespace-nowrap"
              >
                <span>Finish deposit</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : session.bridgeStatus === 'submitted' ? (
            <div className="rounded-xl bg-[#f3f5f8] px-4 py-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 font-medium text-[#0f4c81]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  <span>
                    Payment received — crediting USDT to your ME wallet…
                  </span>
                </span>
                <button
                  type="button"
                  disabled={polling}
                  onClick={() => void pollSessionStatus(session.reference)}
                  className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${polling ? 'animate-spin' : ''}`}
                  />
                  <span>{polling ? 'Checking…' : 'Refresh'}</span>
                </button>
              </div>
            </div>
          ) : session.bridgeStatus === 'failed' ? (
            <div className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[#991b1b]">
              <p>
                Credit to your ME wallet hit a temporary delay. Tap retry to finish depositing.
              </p>
              <button
                type="button"
                disabled={polling}
                onClick={() => void pollSessionStatus(session.reference)}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-[#991b1b] px-3 py-1.5 font-semibold text-white hover:bg-[#7f1d1d] cursor-pointer"
              >
                {polling && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>Retry deposit</span>
              </button>
            </div>
          ) : session.switchStatus === 'failed' || isSessionExpired ? (
            <div className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-4 py-3 text-xs text-[#991b1b] flex flex-wrap items-center justify-between gap-3">
              <span>
                {isSessionExpired
                  ? 'This payment window expired — do not transfer to this account number.'
                  : 'This payment could not be completed.'}
              </span>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={polling}
                  onClick={() => void pollSessionStatus(session.reference)}
                  className="inline-flex items-center gap-1 font-semibold text-[#991b1b] hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${polling ? 'animate-spin' : ''}`}
                  />
                  <span>Re-check</span>
                </button>
                <button
                  type="button"
                  onClick={resetSession}
                  className="rounded-lg bg-[#0d1117] px-3 py-1.5 font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                >
                  New deposit
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f3f5f8] px-4 py-3 text-xs text-[#334155]">
              <span className="inline-flex items-center gap-2 font-medium">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0f4c81] shrink-0" />
                <span>
                  {session.switchStatus === 'completed'
                    ? 'Payment confirmed — crediting USDT to your ME wallet…'
                    : session.switchStatus === 'processing'
                      ? 'Payment detected — crediting USDT…'
                      : `Waiting for your ${sessionCountry.channelLabel.toLowerCase()}…`}
                </span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={polling}
                  onClick={() => void pollSessionStatus(session.reference)}
                  className={
                    isActiveWaiting
                      ? 'inline-flex items-center gap-1.5 rounded-lg bg-[#0d1117] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer'
                      : 'inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline disabled:opacity-50 cursor-pointer'
                  }
                >
                  {polling && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>
                    {polling
                      ? 'Checking…'
                      : isActiveWaiting
                        ? 'I have sent it'
                        : 'Refresh'}
                  </span>
                </button>
                {isActiveWaiting && (
                  <button
                    type="button"
                    onClick={resetSession}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#525d6d] hover:border-[#fecaca] hover:bg-[#fef2f2] hover:text-[#991b1b] transition-colors cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                    <span>Cancel</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        )
      ) : (
        <>
          <div className="p-5 sm:p-6 space-y-5">
            {/* 1. Custom Country & Payment Rail Picker */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor={`switch-onramp-country-${uid}`}
                  className="text-xs font-semibold text-[#525d6d]"
                >
                  Country &amp; payment rail
                </label>
                <span className="text-[11px] font-medium text-[#64748b]">
                  10 live African markets
                </span>
              </div>
              <SwitchCountryPicker
                id={`switch-onramp-country-${uid}`}
                value={countryCfg.code}
                onChange={handleCountryChange}
              />
            </div>

            {countryCfg.channel === 'MOBILEMONEY' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={`switch-momo-net-${uid}`}
                    className="block text-xs font-semibold text-[#525d6d] mb-1.5"
                  >
                    Mobile Money network
                  </label>
                  <select
                    id={`switch-momo-net-${uid}`}
                    value={mobileNetwork}
                    onChange={(e) => {
                      setMobileNetwork(e.target.value);
                      setError(null);
                    }}
                    className="w-full h-[44px] rounded-xl border border-[#dfe5ee] bg-white px-3 text-sm font-medium text-[#0f172a] hover:border-[#c7d1df] focus:border-[#0d1117] focus:outline-none"
                  >
                    {mobileProviders.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor={`switch-momo-phone-${uid}`}
                    className="block text-xs font-semibold text-[#525d6d] mb-1.5"
                  >
                    Phone number
                  </label>
                  <input
                    id={`switch-momo-phone-${uid}`}
                    type="tel"
                    inputMode="tel"
                    value={mobileNumber}
                    onChange={(e) => {
                      setMobileNumber(e.target.value);
                      setError(null);
                    }}
                    placeholder={countryCfg.phonePlaceholder}
                    className="w-full h-[44px] rounded-xl border border-[#dfe5ee] bg-white px-3.5 text-sm font-mono text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#c7d1df] focus:border-[#0d1117] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* 2. Prominent Converter Amount Input + One-Tap Presets */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor={`switch-onramp-amount-${uid}`}
                  className="text-xs font-semibold text-[#525d6d]"
                >
                  You pay
                </label>
                <span
                  className={`text-[11px] font-medium tabular-nums ${
                    belowMin ? 'text-[#991b1b]' : 'text-[#64748b]'
                  }`}
                >
                  Min {minAmountLabel}
                </span>
              </div>

              <div
                className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 transition-[border-color,box-shadow,background-color] duration-150 ${
                  belowMin
                    ? 'border-[#fca5a5] bg-[#fffafb] focus-within:border-[#991b1b] focus-within:ring-[3px] focus-within:ring-[#991b1b]/10'
                    : 'border-[#dfe5ee] bg-white hover:border-[#c7d1df] focus-within:border-[#0d1117] focus-within:ring-[3px] focus-within:ring-[#0d1117]/[0.06]'
                }`}
              >
                <span className="shrink-0 text-base font-semibold text-[#64748b] select-none">
                  {countryCfg.symbol.trim()}
                </span>
                <input
                  id={`switch-onramp-amount-${uid}`}
                  type="number"
                  inputMode="decimal"
                  min={effectiveMinAmount}
                  step={countryCfg.step}
                  value={amountFiat}
                  onChange={(e) => {
                    setAmountFiat(e.target.value);
                    setError(null);
                  }}
                  placeholder={String(countryCfg.defaultAmount)}
                  className="w-full min-w-0 bg-transparent text-[22px] font-bold tracking-[-0.025em] text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <span className="shrink-0 rounded-md bg-[#f1f4f8] px-2 py-1 font-mono text-[11px] font-semibold text-[#475569]">
                  {countryCfg.currency}
                </span>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {quickAmounts.map((preset) => {
                  const active = fiatNum === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setAmountFiat(String(preset));
                        setError(null);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0d1117] text-white'
                          : 'border border-[#e8ecf2] bg-white text-[#525d6d] hover:border-[#c7d1df] hover:text-[#0f172a]'
                      }`}
                    >
                      {formatSwitchCurrency(preset, countryCfg)}
                    </button>
                  );
                })}
              </div>

              {countryCfg.minUsdExact > 1 && (
                <p className="mt-2.5 text-xs text-[#64748b] leading-relaxed">
                  Local mobile money minimum (~${countryCfg.minUsdExact}) is set by regional payment rails.{' '}
                  <button
                    type="button"
                    onClick={onOpenBscDeposit}
                    className="font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                  >
                    Deposit from $1 via Crypto →
                  </button>
                </p>
              )}
            </div>

            {/* 3. Live Quote Conversion Summary */}
            <div className="rounded-xl border border-[#eef1f5] bg-[#f8f9fb] px-4 py-3.5 space-y-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-[#525d6d]">
                    You receive
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#64748b]">
                    {autoBridgeReady
                      ? 'ME Network Mainnet · Instant credit'
                      : 'ME Network · USDT'}
                  </p>
                </div>
                <p className="text-[22px] font-bold tracking-[-0.025em] text-[#0f172a] tabular-nums text-right">
                  {quoteLoading ? (
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium tracking-normal text-[#64748b]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Fetching rate…</span>
                    </span>
                  ) : quote ? (
                    `${quote.destinationAmount.toFixed(2)} USDT`
                  ) : (
                    '—'
                  )}
                </p>
              </div>

              <div className="border-t border-[#e8ecf2] pt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#64748b] tabular-nums">
                <span>
                  {quote ? (
                    <>
                      Rate:{' '}
                      <strong className="font-semibold text-[#0f172a]">
                        {formatSwitchCurrency(quote.rate, countryCfg)} / USDT
                      </strong>
                    </>
                  ) : (
                    `Live ${countryCfg.channelLabel.toLowerCase()} rate`
                  )}
                </span>
                <span>
                  {quote
                    ? `Est. arrival ${quote.settlement}`
                    : 'Credits your ME wallet automatically'}
                </span>
              </div>
            </div>

            {/* 4. Recipient & Optional Sender Details (Progressive Disclosure) */}
            {!needsDestinationInput ? (
              <div className="rounded-xl border border-[#eef1f5] bg-white px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span className="text-[#525d6d] shrink-0">Deliver to</span>
                  <span className="font-mono font-semibold text-[#0f172a] truncate">
                    {shortAddr(destinationInput)}
                  </span>
                  {holderName.trim() && (
                    <span className="hidden sm:inline text-[#64748b] truncate">
                      · {holderName.trim()}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowDetails(true)}
                  className="shrink-0 text-xs font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-[#e8ecf2] bg-[#fafbfc] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0f172a]">
                    Delivery &amp; sender details
                  </span>
                  {destValidation?.ok && (
                    <button
                      type="button"
                      onClick={() => setShowDetails(false)}
                      className="text-xs font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                    >
                      Done
                    </button>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="switch-onramp-dest"
                      className="text-xs font-semibold text-[#525d6d]"
                    >
                      ME Pass or wallet address
                    </label>
                    {destValidation && (
                      <span
                        className={`text-[11px] font-medium ${
                          destValidation.ok ? 'text-emerald-700' : 'text-[#991b1b]'
                        }`}
                      >
                        {destValidation.ok ? 'Valid ME destination' : 'Check address'}
                      </span>
                    )}
                  </div>
                  <input
                    id="switch-onramp-dest"
                    type="text"
                    value={destinationInput}
                    onChange={(e) => {
                      setDestinationInput(e.target.value);
                      setError(null);
                    }}
                    placeholder="me1… or 0x… address"
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2.5 text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow] duration-150"
                  />
                </div>

                <div>
                  <label
                    htmlFor="switch-onramp-holder"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Sender name{' '}
                    <span className="font-normal text-[#94a3b8]">(optional)</span>
                  </label>
                  <input
                    id="switch-onramp-holder"
                    type="text"
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    placeholder={
                      countryCfg.channel === 'MOBILEMONEY'
                        ? 'Name on your mobile money account'
                        : 'Name on your bank account'
                    }
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2.5 text-xs text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow] duration-150"
                  />
                </div>
              </div>
            )}

            {(quoteError || error) && (
              <p
                role="alert"
                className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-xs text-[#991b1b]"
              >
                {error || quoteError}
              </p>
            )}
          </div>

          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] rounded-b-2xl px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#64748b]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0f4c81]" />
              <span>Rate locks when payment details are generated</span>
            </span>

            {!hasRealWallet && !destinationInput.trim() ? (
              <button
                type="button"
                onClick={connectWithPrivy}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>Sign in to deposit</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  busy ||
                  quoteLoading ||
                  fiatNum < effectiveMinAmount ||
                  !destValidation?.ok
                }
                onClick={() => void startLiveDeposit()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>
                  {busy
                    ? 'Preparing payment…'
                    : countryCfg.channel === 'MOBILEMONEY'
                      ? `Pay with ${countryCfg.name} Mobile Money`
                      : 'Get transfer account'}
                </span>
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Live Switch Bank Off-Ramp (BSC USDT -> Real Nigerian Bank Account)
// ---------------------------------------------------------------------------

export function SwitchLiveOfframpCard({
  headerSlot,
  initialAmountUsdt,
  initialAccountNumber,
}: {
  headerSlot?: ReactNode;
  initialAmountUsdt?: string;
  initialAccountNumber?: string;
}) {
  const uid = useId();
  const {
    address,
    authMode,
    connectWithPrivy,
    ensureBscMainnet,
    getBscWalletClient,
    addActivity,
    refreshBalances,
  } = useTekPayWallet();
  const hasRealWallet = Boolean(address && authMode !== 'guest');

  const [banks, setBanks] = useState<SwitchBank[]>([]);
  const [bankSearch, setBankSearch] = useState('');
  const [selectedBank, setSelectedBank] = useState<SwitchBank | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const bankBoxRef = useRef<HTMLDivElement | null>(null);

  const [accountNumber, setAccountNumber] = useState(
    () => (initialAccountNumber || '').replace(/\D/g, '').slice(0, 10)
  );
  const [resolving, setResolving] = useState(false);
  const [verifiedName, setVerifiedName] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [amountUsdt, setAmountUsdt] = useState(initialAmountUsdt || '10');
  const [bscUsdtBal, setBscUsdtBal] = useState<string | null>(null);
  const [bscUsdtMax, setBscUsdtMax] = useState<string | null>(null);
  const [quote, setQuote] = useState<SwitchQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failedTxUrl, setFailedTxUrl] = useState<string | null>(null);
  const [activePayout, setActivePayout] = useState<ActiveOfframpSession | null>(
    null
  );
  const [polling, setPolling] = useState(false);
  const loggedRefs = useRef<Set<string>>(new Set());
  const firstOfframpQuoteRef = useRef(true);

  useEffect(() => {
    const saved = readStoredJson<ActiveOfframpSession>(OFFRAMP_STORAGE_KEY);
    if (saved && saved.reference) setActivePayout(saved);
  }, []);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (bankBoxRef.current && !bankBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropdownOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [dropdownOpen]);

  // Fetch live Switch Nigerian banks
  useEffect(() => {
    fetch('/api/switch/banks')
      .then((r) => r.json())
      .then((data) => {
        if (data.ok && Array.isArray(data.banks)) {
          setBanks(data.banks);
          const def =
            data.banks.find((b: SwitchBank) => /gtbank|guaranty/i.test(b.name)) ||
            data.banks[0];
          if (def) setSelectedBank(def);
        }
      })
      .catch(() => {});
  }, []);

  // Fetch connected wallet's live BSC USDT balance
  useEffect(() => {
    if (!address || authMode === 'guest') {
      setBscUsdtBal(null);
      setBscUsdtMax(null);
      return;
    }
    fetch(`/api/me/bridge?wallet=${encodeURIComponent(address)}`, {
      cache: 'no-store',
    })
      .then((r) => r.json())
      .then((data) => {
        if (data?.balances?.bsc) {
          setBscUsdtBal(data.balances.bsc.usdt ?? null);
          setBscUsdtMax(data.balances.bsc.usdtMax ?? null);
        }
      })
      .catch(() => {});
  }, [address, authMode]);

  // Live Switch USDT -> NGN quote (immediate on first load, debounced on edits)
  useEffect(() => {
    const num = Number(amountUsdt);
    if (!Number.isFinite(num) || num < 1) {
      setQuote(null);
      setQuoteError(num > 0 ? 'Minimum live bank withdrawal is 1 USDT.' : null);
      return;
    }
    let cancelled = false;
    setQuoteLoading(true);
    setQuoteError(null);
    const delay = firstOfframpQuoteRef.current ? 0 : 350;
    firstOfframpQuoteRef.current = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/switch/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ direction: 'offramp', amount: num }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          setQuote(null);
          setQuoteError(data.error || 'Could not fetch live payout rate.');
        } else {
          setQuote(data.quote as SwitchQuote);
          setQuoteError(null);
        }
      } catch {
        if (!cancelled) {
          setQuote(null);
          setQuoteError('Could not load live payout rate.');
        }
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [amountUsdt]);

  const pollOfframpStatus = useCallback(
    async (refToPoll: string) => {
      setPolling(true);
      try {
        const res = await fetch(
          `/api/switch/offramp/status?reference=${encodeURIComponent(refToPoll)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (!res.ok || !data.ok) return;

        setActivePayout((prev) => {
          if (!prev || prev.reference !== refToPoll) return prev;
          const nextStatus =
            (data.status?.normalized as ActiveOfframpSession['status']) ||
            prev.status;
          const next: ActiveOfframpSession = {
            ...prev,
            status: nextStatus,
          };
          writeStoredJson(OFFRAMP_STORAGE_KEY, next);

          if (
            next.status === 'completed' &&
            !loggedRefs.current.has(next.reference)
          ) {
            loggedRefs.current.add(next.reference);
            addActivity({
              title: `Live Bank Payout → ${next.accountName}`,
              subtitle: `${next.bankName} · ₦${Math.round(next.amountNgn).toLocaleString('en-US')}`,
              amountLabel: `-${next.usdtAmount.toFixed(2)} USDT`,
              direction: 'out',
              status: 'Settled',
              txHash: next.txHash,
              explorerUrl: next.bscScanUrl,
              explorerLabel: 'BscScan',
            });
          }
          return next;
        });
      } catch {
        // Retry on next interval
      } finally {
        setPolling(false);
      }
    },
    [addActivity, refreshBalances]
  );

  useEffect(() => {
    if (!activePayout) return;
    if (
      activePayout.status === 'completed' ||
      activePayout.status === 'failed' ||
      activePayout.status === 'expired'
    ) {
      return;
    }
    const timer = setInterval(() => {
      void pollOfframpStatus(activePayout.reference);
    }, 10_000);
    return () => clearInterval(timer);
  }, [activePayout, pollOfframpStatus]);

  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return banks.slice(0, 40);
    return banks
      .filter(
        (b) =>
          b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [banks, bankSearch]);

  async function verifyAccount() {
    if (!selectedBank || accountNumber.length !== 10) return;
    setResolving(true);
    setLookupError(null);
    setVerifiedName(null);
    try {
      const res = await fetch('/api/switch/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bankCode: selectedBank.code,
          accountNumber,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLookupError(data.error || 'Could not verify bank account.');
      } else {
        setVerifiedName(data.accountName);
      }
    } catch {
      setLookupError('Network error verifying account.');
    } finally {
      setResolving(false);
    }
  }

  async function executeLiveOfframp() {
    if (!selectedBank || !verifiedName || !quote) return;
    if (!hasRealWallet || !address) {
      connectWithPrivy();
      return;
    }

    const reqAmt = Number(amountUsdt);
    if (
      bscUsdtMax !== null &&
      Number.isFinite(Number(bscUsdtMax)) &&
      Number(bscUsdtMax) < reqAmt
    ) {
      setError(
        `Insufficient USDT on BNB Chain. Your wallet holds ${bscUsdtBal ?? bscUsdtMax} USDT (need ${reqAmt} USDT).`
      );
      return;
    }

    setBusy(true);
    setError(null);
    setFailedTxUrl(null);
    setStep('Creating live payout order…');
    try {
      const initRes = await fetch('/api/switch/offramp/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountUsdt: Number(amountUsdt),
          bankCode: selectedBank.code,
          accountNumber,
          accountName: verifiedName,
          refundAddress: address,
        }),
      });
      const initData = await initRes.json();
      if (!initRes.ok || !initData.ok) {
        throw new Error(initData.error || 'Could not initiate bank withdrawal.');
      }

      const inst = initData.instructions as {
        reference: string;
        usdtAmount: number;
        amountNgn: number;
        depositAddress: Address;
      };

      setStep('Switching wallet to BNB Smart Chain…');
      const onBsc = await ensureBscMainnet();
      if (!onBsc) {
        throw new Error('Switch your wallet to BNB Smart Chain (Chain ID 56) to send USDT.');
      }
      const walletClient = await getBscWalletClient();
      if (!walletClient) {
        throw new Error('Wallet client unavailable. Reconnect and try again.');
      }

      const txRes = await transferBscUsdtForSwitchOfframp({
        walletClient,
        account: address,
        depositAddress: inst.depositAddress,
        amountUsdt: inst.usdtAmount,
        onStatus: setStep,
        onSubmitted: (txHash, bscScanUrl) => {
          const pendingSession: ActiveOfframpSession = {
            reference: inst.reference,
            amountNgn: inst.amountNgn,
            usdtAmount: inst.usdtAmount,
            bankName: selectedBank.name,
            accountName: verifiedName,
            accountNumber,
            txHash,
            bscScanUrl,
            status: 'processing',
          };
          setActivePayout(pendingSession);
          writeStoredJson(OFFRAMP_STORAGE_KEY, pendingSession);
        },
      });

      const confirmedSession: ActiveOfframpSession = {
        reference: inst.reference,
        amountNgn: inst.amountNgn,
        usdtAmount: inst.usdtAmount,
        bankName: selectedBank.name,
        accountName: verifiedName,
        accountNumber,
        txHash: txRes.txHash,
        bscScanUrl: txRes.bscScanUrl,
        status: 'processing',
      };
      setActivePayout(confirmedSession);
      writeStoredJson(OFFRAMP_STORAGE_KEY, confirmedSession);
      void pollOfframpStatus(inst.reference);
    } catch (err) {
      if (err instanceof BscBridgeTxError && err.bscScanUrl) {
        setFailedTxUrl(err.bscScanUrl);
      }
      setError(
        formatWalletError(err, 'Live bank withdrawal could not be completed.', {
          chainName: 'BNB Smart Chain (Chain ID 56)',
          gasSymbol: 'BNB',
        })
      );
    } finally {
      setBusy(false);
      setStep('');
    }
  }

  const [withdrawSource, setWithdrawSource] = useState<'me' | 'bsc'>('me');
  const ngnReceive = quote ? Math.round(quote.destinationAmount) : 0;

  return (
    <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
      {headerSlot}

      <div className="border-b border-[#f1f3f6] px-5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#525d6d]">Withdraw from</span>
        <div
          role="group"
          aria-label="Withdrawal source network"
          className="inline-grid grid-cols-2 rounded-lg bg-[#eef1f5] p-0.5 text-xs"
        >
          <button
            type="button"
            aria-pressed={withdrawSource === 'me'}
            onClick={() => setWithdrawSource('me')}
            className={`rounded-md px-3 py-1 font-semibold transition-colors cursor-pointer ${
              withdrawSource === 'me'
                ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                : 'text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            ME Network (USDT)
          </button>
          <button
            type="button"
            aria-pressed={withdrawSource === 'bsc'}
            onClick={() => setWithdrawSource('bsc')}
            className={`rounded-md px-3 py-1 font-semibold transition-colors cursor-pointer ${
              withdrawSource === 'bsc'
                ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                : 'text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            BNB Chain (USDT)
          </button>
        </div>
      </div>

      {withdrawSource === 'me' ? (
        <MeWithdrawNairaView />
      ) : (
        <>
      <div className="p-5 sm:p-6 space-y-4">
        {/* Searchable Switch Bank Combobox */}
        <div className="relative" ref={bankBoxRef}>
          <label
            htmlFor={`switch-bank-search-${uid}`}
            className="block text-xs font-semibold text-[#525d6d]"
          >
            Bank
          </label>
          <div className="mt-1.5 relative">
            <Search className="h-4 w-4 text-[#94a3b8] absolute left-3.5 top-3.5 pointer-events-none" />
            <input
              id={`switch-bank-search-${uid}`}
              type="text"
              role="combobox"
              aria-expanded={dropdownOpen}
              aria-controls={`switch-bank-listbox-${uid}`}
              value={dropdownOpen ? bankSearch : selectedBank?.name || bankSearch}
              onFocus={() => {
                setDropdownOpen(true);
                setBankSearch('');
              }}
              onChange={(e) => {
                setBankSearch(e.target.value);
                setDropdownOpen(true);
              }}
              placeholder="Search OPay, GTBank, Kuda, Moniepoint, Access…"
              className="h-11 w-full rounded-xl border border-[#dfe5ee] bg-white pl-10 pr-3.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#c7d1df] focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.06] focus:outline-none transition-[border-color,box-shadow] duration-150"
            />
          </div>

          {dropdownOpen && (
            <div
              id={`switch-bank-listbox-${uid}`}
              role="listbox"
              className="absolute z-40 mt-2 max-h-60 w-full overflow-y-auto rounded-2xl border border-[#e2e8f0] bg-white p-1.5 shadow-[0_16px_38px_rgba(15,23,42,0.12)] space-y-0.5"
            >
              {filteredBanks.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-[#64748b]">
                  No matching bank found.
                </p>
              ) : (
                filteredBanks.map((b) => {
                  const isSel = selectedBank?.code === b.code;
                  return (
                    <button
                      key={`${b.code}-${b.name}`}
                      type="button"
                      role="option"
                      aria-selected={isSel}
                      onClick={() => {
                        setSelectedBank(b);
                        setBankSearch(b.name);
                        setDropdownOpen(false);
                        setVerifiedName(null);
                        setLookupError(null);
                      }}
                      className={`w-full flex items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        isSel
                          ? 'bg-[#f1f5f9] font-semibold text-[#0f172a]'
                          : 'text-[#0f172a] hover:bg-[#f8f9fb]'
                      }`}
                    >
                      <span className="font-medium truncate">{b.name}</span>
                      <span className="font-mono text-[11px] text-[#64748b] shrink-0 ml-2">
                        {b.code}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* 10-Digit Account Verification */}
        <div>
          <label
            htmlFor={`switch-account-input-${uid}`}
            className="block text-xs font-semibold text-[#525d6d]"
          >
            Account number
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id={`switch-account-input-${uid}`}
              type="text"
              inputMode="numeric"
              maxLength={10}
              value={accountNumber}
              onChange={(e) => {
                setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
                setVerifiedName(null);
                setLookupError(null);
              }}
              placeholder="0123456789"
              className="h-11 flex-1 min-w-0 rounded-xl border border-[#dfe5ee] bg-white px-3.5 text-sm font-mono tracking-wide text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#c7d1df] focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.06] focus:outline-none transition-[border-color,box-shadow] duration-150"
            />
            <button
              type="button"
              disabled={accountNumber.length !== 10 || !selectedBank || resolving}
              onClick={() => void verifyAccount()}
              className="h-11 shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
            >
              {resolving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{resolving ? 'Verifying…' : 'Verify Name'}</span>
            </button>
          </div>
        </div>

        {lookupError && (
          <p className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-xs text-[#991b1b]">
            {lookupError}
          </p>
        )}

        {verifiedName && selectedBank && (
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3.5 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-emerald-900 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>{verifiedName}</span>
              </p>
              <p className="mt-0.5 text-emerald-900/75">
                {selectedBank.name} ·{' '}
                <span className="font-mono">{accountNumber}</span>
              </p>
            </div>
            <span className="text-[11px] font-medium text-emerald-800/80">
              Account verified
            </span>
          </div>
        )}

        {/* Amount in BSC USDT */}
        <div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <label
              htmlFor={`switch-offramp-usdt-${uid}`}
              className="font-semibold text-[#525d6d]"
            >
              You send
            </label>
            {bscUsdtBal !== null && (
              <div className="flex items-center gap-2 text-[11.5px] text-[#64748b] tabular-nums">
                <span>
                  Available:{' '}
                  <strong className="font-semibold text-[#0f172a]">
                    {bscUsdtBal} USDT
                  </strong>
                </span>
                {bscUsdtMax && Number(bscUsdtMax) >= 1 && (
                  <button
                    type="button"
                    onClick={() => setAmountUsdt(bscUsdtMax)}
                    className="rounded-md bg-[#f1f4f8] px-1.5 py-0.5 text-[11px] font-semibold text-[#0f4c81] hover:bg-[#e2e8f0] cursor-pointer"
                  >
                    Max
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="mt-1.5 flex items-center gap-2.5 rounded-xl border border-[#dfe5ee] bg-white px-3.5 py-2.5 hover:border-[#c7d1df] focus-within:border-[#0d1117] focus-within:ring-[3px] focus-within:ring-[#0d1117]/[0.06] transition-[border-color,box-shadow] duration-150">
            <input
              id={`switch-offramp-usdt-${uid}`}
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              value={amountUsdt}
              onChange={(e) => {
                setAmountUsdt(e.target.value);
                setError(null);
              }}
              className="w-full min-w-0 bg-transparent text-[22px] font-bold tracking-[-0.025em] text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums focus:outline-none"
            />
            <span className="shrink-0 rounded-md bg-[#f1f4f8] px-2 py-1 font-mono text-[11px] font-semibold text-[#475569]">
              USDT · BSC
            </span>
          </div>
          {quoteError && (
            <p className="mt-1.5 text-xs text-[#991b1b]">{quoteError}</p>
          )}
        </div>
      </div>

      <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-4 rounded-b-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs text-[#525d6d]">You receive in bank</p>
          <p className="mt-0.5 text-[22px] font-bold tracking-[-0.025em] text-[#0f172a] tabular-nums">
            {quoteLoading ? (
              <span className="inline-flex items-center gap-2 text-sm font-medium tracking-normal text-[#64748b]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Calculating…</span>
              </span>
            ) : ngnReceive > 0 ? (
              `₦${ngnReceive.toLocaleString('en-US')}`
            ) : (
              '—'
            )}
          </p>
          <p className="mt-0.5 text-[11.5px] text-[#64748b] tabular-nums">
            {quote
              ? `₦${Math.round(quote.rate).toLocaleString('en-US')} / USDT · ${quote.settlement}`
              : 'Direct payout to your Nigerian bank'}
          </p>
        </div>

        {!hasRealWallet ? (
          <button
            type="button"
            onClick={connectWithPrivy}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Wallet className="h-4 w-4 shrink-0" />
            <span>Sign in to withdraw</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!verifiedName || !quote || busy}
            onClick={() => void executeLiveOfframp()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4 shrink-0" />
            )}
            <span>
              {busy
                ? step || 'Processing withdrawal…'
                : ngnReceive > 0
                  ? `Withdraw ₦${ngnReceive.toLocaleString('en-US')}`
                  : 'Withdraw'}
            </span>
          </button>
        )}
      </div>

      {error && (
        <div className="border-t border-[#f1f3f6] px-5 sm:px-6 py-3.5 text-xs text-[#991b1b] font-medium space-y-1.5">
          <p>{error}</p>
          {failedTxUrl && (
            <a
              href={failedTxUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
            >
              <span>Inspect tx on BscScan</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {activePayout && (
        <div className="border-t border-[#f1f3f6] px-5 sm:px-6 py-4 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {activePayout.status === 'completed' ? (
              <span className="font-semibold text-emerald-700 inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  ₦{Math.round(activePayout.amountNgn).toLocaleString('en-US')} paid to{' '}
                  {activePayout.accountName} ({activePayout.bankName})
                </span>
              </span>
            ) : activePayout.status === 'failed' ||
              activePayout.status === 'expired' ? (
              <span className="font-semibold text-[#991b1b]">
                Payout {activePayout.status} — USDT auto-refunds to your wallet
              </span>
            ) : (
              <span className="font-semibold text-[#0f4c81] inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                <span>
                  USDT sent — settling ₦
                  {Math.round(activePayout.amountNgn).toLocaleString('en-US')} to{' '}
                  {activePayout.accountName}…
                </span>
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setActivePayout(null);
                writeStoredJson(OFFRAMP_STORAGE_KEY, null);
              }}
              className="text-[11px] font-semibold text-[#64748b] hover:text-[#0f172a] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href={activePayout.bscScanUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
            >
              <span>View USDT transfer on BscScan</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            {activePayout.status !== 'completed' &&
              activePayout.status !== 'failed' &&
              activePayout.status !== 'expired' && (
                <button
                  type="button"
                  disabled={polling}
                  onClick={() => void pollOfframpStatus(activePayout.reference)}
                  className="inline-flex items-center gap-1 font-semibold text-[#525d6d] hover:text-[#0f172a] cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${polling ? 'animate-spin' : ''}`}
                  />
                  <span>Check payout</span>
                </button>
              )}
          </div>
        </div>
      )}
        </>
      )}
    </section>
  );
}
