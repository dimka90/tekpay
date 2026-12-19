'use client';

import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  Activity,
  ExternalLink,
  LayoutGrid,
  Loader2,
  LogOut,
  RefreshCw,
  ScrollText,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Store,
  Users,
} from 'lucide-react';
import { TekPayLoadingScreen, TekPayLogo } from '@/components/tekpay-logo';
import { bscScanAddressUrl } from '@/lib/me-bridge';
import { ME_EXPLORER_URL } from '@/lib/me-network';

interface OpenSwitchOrder {
  reference: string;
  country: string;
  countryCode: string;
  channel: string;
  localAmount: string;
  expectedUsdt: number;
  bridgedUsdt: string | null;
  userDestMe: string;
  deliveryMode: 'auto-bridge' | 'direct-bsc';
  bankName: string;
  accountMasked: string | null;
  switchStatus: string;
  bridgeStatus: string;
  bridgeTxHash: string | null;
  bridgeExplorerUrl: string | null;
  bridgeError: string | null;
  bridgeAttempts: number;
  createdAt: string;
  updatedAt: string;
}

interface AdminOverview {
  mode: string;
  switches: Record<string, boolean>;
  totals: {
    totalCompletedOrders: number;
    totalVolumeUsd: number;
    switchOrdersCount: number;
    shopOrdersCount: number;
    shopsCount: number;
    handlesCount: number;
    pilotClaimsCount: number;
    pilotMaxClaims: number;
    needsAttention: number;
    countriesCount: number;
    last24hOrders: number;
    last24hUsd: number;
  };
  relayers: {
    switchConfigured: boolean;
    bscAutoBridge: {
      configured: boolean;
      ready: boolean;
      address: string | null;
      bnbBalance: string | null;
      usdtBalance: string | null;
    };
    testnetMinter: {
      configured: boolean;
      address: string | null;
      mecBalance: string | null;
    };
  };
  days: {
    day: string;
    orders: number;
    volumeUsd: number;
    shopsAndTags: number;
  }[];
  openOrders: OpenSwitchOrder[];
}

interface AdminPaymentRow {
  id: string;
  kind: string;
  channel: string;
  status: string;
  detailStatus: string;
  amountLocal: string;
  amountUsd: string;
  to: string;
  from: string;
  txHash: string | null;
  explorerUrl: string | null;
  reason: string | null;
  createdAt: string;
}

interface AdminMerchantsData {
  shops: {
    id: string;
    slug: string;
    name: string;
    category: string;
    ownerWallet: string;
    ownerHandle: string | null;
    defaultToken: string;
    productsCount: number;
    ordersCount: number;
    volumeUsd: number;
    createdAt: string;
  }[];
  handles: {
    handle: string;
    displayName: string;
    kind: string;
    wallet: string | null;
    meIdMasked: string | null;
    verified: boolean;
    network: string;
    createdAt: string;
  }[];
}

interface AdminUsersData {
  claims: {
    id: string;
    meIdMasked: string;
    meAddressMasked: string | null;
    handle: string | null;
    network: string;
    rewardAmount: string;
    rewardToken: string;
    status: string;
    txHash: string | null;
    explorerUrl: string | null;
    claimedAt: string;
  }[];
  wallets: {
    wallet: string;
    handle: string | null;
    displayName: string | null;
    verified: boolean;
    shops: number;
    ordersReceived: number;
    volumeUsd: number;
    firstSeen: string;
  }[];
}

interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  subject: string | null;
  note: string | null;
  createdAt: string;
}

type Tab = 'overview' | 'payments' | 'merchants' | 'users' | 'controls' | 'audit';

const TABS: { id: Tab; label: string; icon: typeof LayoutGrid }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'payments', label: 'Payments', icon: Activity },
  { id: 'merchants', label: 'Merchants', icon: Store },
  { id: 'users', label: 'Users & Pilot', icon: Users },
  { id: 'controls', label: 'Controls', icon: SlidersHorizontal },
  { id: 'audit', label: 'Audit log', icon: ScrollText },
];

const SWITCH_LABELS: Record<string, { label: string; detail: string }> = {
  switch_onramp: {
    label: 'Live Switch Deposits (10 African Countries)',
    detail: 'Bank Transfer & Mobile Money on-ramp across NG, KE, GH, UG, TZ, RW, ZM, CI, SN, BJ',
  },
  switch_offramp: {
    label: 'Live Switch Bank Payouts',
    detail: 'BSC USDT → Nigerian Bank live withdrawals',
  },
  auto_bridge: {
    label: 'BSC → ME Mainnet Auto-Bridge Relayer',
    detail: 'Server-side Meta Earth Gravity Bridge auto-forwarding',
  },
  paystack_testnet: {
    label: 'Testnet Paystack Checkout',
    detail: 'Sandbox Naira checkout & ME Testnet tUSDT / MEC minting',
  },
};

