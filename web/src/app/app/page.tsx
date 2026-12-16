'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Bot,
  Building2,
  Check,
  ChevronRight,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Home,
  LogOut,
  QrCode,
  ShieldCheck,
  Sparkles,
  Store,
  Wallet,
  X,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import { PayTab } from '@/components/workspace/pay-tab';
import { BankTab } from '@/components/workspace/bank-tab';
import { AiAgentTab } from '@/components/workspace/ai-agent-tab';
import { ProofTab } from '@/components/workspace/proof-tab';
import { formatFiat, type DisplayCurrency } from '@/lib/fx';

type TabId = 'home' | 'pay' | 'bank' | 'ai' | 'proof';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];

const TABS: Array<{ id: TabId; label: string; shortLabel: string; icon: typeof Home }> = [
  { id: 'home', label: 'Overview', shortLabel: 'Home', icon: Home },
  { id: 'pay', label: 'Pay & Shop', shortLabel: 'Pay', icon: CreditCard },
  { id: 'bank', label: 'Bank Bridge', shortLabel: 'Bank', icon: Building2 },
  { id: 'ai', label: 'AI Agent', shortLabel: 'AI', icon: Bot },
  { id: 'proof', label: 'On-Chain Proof', shortLabel: 'Proof', icon: ShieldCheck },
];