const GOOD_STATUSES = new Set([
  'completed',
  'bridged',
  'paid',
  'settled_onchain',
  'verified',
  'running',
  'ready',
]);
const BAD_STATUSES = new Set([
  'failed',
  'expired',
  'paused',
  'low_gas',
]);

function formatLagosTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-NG', {
    timeZone: 'Africa/Lagos',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function shortStr(value: string | null | undefined): string {
  if (!value) return '—';
  if (value.length <= 18) return value;
  return `${value.slice(0, 8)}…${value.slice(-6)}`;
}

function StatusPill({ status, label }: { status: string; label?: string }) {
  const norm = status.toLowerCase();
  const cls = GOOD_STATUSES.has(norm)
    ? 'bg-emerald-50 text-emerald-700'
    : BAD_STATUSES.has(norm)
      ? 'bg-red-50 text-[#991b1b]'
      : 'bg-[#f1f5f9] text-[#475569]';
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${cls}`}
    >
      {(label || status).replace(/_/g, ' ')}
    </span>
  );
}

function StatCard({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-[#e8ecf2] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <span className="text-xs font-medium text-[#525d6d]">{label}</span>
      <span className="text-2xl font-bold tracking-tight text-[#0f172a] tabular-nums">
        {value}
      </span>
      {note && <span className="text-xs text-[#64748b]">{note}</span>}
    </div>
  );
}

function DailyBars({
  title,
  days,
  value,
  format,
}: {
  title: string;
  days: AdminOverview['days'];
  value: (day: AdminOverview['days'][number]) => number;
  format: (n: number) => string;
}) {
  const top = Math.max(1, ...days.map(value));
  const total = days.reduce((sum, d) => sum + value(d), 0);
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-[#e8ecf2] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-semibold text-[#0f172a]">{title}</span>
        <span className="text-xs text-[#64748b] tabular-nums">
          14 days · {format(total)}
        </span>
      </div>
      <div
        className="flex h-32 items-end gap-1.5"
        role="img"
        aria-label={`${title}, last 14 days`}
      >
        {days.map((day) => {
          const n = value(day);
          return (
            <div
              key={day.day}
              className="flex h-full flex-1 flex-col justify-end"
              title={`${day.day}: ${format(n)}`}
            >
              <div
                className={`w-full rounded-md transition-all ${
                  n > 0 ? 'bg-[#0f4c81]' : 'bg-[#eef1f5]'
                }`}
                style={{
                  height: n > 0 ? `${Math.max(8, (n / top) * 100)}%` : '4px',
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex justify-between text-[11px] text-[#64748b] font-mono">
        <span>{days[0]?.day.slice(5) || ''}</span>
        <span>Today (WAT)</span>
      </div>
    </div>
  );
}

function DataTable({
  head,
  children,
  empty,
}: {
  head: string[];
  children: ReactNode;
  empty: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-[#e8ecf2] bg-[#fafbfc] text-[11.5px] text-[#525d6d]">
          <tr>
            {head.map((col) => (
              <th
                key={col}
                className="px-4 py-3 font-semibold whitespace-nowrap"
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#f1f3f6]">{children}</tbody>
      </table>
      {empty && (
        <p className="px-4 py-10 text-center text-xs text-[#64748b]">
          Nothing recorded yet.
        </p>
      )}
    </div>
  );
}

function Td({
  children,
  mono = false,
  muted = false,
}: {
  children: ReactNode;
  mono?: boolean;
  muted?: boolean;
}) {
  return (
    <td
      className={`px-4 py-3 align-top ${mono ? 'font-mono text-[11.5px]' : ''} ${
        muted ? 'text-[#525d6d]' : 'text-[#0f172a]'
      }`}
    >
      {children}
    </td>
  );
}

const ADMIN_TAB_STORAGE_KEY = 'tekpay.admin.tab.v1';

/**
 * TekPay Back Office — modeled after 10kobo's clean admin console.
 * Uses a signed HttpOnly SameSite=Strict session cookie (`tekpay_admin_session`)
 * so refreshing stays signed in without exposing the raw token to localStorage.
 */
export function AdminConsole() {
  const [token, setToken] = useState('');
  const [checkingSession, setCheckingSession] = useState(true);
  const [signedIn, setSignedIn] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [payments, setPayments] = useState<AdminPaymentRow[] | null>(null);
  const [merchants, setMerchants] = useState<AdminMerchantsData | null>(null);
  const [usersData, setUsersData] = useState<AdminUsersData | null>(null);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);

  const [paymentQuery, setPaymentQuery] = useState('');
  const [paymentKind, setPaymentKind] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [userQuery, setUserQuery] = useState('');

  // Restore existing HttpOnly admin session & last active tab across page refreshes
  useEffect(() => {
    let active = true;
    try {
      const savedTab = window.sessionStorage.getItem(ADMIN_TAB_STORAGE_KEY) as Tab | null;
      if (savedTab && TABS.some((t) => t.id === savedTab)) {
        setTab(savedTab);
      }
    } catch {
      // Ignore storage restriction
    }
    fetch('/api/admin/auth', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((r) => r.json().catch(() => null))
      .then((data: { ok?: boolean; authenticated?: boolean } | null) => {
        if (!active) return;
        if (data?.authenticated) {
          setSignedIn(true);
        }
      })
      .catch(() => {
        // Fall through to sign-in screen
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectTab = useCallback((next: Tab) => {
    setTab(next);
    try {
      window.sessionStorage.setItem(ADMIN_TAB_STORAGE_KEY, next);
    } catch {
      // Ignore storage restriction
    }
  }, []);

  const call = useCallback(
    async <T,>(path: string, body?: object): Promise<T> => {
      const res = await fetch(`/api/admin/${path}`, {
        method: body ? 'POST' : 'GET',
        credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        ...(body ? { body: JSON.stringify(body) } : {}),
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as
        | (T & { ok?: boolean; error?: string })
        | null;
      if (res.status === 401) {
        setSignedIn(false);
      }
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Request failed.');
      }
      return json as T;
    },
    []
  );

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await call<AdminOverview>('overview');
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load overview.');
    } finally {
      setLoading(false);
    }
  }, [call]);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (paymentQuery.trim()) qs.set('q', paymentQuery.trim());
      if (paymentKind) qs.set('kind', paymentKind);
      if (paymentStatus) qs.set('status', paymentStatus);
      const data = await call<{ payments: AdminPaymentRow[] }>(
        `payments?${qs.toString()}`
      );
      setPayments(data.payments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load payments.');
    } finally {
      setLoading(false);
    }
  }, [call, paymentQuery, paymentKind, paymentStatus]);

  const loadMerchants = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await call<AdminMerchantsData>('merchants');
      setMerchants(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not load merchants.'
      );
    } finally {
      setLoading(false);
    }
  }, [call]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await call<AdminUsersData>(
        `users?q=${encodeURIComponent(userQuery.trim())}`
      );
      setUsersData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load users.');
    } finally {
      setLoading(false);
    }
  }, [call, userQuery]);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await call<{ entries: AuditEntry[] }>('audit');
      setAudit(data.entries);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not load audit log.'
      );
    } finally {
      setLoading(false);
    }
  }, [call]);

  const refreshActiveTab = useCallback(() => {
    if (tab === 'overview' || tab === 'controls') return loadOverview();
    if (tab === 'payments') return loadPayments();
    if (tab === 'merchants') return loadMerchants();
    if (tab === 'users') return loadUsers();
    return loadAudit();
  }, [tab, loadOverview, loadPayments, loadMerchants, loadUsers, loadAudit]);

  useEffect(() => {
    if (!signedIn) return;
    const delay = tab === 'payments' || tab === 'users' ? 250 : 0;
    const timer = setTimeout(() => {
      void refreshActiveTab();
    }, delay);
    return () => clearTimeout(timer);
  }, [signedIn, tab, refreshActiveTab]);

  async function handleSignIn(e: FormEvent) {
    e.preventDefault();
    const candidate = token.trim();
    if (!candidate) return;
    setAuthBusy(true);
    setError(null);
    try {
      const authRes = await fetch('/api/admin/auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: candidate }),
        cache: 'no-store',
      });
      const authJson = (await authRes.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!authRes.ok || !authJson?.ok) {
        throw new Error(authJson?.error || 'Sign-in failed.');
      }
      setToken('');
      setSignedIn(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      setError(
        msg === 'Not allowed' ? 'That admin token is not valid.' : msg
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    try {
      await fetch('/api/admin/auth', {
        method: 'DELETE',
        credentials: 'same-origin',
        cache: 'no-store',
      });
    } catch {
      // Clear local state regardless
    }
    try {
      window.sessionStorage.removeItem(ADMIN_TAB_STORAGE_KEY);
    } catch {
      // Ignore storage restriction
    }
    setToken('');
    setSignedIn(false);
    setOverview(null);
    setPayments(null);
    setMerchants(null);
    setUsersData(null);
    setAudit(null);
    setError(null);
  }

  async function toggleSwitch(name: string, nextPaused: boolean) {
    const label = SWITCH_LABELS[name]?.label || name;
    if (
      nextPaused &&
      !window.confirm(`Pause "${label}" for all TekPay users right now?`)
    ) {
      return;
    }
    setActionBusy(name);
    setError(null);
    try {
      await call('switches', { name, paused: nextPaused });
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not update rail switch.'
      );
    } finally {
      setActionBusy(null);
    }
  }

  async function runOrderAction(
    reference: string,
    action: 'reconcile' | 'resolve',
    status?: 'bridged' | 'failed'
  ) {
    let note: string | undefined;
    if (action === 'resolve' && status) {
      const entered = window.prompt(
        `Mark ${reference} as ${status}. Add a short audit note:`
      );
      if (!entered || entered.trim().length < 3) return;
      note = entered.trim();
    }
    setActionBusy(reference);
    setError(null);
    try {
      await call('orders/action', { reference, action, status, note });
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Order recovery action failed.'
      );
    } finally {
      setActionBusy(null);
    }
  }

  if (checkingSession) {
    return <TekPayLoadingScreen />;
  }

  if (!signedIn) {
    return (
      <main className="grid min-h-dvh place-items-center bg-[#f8f9fb] px-4">
        <form
          onSubmit={(e) => void handleSignIn(e)}
          className="w-full max-w-sm rounded-2xl border border-[#e8ecf2] bg-white p-7 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-5"
        >
          <div className="flex items-center justify-between gap-3">
            <TekPayLogo size="md" />
            <span className="text-xs font-semibold text-[#525d6d]">
              Back Office
            </span>
          </div>

          <div>
            <label
              htmlFor="admin-token-input"
              className="block text-xs font-semibold text-[#525d6d]"
            >
              Admin token
            </label>
            <input
              id="admin-token-input"
              type="password"
              autoComplete="off"
              autoFocus
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste ADMIN_TOKEN"
              className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={authBusy || !token.trim()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
          >
            {authBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{authBusy ? 'Verifying…' : 'Open Back Office'}</span>
          </button>

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-xs text-[#991b1b]"
            >
              {error}
            </p>
          )}
        </form>
      </main>
    );
  }

  const pausedCount = overview
    ? Object.values(overview.switches).filter(Boolean).length
    : 0;

  return (
    <div className="flex min-h-dvh bg-[#f8f9fb] text-[#0f172a]">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-[#e8ecf2] bg-white p-4 md:flex">
        <div className="mb-6 flex items-center justify-between px-2 pt-1">
          <TekPayLogo size="sm" />
          <span className="text-[11px] font-semibold text-[#64748b]">Ops</span>
        </div>

        <nav aria-label="Back office sections" className="flex flex-col gap-1">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => selectTab(id)}
                className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#f1f5f9] text-[#0f172a]'
                    : 'text-[#525d6d] hover:bg-[#f8f9fb] hover:text-[#0f172a]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </span>
                {id === 'controls' && pausedCount > 0 && (
                  <span className="rounded-full bg-[#991b1b] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {pausedCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto border-t border-[#f1f3f6] pt-4 px-2 space-y-2 text-xs text-[#525d6d]">
          <div className="flex items-center justify-between">
            <span>Mode</span>
            <span className="font-mono font-semibold text-[#0f172a]">
              {overview?.mode || '—'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Nav */}
        <header className="sticky top-0 z-20 border-b border-[#e8ecf2] bg-white md:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <TekPayLogo size="sm" />
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="text-xs font-semibold text-[#525d6d] cursor-pointer"
            >
              Sign out
            </button>
          </div>
          <nav
            aria-label="Back office sections"
            className="flex items-center gap-1 overflow-x-auto px-3 pb-2.5"
          >
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => selectTab(id)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  tab === id
                    ? 'bg-[#0d1117] text-white'
                    : 'text-[#525d6d] hover:bg-[#f3f5f8]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-7 sm:px-8 space-y-6">
          {error && (
            <p
              role="alert"
              className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-4 py-3 text-xs text-[#991b1b] font-medium"
            >
              {error}
            </p>
          )}

          {/* OVERVIEW */}
          {tab === 'overview' && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
                    Overview
                  </h1>
                  <p className="mt-0.5 text-xs text-[#525d6d]">
                    TekPay operations across 10 African markets, BNB Chain, TRON &amp; ME Network (Lagos time).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadOverview()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                  />
                  <span>Refresh</span>
                </button>
              </div>

              {overview && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <StatCard
                      label="Settled orders & deposits"
                      value={overview.totals.totalCompletedOrders}
                      note={`${overview.totals.last24hOrders} in the last 24 hours`}
                    />
                    <StatCard
                      label="Settled volume"
                      value={`$${overview.totals.totalVolumeUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                      note={`$${overview.totals.last24hUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} in the last 24h`}
                    />
                    <StatCard
                      label="Shops & @tags"
                      value={`${overview.totals.shopsCount} / ${overview.totals.handlesCount}`}
                      note={`${overview.totals.countriesCount} African Switch markets live`}
                    />
                    <StatCard
                      label="Needs attention"
                      value={
                        <span
                          className={
                            overview.totals.needsAttention > 0
                              ? 'text-[#991b1b]'
                              : 'text-emerald-700'
                          }
                        >
                          {overview.totals.needsAttention}
                        </span>
                      }
                      note={
                        overview.totals.needsAttention > 0
                          ? 'Review in Controls'
                          : 'All clear'
                      }
                    />
                  </div>

                  <div className="grid gap-3 lg:grid-cols-2">
                    <DailyBars
                      title="Settled orders & deposits"
                      days={overview.days}
                      value={(d) => d.orders}
                      format={(n) => `${n}`}
                    />
                    <DailyBars
                      title="Settled volume (USD)"
                      days={overview.days}
                      value={(d) => d.volumeUsd}
                      format={(n) => `$${n.toLocaleString('en-US')}`}
                    />
                  </div>

                  {/* Relayer & Treasury Health */}
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <StatCard
                      label="BSC Auto-Bridge Relayer"
                      value={
                        overview.relayers.bscAutoBridge.bnbBalance !== null
                          ? `${overview.relayers.bscAutoBridge.bnbBalance} BNB`
                          : 'Unconfigured'
                      }
                      note={
                        overview.relayers.bscAutoBridge.address ? (
                          <span className="flex flex-wrap items-center gap-1.5">
                            <StatusPill
                              status={
                                overview.relayers.bscAutoBridge.ready
                                  ? 'ready'
                                  : 'low_gas'
                              }
                              label={
                                overview.relayers.bscAutoBridge.ready
                                  ? 'Ready'
                                  : 'Needs BNB gas'
                              }
                            />
                            <a
                              href={bscScanAddressUrl(
                                overview.relayers.bscAutoBridge.address
                              )}
                              target="_blank"
                              rel="noreferrer"
                              className="font-mono text-[#0f4c81] hover:underline"
                            >
                              {shortStr(overview.relayers.bscAutoBridge.address)}
                            </a>
                          </span>
                        ) : (
                          'Set BSC_BRIDGE_RELAYER_PRIVATE_KEY'
                        )
                      }
                    />
                    <StatCard
                      label="Relayer USDT held (BSC)"
                      value={
                        overview.relayers.bscAutoBridge.usdtBalance !== null
                          ? `${overview.relayers.bscAutoBridge.usdtBalance} USDT`
                          : '—'
                      }
                      note="Pending auto-bridge liquidity"
                    />
                    <StatCard
                      label="ME Testnet Minter"
                      value={
                        overview.relayers.testnetMinter.mecBalance !== null
                          ? `${overview.relayers.testnetMinter.mecBalance} MEC`
                          : 'Unconfigured'
                      }
                      note={
                        overview.relayers.testnetMinter.address ? (
                          <a
                            href={`${ME_EXPLORER_URL}/address/${overview.relayers.testnetMinter.address}`}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono text-[#0f4c81] hover:underline"
                          >
                            {shortStr(overview.relayers.testnetMinter.address)}
                          </a>
                        ) : (
                          'Chain 400 minter'
                        )
                      }
                    />
                    <StatCard
                      label="ME ID Pilot claims"
                      value={`${overview.totals.pilotClaimsCount} / ${overview.totals.pilotMaxClaims}`}
                      note={
                        overview.relayers.switchConfigured
                          ? 'Live Switch API connected'
                          : 'Switch API offline'
                      }
                    />
                  </div>
                </>
              )}
            </>
          )}

          {/* PAYMENTS */}
          {tab === 'payments' && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
                    Payments
                  </h1>
                  <p className="mt-0.5 text-xs text-[#525d6d]">
                    Live Switch deposits (10 African countries) and recorded Shop Orders.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadPayments()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                  />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="h-4 w-4 text-[#64748b] absolute left-3.5 top-2.5 pointer-events-none" />
                  <input
                    type="search"
                    value={paymentQuery}
                    onChange={(e) => setPaymentQuery(e.target.value)}
                    placeholder="Search reference, shop, country, address, or tx…"
                    aria-label="Search payments"
                    className="w-full rounded-xl border border-[#e2e8f0] bg-white pl-9 pr-3.5 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#0d1117] focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Filter by rail"
                  value={paymentKind}
                  onChange={(e) => setPaymentKind(e.target.value)}
                  className="rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-medium text-[#0f172a] cursor-pointer"
                >
                  <option value="">All rails</option>
                  <option value="switch_deposit">Switch Deposit</option>
                  <option value="shop_order">Shop Order</option>
                </select>
                <select
                  aria-label="Filter by status"
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value)}
                  className="rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-medium text-[#0f172a] cursor-pointer"
                >
                  <option value="">All statuses</option>
                  <option value="completed">Completed</option>
                  <option value="submitted">Submitted</option>
                  <option value="processing">Processing</option>
                  <option value="waiting">Waiting</option>
                  <option value="failed">Failed</option>
                  <option value="expired">Expired</option>
                </select>
              </div>

              <DataTable
                head={[
                  'When',
                  'Rail',
                  'To',
                  'From',
                  'Amount',
                  'Status',
                  'Tx / Ref',
                ]}
                empty={(payments ?? []).length === 0}
              >
                {(payments ?? []).map((row) => (
                  <tr key={`${row.kind}-${row.id}`}>
                    <Td muted>{formatLagosTime(row.createdAt)}</Td>
                    <Td>
                      <span className="block font-semibold text-[#0f172a]">
                        {row.kind === 'switch_deposit'
                          ? 'Switch Deposit'
                          : 'Shop Order'}
                      </span>
                      <span className="block text-[11px] text-[#64748b]">
                        {row.channel}
                      </span>
                    </Td>
                    <Td mono>{shortStr(row.to)}</Td>
                    <Td muted>{shortStr(row.from)}</Td>
                    <Td>
                      <span className="block font-semibold whitespace-nowrap tabular-nums">
                        {row.amountLocal}
                      </span>
                      <span className="block text-[11px] text-[#64748b] font-mono">
                        {row.amountUsd}
                      </span>
                    </Td>
                    <Td>
                      <StatusPill status={row.status} />
                      {row.reason && (
                        <span className="mt-1 block max-w-52 text-[11px] text-[#991b1b]">
                          {row.reason}
                        </span>
                      )}
                    </Td>
                    <Td mono>
                      {row.explorerUrl && row.txHash ? (
                        <a
                          href={row.explorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[#0f4c81] hover:underline"
                        >
                          <span>{shortStr(row.txHash)}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ) : (
                        shortStr(row.id)
                      )}
                    </Td>
                  </tr>
                ))}
              </DataTable>
            </>
          )}

          {/* MERCHANTS */}
          {tab === 'merchants' && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
                    Merchants
                  </h1>
                  <p className="mt-0.5 text-xs text-[#525d6d]">
                    Storefronts and registered TekPay @tags.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadMerchants()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                  />
                  <span>Refresh</span>
                </button>
              </div>

              <h2 className="text-sm font-semibold text-[#0f172a]">
                Storefronts ({merchants?.shops.length ?? 0})
              </h2>
              <DataTable
                head={[
                  'Shop',
                  'Owner',
                  'Category',
                  'Items',
                  'Orders',
                  'Volume',
                  'Created',
                ]}
                empty={(merchants?.shops ?? []).length === 0}
              >
                {(merchants?.shops ?? []).map((s) => (
                  <tr key={s.id}>
                    <Td>
                      <a
                        href={`/shop/${s.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-[#0f4c81] hover:underline inline-flex items-center gap-1"
                      >
                        <span>{s.name}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <span className="block font-mono text-[11px] text-[#64748b]">
                        /shop/{s.slug}
                      </span>
                    </Td>
                    <Td mono>
                      {s.ownerHandle ? `@${s.ownerHandle}` : shortStr(s.ownerWallet)}
                    </Td>
                    <Td muted>{s.category}</Td>
                    <Td>{s.productsCount}</Td>
                    <Td>{s.ordersCount}</Td>
                    <Td mono>${s.volumeUsd.toFixed(2)}</Td>
                    <Td muted>{formatLagosTime(s.createdAt)}</Td>
                  </tr>
                ))}
              </DataTable>

              <h2 className="text-sm font-semibold text-[#0f172a] pt-2">
                Registered @tags ({merchants?.handles.length ?? 0})
              </h2>
              <DataTable
                head={[
                  '@Tag',
                  'Name',
                  'Type',
                  'Wallet',
                  'ME ID',
                  'Status',
                  'Created',
                ]}
                empty={(merchants?.handles ?? []).length === 0}
              >
                {(merchants?.handles ?? []).map((h) => (
                  <tr key={h.handle}>
                    <Td mono>@{h.handle}</Td>
                    <Td>{h.displayName}</Td>
                    <Td muted>{h.kind}</Td>
                    <Td mono>{shortStr(h.wallet)}</Td>
                    <Td mono muted>
                      {h.meIdMasked || '—'}
                    </Td>
                    <Td>
                      <StatusPill
                        status={h.verified ? 'verified' : 'unverified'}
                      />
                    </Td>
                    <Td muted>{formatLagosTime(h.createdAt)}</Td>
                  </tr>
                ))}
              </DataTable>
            </>
          )}

          {/* USERS & PILOT */}
          {tab === 'users' && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
                    Users &amp; ME ID Pilot
                  </h1>
                  <p className="mt-0.5 text-xs text-[#525d6d]">
                    Active wallets and verified ME ID pilot reward claims.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadUsers()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                  />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="relative">
                <Search className="h-4 w-4 text-[#64748b] absolute left-3.5 top-2.5 pointer-events-none" />
                <input
                  type="search"
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="Search by @tag, wallet address, or ME ID…"
                  aria-label="Search users"
                  className="w-full rounded-xl border border-[#e2e8f0] bg-white pl-9 pr-3.5 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#0d1117] focus:outline-none"
                />
              </div>

              <h2 className="text-sm font-semibold text-[#0f172a]">
                Active Wallets ({usersData?.wallets.length ?? 0})
              </h2>
              <DataTable
                head={[
                  'Wallet / @Tag',
                  'ME ID',
                  'Shops',
                  'Orders',
                  'Volume',
                  'First seen',
                ]}
                empty={(usersData?.wallets ?? []).length === 0}
              >
                {(usersData?.wallets ?? []).map((w) => (
                  <tr key={w.wallet}>
                    <Td>
                      <span className="block font-semibold text-[#0f172a]">
                        {w.handle || w.displayName || 'Wallet User'}
                      </span>
                      <span className="block font-mono text-[11px] text-[#64748b]">
                        {shortStr(w.wallet)}
                      </span>
                    </Td>
                    <Td>
                      <StatusPill
                        status={w.verified ? 'verified' : 'unverified'}
                      />
                    </Td>
                    <Td>{w.shops}</Td>
                    <Td>{w.ordersReceived}</Td>
                    <Td mono>${w.volumeUsd.toFixed(2)}</Td>
                    <Td muted>{formatLagosTime(w.firstSeen)}</Td>
                  </tr>
                ))}
              </DataTable>

              <h2 className="text-sm font-semibold text-[#0f172a] pt-2">
                ME ID Pilot Claims ({usersData?.claims.length ?? 0})
              </h2>
              <DataTable
                head={[
                  'Claimed',
                  'ME ID',
                  '@Tag',
                  'Network',
                  'Reward',
                  'Status',
                  'Tx',
                ]}
                empty={(usersData?.claims ?? []).length === 0}
              >
                {(usersData?.claims ?? []).map((c) => (
                  <tr key={c.id}>
                    <Td muted>{formatLagosTime(c.claimedAt)}</Td>
                    <Td mono>{c.meIdMasked}</Td>
                    <Td mono>{c.handle ? `@${c.handle}` : '—'}</Td>
                    <Td muted>{c.network}</Td>
                    <Td mono>
                      {c.rewardAmount} {c.rewardToken}
                    </Td>
                    <Td>
                      <StatusPill status={c.status} />
                    </Td>
                    <Td mono>
                      {c.explorerUrl && c.txHash ? (
                        <a
                          href={c.explorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[#0f4c81] hover:underline"
                        >
                          <span>{shortStr(c.txHash)}</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        '—'
                      )}
                    </Td>
                  </tr>
                ))}
              </DataTable>
            </>
          )}

          {/* CONTROLS (Kill Switches + Open/Stuck Bridge Recovery) */}
          {tab === 'controls' && overview && (
            <>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
                  Controls
                </h1>
                <p className="mt-0.5 text-xs text-[#525d6d]">
                  Emergency payment rail kill switches and manual Switch auto-bridge recovery. Every action writes to the audit log.
                </p>
              </div>

              <ul className="divide-y divide-[#f1f3f6] overflow-hidden rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                {Object.entries(overview.switches).map(([name, isPaused]) => {
                  const meta = SWITCH_LABELS[name] || {
                    label: name,
                    detail: '',
                  };
                  const busy = actionBusy === name;
                  return (
                    <li
                      key={name}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[#0f172a]">
                            {meta.label}
                          </span>
                          <StatusPill
                            status={isPaused ? 'paused' : 'running'}
                            label={isPaused ? 'Paused' : 'Running'}
                          />
                        </div>
                        {meta.detail && (
                          <p className="text-xs text-[#64748b]">{meta.detail}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void toggleSwitch(name, !isPaused)}
                        className={`shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                          isPaused
                            ? 'bg-[#0d1117] text-white hover:bg-[#1f2937]'
                            : 'border border-[#e2e8f0] bg-white text-[#0f172a] hover:bg-[#f8f9fb]'
                        }`}
                      >
                        {busy ? 'Saving…' : isPaused ? 'Resume' : 'Pause'}
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="pt-2 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#0f172a] inline-flex items-center gap-1.5">
                    <ShieldAlert className="h-4 w-4 text-[#0f4c81]" />
                    <span>
                      Open &amp; Pending Switch Deposits ({overview.openOrders.length})
                    </span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => void loadOverview()}
                    className="text-xs font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                  >
                    Refresh
                  </button>
                </div>

                {overview.openOrders.length === 0 ? (
                  <p className="rounded-2xl border border-[#e8ecf2] bg-white px-5 py-7 text-xs text-[#64748b]">
                    All clear — no stuck or pending Switch deposits right now.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {overview.openOrders.map((ord) => {
                      const busy = actionBusy === ord.reference;
                      return (
                        <li
                          key={ord.reference}
                          className="rounded-2xl border border-[#e8ecf2] bg-white p-5 space-y-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#0f172a]">
                              {ord.localAmount} ({ord.expectedUsdt.toFixed(2)} USDT) ·{' '}
                              {ord.country} {ord.channel}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <StatusPill
                                status={ord.switchStatus}
                                label={`Switch: ${ord.switchStatus}`}
                              />
                              <StatusPill
                                status={ord.bridgeStatus}
                                label={`Bridge: ${ord.bridgeStatus}`}
                              />
                            </div>
                          </div>

                          <p className="text-[#525d6d] font-mono text-[11.5px]">
                            Ref: {ord.reference} · Dest: {shortStr(ord.userDestMe)} ·{' '}
                            {formatLagosTime(ord.createdAt)}
                          </p>

                          {ord.bridgeError && (
                            <p className="text-[#991b1b] font-medium">
                              {ord.bridgeError} (Attempts: {ord.bridgeAttempts})
                            </p>
                          )}

                          {ord.bridgeExplorerUrl && ord.bridgeTxHash && (
                            <a
                              href={ord.bridgeExplorerUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[#0f4c81] hover:underline"
                            >
                              <span>{shortStr(ord.bridgeTxHash)}</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}

                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runOrderAction(ord.reference, 'reconcile')
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 cursor-pointer"
                            >
                              {busy && (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              )}
                              <span>Check &amp; Retry Bridge</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runOrderAction(
                                  ord.reference,
                                  'resolve',
                                  'bridged'
                                )
                              }
                              className="rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] cursor-pointer"
                            >
                              Mark bridged
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runOrderAction(
                                  ord.reference,
                                  'resolve',
                                  'failed'
                                )
                              }
                              className="rounded-xl border border-[#fecaca] bg-white px-3 py-1.5 text-xs font-semibold text-[#991b1b] hover:bg-[#fef2f2] cursor-pointer"
                            >
                              Mark failed
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}

          {/* AUDIT LOG */}
          {tab === 'audit' && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
                    Audit log
                  </h1>
                  <p className="mt-0.5 text-xs text-[#525d6d]">
                    Last 200 back-office actions (rail switches, manual bridge reconciliations, and resolutions).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadAudit()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                  />
                  <span>Refresh</span>
                </button>
              </div>

              <DataTable
                head={['When', 'Actor', 'Action', 'Subject', 'Note']}
                empty={(audit ?? []).length === 0}
              >
                {(audit ?? []).map((entry) => (
                  <tr key={entry.id}>
                    <Td muted>{formatLagosTime(entry.createdAt)}</Td>
                    <Td>{entry.actor}</Td>
                    <Td mono>{entry.action}</Td>
                    <Td mono>{shortStr(entry.subject)}</Td>
                    <Td muted>{entry.note || '—'}</Td>
                  </tr>
                ))}
              </DataTable>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