function WorkspaceInner() {
  const search = useSearchParams();
  const initialTabParam = search.get('tab') as TabId | null;
  const [tab, setTab] = useState<TabId>(
    initialTabParam && TABS.some((t) => t.id === initialTabParam)
      ? initialTabParam
      : 'home'
  );
  const [copiedAddr, setCopiedAddr] = useState(false);

  useEffect(() => {
    if (initialTabParam && TABS.some((t) => t.id === initialTabParam)) {
      setTab(initialTabParam);
    }
  }, [initialTabParam]);

  const {
    address,
    email,
    authMode,
    mecBalance,
    tUsdtBalance,
    currency,
    setCurrency,
    fx,
    hideBalances,
    toggleHideBalances,
    activities,
    connectWithPrivy,
    connectInjectedWallet,
    enterGuestDemo,
    disconnect,
    statusMessage,
    clearStatus,
  } = useTekPayWallet();

  const mecNum = Number(mecBalance || 0);
  const tUsdtNum = Number(tUsdtBalance || 0);
  const totalUsd = tUsdtNum + mecNum * fx.mecUsdPrice;
  const ngnPerUsd = Math.round(fx.rates.NGN || 1380);

  async function copyAddress() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  const accountInitial = email
    ? email[0].toUpperCase()
    : authMode === 'guest'
      ? 'S'
      : address
        ? address.slice(2, 3).toUpperCase()
        : 'T';

  const accountLabel = email
    ? email
    : authMode === 'guest'
      ? 'Sandbox Demo'
      : address
        ? `${address.slice(0, 6)}…${address.slice(-4)}`
        : 'Preview Mode';

  return (
    <div className="min-h-screen bg-[#f8f9fb] flex flex-col lg:flex-row">
      {/* Desktop Clean Minimal Docked Left Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-[224px] lg:shrink-0 lg:sticky lg:top-0 lg:h-screen border-r border-[#eceef2] bg-white">
        <div className="px-5 pt-6 pb-5 shrink-0">
          <Link href="/" className="inline-flex items-center gap-2.5 text-[#0d1117]">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0d1117] text-white font-bold text-xs tracking-tight">
              T
            </span>
            <span className="text-[19px] font-extrabold tracking-tight">
              TekPay<span className="text-[#0f4c81]">.</span>
            </span>
          </Link>
        </div>

        <nav
          aria-label="Workspace navigation"
          className="flex-1 overflow-y-auto px-3 py-1 space-y-0.5"
        >
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#f3f5f8] text-[#0f172a] font-semibold'
                    : 'text-[#525d6d] font-medium hover:bg-[#f8f9fb] hover:text-[#0f172a]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-[#0f172a]' : 'text-[#7c8798]'
                  }`}
                />
                <span>{t.label}</span>
              </button>
            );
          })}

          <div className="pt-3 mt-3 border-t border-[#f1f3f6] space-y-0.5">
            <Link
              href="/demo-shop"
              className="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium text-[#525d6d] hover:bg-[#f8f9fb] hover:text-[#0f172a] transition-colors"
            >
              <Store className="h-4 w-4 shrink-0 text-[#7c8798]" />
              <span>Demo Shop</span>
            </Link>
            <Link
              href="/till"
              className="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium text-[#525d6d] hover:bg-[#f8f9fb] hover:text-[#0f172a] transition-colors"
            >
              <QrCode className="h-4 w-4 shrink-0 text-[#7c8798]" />
              <span>QR Till</span>
            </Link>
          </div>
        </nav>

        {/* Bottom Docked Wallet + Account + Sign Out */}
        <div className="shrink-0 border-t border-[#f0f2f5] px-4 py-4 bg-white">
          {address ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                <span className="text-[#525d6d]">Wallet</span>
                <button
                  type="button"
                  onClick={() => void copyAddress()}
                  title="Copy wallet address"
                  className="inline-flex items-center gap-1.5 font-mono text-[#525d6d] hover:text-[#0f172a] cursor-pointer transition-colors"
                >
                  <span>
                    {address.slice(0, 6)}…{address.slice(-4)}
                  </span>
                  {copiedAddr ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3 text-[#94a3b8]" />
                  )}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f3f5f8] text-[11px] font-bold text-[#0f172a]">
                    {accountInitial}
                  </span>
                  <span className="text-[12.5px] font-medium text-[#0f172a] truncate">
                    {accountLabel}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void disconnect()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f3f5f8] hover:text-[#0f172a] cursor-pointer transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={connectWithPrivy}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
            >
              <span>Sign in</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Slim Top Header */}
      <header className="no-print lg:hidden sticky top-0 z-40 h-14 border-b border-[#eceef2] bg-white/95 backdrop-blur-md px-4 flex items-center justify-between gap-2">
        <Link href="/" className="flex items-center gap-2 text-[#0d1117] shrink-0">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0d1117] text-white font-bold text-xs">
            T
          </span>
          <span className="text-[17px] font-extrabold tracking-tight">
            TekPay<span className="text-[#0f4c81]">.</span>
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <div
            className="flex items-center rounded-full border border-[#e5e9f0] bg-[#f8f9fb] p-0.5"
            role="group"
            aria-label="Display currency"
          >
            {CURRENCIES.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={currency === c}
                onClick={() => setCurrency(c)}
                className={`rounded-full px-2.5 py-1 text-[10.5px] font-bold transition-colors cursor-pointer ${
                  currency === c
                    ? 'bg-[#0d1117] text-white'
                    : 'text-[#64748b]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          {address ? (
            <button
              type="button"
              onClick={() => void disconnect()}
              title="Sign out"
              aria-label="Sign out"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#e5e9f0] bg-white text-[#525d6d] hover:text-[#0f172a] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={connectWithPrivy}
              className="rounded-full bg-[#0d1117] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              Sign in
            </button>
          )}
        </div>
      </header>

      {/* Calm Spacious Main Canvas — No Heavy Top Bar */}
      <main
        id="main-content"
        className="flex-1 min-w-0 px-4 sm:px-6 lg:px-10 pt-6 lg:pt-12 pb-28 lg:pb-14"
      >
        <div
          className={`mx-auto w-full ${
            tab === 'home' ? 'max-w-[780px]' : 'max-w-[920px]'
          }`}
        >
          {statusMessage && (
            <div className="mb-5 rounded-xl border border-[#e5e9f0] bg-white px-4 py-2.5 text-xs text-[#334155] flex items-center justify-between gap-2">
              <span>{statusMessage}</span>
              <button
                type="button"
                onClick={clearStatus}
                className="text-[#94a3b8] hover:text-[#0f172a] cursor-pointer"
                aria-label="Dismiss message"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {tab === 'home' && (
            <div className="space-y-5">
              {/* Block 1: Single Calm Pure-White Balance Card (Till-inspired minimalism) */}
              <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
                <div className="px-6 sm:px-7 pt-6 pb-6">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[13px] font-medium text-[#64748b]">
                      Available balance · ME Network
                    </p>

                    <div className="flex items-center gap-2">
                      <div
                        className="hidden sm:flex items-center rounded-lg bg-[#f3f5f8] p-0.5"
                        role="group"
                        aria-label="Display currency"
                      >
                        {CURRENCIES.map((c) => (
                          <button
                            key={c}
                            type="button"
                            aria-pressed={currency === c}
                            onClick={() => setCurrency(c)}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                              currency === c
                                ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                                : 'text-[#64748b] hover:text-[#0f172a]'
                            }`}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={toggleHideBalances}
                        aria-label="Toggle balance visibility"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#7c8798] hover:bg-[#f3f5f8] hover:text-[#0f172a] cursor-pointer transition-colors"
                      >
                        {hideBalances ? (
                          <Eye className="h-4 w-4" />
                        ) : (
                          <EyeOff className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <p className="mt-2 text-[42px] font-bold tracking-[-0.035em] text-[#0f172a] leading-none tabular-nums">
                    {hideBalances
                      ? '••••••'
                      : formatFiat(totalUsd, currency, fx.rates)}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#64748b]">
                    <span className="font-mono">
                      {hideBalances
                        ? '•••• MEC · •••• tUSDT'
                        : `${mecBalance} MEC · ${tUsdtBalance} tUSDT`}
                    </span>
                    {address && tUsdtNum === 0 && (
                      <button
                        type="button"
                        onClick={() => setTab('pay')}
                        className="inline-flex items-center gap-0.5 font-medium text-[#0f4c81] hover:underline cursor-pointer"
                      >
                        <span>Claim 1,000 test tUSDT</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Two Quiet Full-Width Summary Rows */}
                <div className="border-t border-[#f1f3f6] px-6 sm:px-7 py-3.5 flex items-center justify-between gap-4 text-[13.5px]">
                  <span className="text-[#525d6d]">Live exchange rate</span>
                  <span className="font-semibold text-[#0f172a] tabular-nums">
                    ₦{ngnPerUsd.toLocaleString()} / USD
                  </span>
                </div>

                <div className="border-t border-[#f1f3f6] px-6 sm:px-7 py-3.5 flex items-center justify-between gap-3 text-[13.5px]">
                  <span className="text-[#525d6d] truncate">AI agent daily cap</span>
                  <div className="flex items-center gap-2.5 shrink-0 whitespace-nowrap">
                    <span className="font-semibold text-[#0f172a] tabular-nums">
                      25 / 300 tUSDT
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab('ai')}
                      className="inline-flex items-center gap-0.5 text-[13px] font-medium text-[#0f172a] hover:text-[#0f4c81] cursor-pointer"
                    >
                      <span>Manage</span>
                      <ChevronRight className="h-3.5 w-3.5 text-[#7c8798]" />
                    </button>
                  </div>
                </div>

                {!address && (
                  <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-6 sm:px-7 py-3.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={connectWithPrivy}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Sign in with Email / Google</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void connectInjectedWallet()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e9f0] bg-white px-3.5 py-2 text-xs font-medium text-[#0f172a] hover:bg-[#f8f9fb] cursor-pointer"
                    >
                      <Wallet className="h-3.5 w-3.5 text-[#64748b]" />
                      <span>MetaMask</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void enterGuestDemo()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e9f0] bg-white px-3.5 py-2 text-xs font-medium text-[#525d6d] hover:text-[#0f172a] cursor-pointer"
                    >
                      <span>Sandbox Demo</span>
                    </button>
                  </div>
                )}
              </section>

              {/* Block 2: 4 Ultra-Clean Minimal Action Tiles (Zero Pill Clutter) */}
              <section className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                {[
                  {
                    title: 'Pay & Shop',
                    sub: 'Escrow, splits & promos',
                    icon: CreditCard,
                    onClick: () => setTab('pay'),
                  },
                  {
                    title: 'Bank Bridge',
                    sub: '300+ Nigerian banks',
                    icon: Building2,
                    onClick: () => setTab('bank'),
                  },
                  {
                    title: 'AI Agent',
                    sub: 'Spend caps & guard',
                    icon: Bot,
                    onClick: () => setTab('ai'),
                  },
                ].map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      type="button"
                      onClick={card.onClick}
                      className="rounded-2xl border border-[#e8ecf2] bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.02)] hover:border-[#cfd7e3] transition-colors cursor-pointer"
                    >
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#f3f5f8] text-[#0f172a]">
                        <Icon className="h-4 w-4" />
                      </span>
                      <p className="mt-4 text-[14px] font-semibold text-[#0f172a]">
                        {card.title}
                      </p>
                      <p className="mt-0.5 text-[12px] text-[#64748b]">
                        {card.sub}
                      </p>
                    </button>
                  );
                })}

                <Link
                  href="/demo-shop"
                  className="rounded-2xl border border-[#e8ecf2] bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.02)] hover:border-[#cfd7e3] transition-colors block"
                >
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#f3f5f8] text-[#0f172a]">
                    <Store className="h-4 w-4" />
                  </span>
                  <p className="mt-4 text-[14px] font-semibold text-[#0f172a]">
                    Demo Shop
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#64748b]">
                    2-line checkout SDK
                  </p>
                </Link>
              </section>

              {/* Block 3: Single Clean Full-Width Recent Activity Card */}
              <section className="rounded-2xl border border-[#e8ecf2] bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <h2 className="text-[15px] font-semibold text-[#0f172a]">
                    Recent activity
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('proof')}
                    className="inline-flex items-center gap-0.5 text-[13px] font-medium text-[#525d6d] hover:text-[#0f172a] cursor-pointer"
                  >
                    <span>On-chain proof</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {activities.length === 0 ? (
                  <p className="py-10 text-center text-[13.5px] text-[#64748b]">
                    No payments yet. Send your first ME ID payment or claim test tUSDT.
                  </p>
                ) : (
                  <div className="divide-y divide-[#f1f3f6]">
                    {activities.map((item) => (
                      <div
                        key={item.id}
                        className="py-3.5 first:pt-1 last:pb-0 flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <p className="text-[14px] font-medium text-[#0f172a] truncate">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[12.5px] text-[#64748b] truncate">
                            {item.subtitle}
                            {item.txHash && (
                              <>
                                {' · '}
                                <a
                                  href={`https://www.explorer-testnet.me/tx/${item.txHash}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[#0f4c81] hover:underline"
                                >
                                  View tx
                                </a>
                              </>
                            )}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className={`text-[13.5px] font-semibold font-mono tabular-nums ${
                              item.direction === 'in'
                                ? 'text-emerald-700'
                                : item.direction === 'guard'
                                  ? 'text-rose-700'
                                  : 'text-[#0f172a]'
                            }`}
                          >
                            {item.amountLabel}
                          </p>
                          <p className="mt-0.5 text-[11.5px] text-[#525d6d]">
                            {item.status}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'pay' && <PayTab />}
          {tab === 'bank' && <BankTab />}
          {tab === 'ai' && <AiAgentTab />}
          {tab === 'proof' && <ProofTab />}
        </div>
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile workspace navigation"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#eceef2] bg-white/95 backdrop-blur-md px-2 py-2"
      >
        <div className="grid grid-cols-5 gap-1">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium cursor-pointer ${
                  active ? 'text-[#0f172a] font-semibold' : 'text-[#64748b]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{t.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function AppWorkspacePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f8f9fb] flex items-center justify-center text-sm text-[#64748b]">
          Loading TekPay workspace…
        </div>
      }
    >
      <WorkspaceInner />
    </Suspense>
  );
}
