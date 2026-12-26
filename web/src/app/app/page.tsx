'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ChevronRight,
  CreditCard,
  Eye,
  EyeOff,
  MessageCircle,
  PlusCircle,
  Store,
  X,
} from 'lucide-react';
import { TekPayLoadingScreen, TekPayLogo } from '@/components/tekpay-logo';
import {
  useTekPayWallet,
  type ActivityEntry,
} from '@/components/wallet-provider';
import {
  WorkspaceShell,
  type WorkspaceTabId,
} from '@/components/workspace-shell';
import { PayTab } from '@/components/workspace/pay-tab';
import { BankTab, type BankTabPrefill } from '@/components/workspace/bank-tab';
import { AiAgentTab } from '@/components/workspace/ai-agent-tab';
import { ActivityReceiptModal } from '@/components/workspace/activity-receipt-modal';
import { formatFiat, formatNgnRate, type DisplayCurrency } from '@/lib/fx';
import { explorerTxUrl } from '@/lib/me-network';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];
const BALANCE_NETWORKS: Array<{ id: 'live' | 'testnet'; label: string }> = [
  { id: 'live', label: 'Live' },
  { id: 'testnet', label: 'Testnet' },
];
const VALID_TABS: WorkspaceTabId[] = ['home', 'ai', 'deposit', 'pay', 'bank'];

function resolveInitialTab(search: URLSearchParams): WorkspaceTabId {
  const raw = search.get('tab');
  const wantsDeposit =
    raw === 'deposit' ||
    search.get('rail') === 'bridge' ||
    search.get('rail') === 'crypto' ||
    search.get('direction') === 'deposit' ||
    Boolean(search.get('reference') || search.get('trxref'));
  if (wantsDeposit) return 'deposit';
  if (raw === 'withdraw') return 'bank';
  if (raw && VALID_TABS.includes(raw as WorkspaceTabId)) {
    return raw as WorkspaceTabId;
  }
  return 'home';
}

function WorkspaceInner() {
  const router = useRouter();
  const search = useSearchParams();
  const rawTabParam = search.get('tab');
  const [tab, setTab] = useState<WorkspaceTabId>(() => resolveInitialTab(search));

  useEffect(() => {
    if (rawTabParam === 'proof') {
      router.replace('/proof');
      return;
    }
    const next = resolveInitialTab(search);
    if (rawTabParam || next === 'deposit') {
      setTab(next);
    }
  }, [rawTabParam, search, router]);

  const {
    address,
    sessionLoading,
    privyConfigured,
    mecBalance,
    tUsdtBalance,
    mainnetUsdtBalance,
    mainnetUsdcBalance,
    mainnetMecBalance,
    legacyMainnetUsdtBalance,
    currency,
    setCurrency,
    fx,
    hideBalances,
    toggleHideBalances,
    activities,
    connectWithPrivy,
    connectInjectedWallet,
    refreshBalances,
    statusMessage,
    clearStatus,
  } = useTekPayWallet();

  const [balanceNetwork, setBalanceNetwork] = useState<'live' | 'testnet'>('live');
  const [selectedActivity, setSelectedActivity] = useState<ActivityEntry | null>(null);
  const [activityPage, setActivityPage] = useState(1);
  const [bankPrefill, setBankPrefill] = useState<BankTabPrefill | null>(null);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);

  const ACTIVITY_PAGE_SIZE = 4;
  const totalActivityPages = Math.max(1, Math.ceil(activities.length / ACTIVITY_PAGE_SIZE));
  const safeActivityPage = Math.min(activityPage, totalActivityPages);
  const pagedActivities = activities.slice(
    (safeActivityPage - 1) * ACTIVITY_PAGE_SIZE,
    safeActivityPage * ACTIVITY_PAGE_SIZE
  );

  useEffect(() => {
    if (tab === 'home') {
      void refreshBalances();
    }
  }, [tab, refreshBalances]);

  const mecNum = Number(mecBalance || 0);
  const tUsdtNum = Number(tUsdtBalance || 0);
  const mainnetUsdtNum = Number(mainnetUsdtBalance || 0);
  const mainnetUsdcNum = Number(mainnetUsdcBalance || 0);
  const mainnetMecNum = Number(mainnetMecBalance || 0);
  const mainnetTotalUsd =
    mainnetUsdtNum + mainnetUsdcNum + mainnetMecNum * fx.mecUsdPrice;
  const testnetTotalUsd = tUsdtNum + mecNum * fx.mecUsdPrice;
  const activeTotalUsd =
    balanceNetwork === 'live' ? mainnetTotalUsd : testnetTotalUsd;
  const ngnPerUsd = Number((fx.rates.NGN || 1380).toFixed(2));

  function openBankWith(prefill: BankTabPrefill) {
    setBankPrefill(prefill);
    setTab(prefill.direction === 'deposit' ? 'deposit' : 'bank');
  }

  if (sessionLoading) {
    return <TekPayLoadingScreen />;
  }

  if (!address) {
    return (
      <main className="grid min-h-dvh place-items-center bg-[#f8f9fb] px-4 py-10">
        <div className="w-full max-w-sm rounded-2xl border border-[#e8ecf2] bg-white p-7 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <TekPayLogo size="md" />

          <h1 className="mt-6 text-xl font-bold tracking-[-0.02em] text-[#0f172a]">
            Sign in to TekPay
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[#525d6d]">
            Continue with Email, Google, or your wallet to manage your balance, deposit across 10 African markets, or run your shop.
          </p>

          <button
            type="button"
            onClick={() => {
              if (privyConfigured) {
                connectWithPrivy();
              } else {
                void connectInjectedWallet();
              }
            }}
            className="mt-6 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
          >
            <span>
              {privyConfigured
                ? 'Continue with Email, Google, or Wallet'
                : 'Connect Wallet'}
            </span>
          </button>

          {statusMessage && (
            <p className="mt-3 rounded-xl border border-[#e5e9f0] bg-[#f8f9fb] px-3 py-2 text-xs text-[#334155]">
              {statusMessage}
            </p>
          )}

          <div className="mt-6 pt-4 border-t border-[#f1f3f6] flex items-center justify-between text-xs text-[#64748b]">
            <Link
              href="/"
              className="inline-flex items-center gap-1 font-medium text-[#525d6d] hover:text-[#0f172a] transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to home</span>
            </Link>
            <span className="font-mono text-[11px] text-[#94a3b8]">
              ME Network
            </span>
          </div>
        </div>
      </main>
    );
  }

  return (
    <>
      <div className={selectedActivity ? 'print:hidden' : undefined}>
        <WorkspaceShell
          activeNav={tab}
          onSelectTab={setTab}
          fullHeightCanvas={tab === 'ai'}
          maxWidthClass={
            tab === 'ai'
              ? 'max-w-none'
              : tab === 'home'
                ? 'max-w-[780px]'
                : 'max-w-[920px]'
          }
        >
          {statusMessage && (
            <div
              className={`mb-5 rounded-xl border border-[#e5e9f0] bg-white px-4 py-2.5 text-xs text-[#334155] flex items-center justify-between gap-2 ${
                tab === 'ai' ? 'max-w-[680px] mx-auto w-full' : ''
              }`}
            >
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
              {/* Block 1: Single Calm Pure-White Balance Card */}
              <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
                <div className="px-6 sm:px-7 pt-6 pb-6">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <p className="text-[13px] font-medium text-[#64748b]">
                      Available balance
                    </p>

                    <div className="flex items-center gap-2">
                      <div
                        className="flex items-center rounded-lg bg-[#f3f5f8] p-0.5"
                        role="group"
                        aria-label="Network balance view"
                      >
                        {BALANCE_NETWORKS.map((net) => {
                          const active = balanceNetwork === net.id;
                          return (
                            <button
                              key={net.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setBalanceNetwork(net.id)}
                              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                active
                                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                                  : 'text-[#64748b] hover:text-[#0f172a]'
                              }`}
                            >
                              {net.id === 'live' && active && (
                                <span
                                  className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{net.label}</span>
                            </button>
                          );
                        })}
                      </div>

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

                  <p className="mt-2.5 text-[42px] font-bold tracking-[-0.035em] text-[#0f172a] leading-none tabular-nums">
                    {hideBalances
                      ? '••••••'
                      : formatFiat(activeTotalUsd, currency, fx.rates)}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#64748b] tabular-nums">
                    {hideBalances ? (
                      <span className="font-sans font-medium">
                        {balanceNetwork === 'live'
                          ? 'ME Network Mainnet · •••• USDT'
                          : 'ME Network Testnet · •••• tUSDT · •••• MEC'}
                      </span>
                    ) : balanceNetwork === 'live' ? (
                      <span className="font-sans font-medium text-[#0f172a]">
                        <span className="text-[#64748b] font-normal">
                          ME Network Mainnet ·{' '}
                        </span>
                        {mainnetUsdtBalance} USDT
                        {mainnetUsdcNum > 0 ? ` · ${mainnetUsdcBalance} USDC` : ''}
                        {mainnetMecNum > 0 ? ` · ${mainnetMecBalance} MEC` : ''}
                      </span>
                    ) : (
                      <>
                        <span className="font-sans font-medium text-[#0f172a]">
                          <span className="text-[#64748b] font-normal">
                            ME Network Testnet ·{' '}
                          </span>
                          {tUsdtBalance} tUSDT · {mecBalance} MEC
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
                      </>
                    )}
                  </div>
                </div>

                <div className="border-t border-[#f1f3f6] px-6 sm:px-7 py-3.5 flex items-center justify-between gap-4 text-[13.5px]">
                  <span className="text-[#525d6d]">Live exchange rate</span>
                  <span
                    title={
                      fx.switchOfframpRate
                        ? `Live rate · Deposit ${formatNgnRate(ngnPerUsd)} · Withdraw ${formatNgnRate(fx.switchOfframpRate)}`
                        : 'Live exchange rate'
                    }
                    className="font-semibold text-[#0f172a] tabular-nums"
                  >
                    {formatNgnRate(ngnPerUsd)} / {fx.switchOnrampRate ? 'USDT' : 'USD'}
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
              </section>

              {/* Block 2: 4 Clean Action Tiles */}
              <section className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                {[
                  {
                    title: 'Ask TekPay',
                    sub: 'Pay in plain English',
                    icon: MessageCircle,
                    onClick: () => setTab('ai'),
                  },
                  {
                    title: 'Pay & Shop',
                    sub: 'Escrow, splits & promos',
                    icon: CreditCard,
                    onClick: () => setTab('pay'),
                  },
                  {
                    title: 'Deposit',
                    sub: 'Bank, MoMo, MEC & USDT',
                    icon: PlusCircle,
                    onClick: () => setTab('deposit'),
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
                  href="/shop"
                  className="rounded-2xl border border-[#e8ecf2] bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.02)] hover:border-[#cfd7e3] transition-colors block"
                >
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#f3f5f8] text-[#0f172a]">
                    <Store className="h-4 w-4" />
                  </span>
                  <p className="mt-4 text-[14px] font-semibold text-[#0f172a]">
                    My Shop
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#64748b]">
                    Create your storefront
                  </p>
                </Link>
              </section>

              {/* Block 3: Recent Activity Card */}
              <section className="rounded-2xl border border-[#e8ecf2] bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <h2 className="text-[15px] font-semibold text-[#0f172a]">
                    Recent activity
                  </h2>
                  <Link
                    href="/proof"
                    className="inline-flex items-center gap-0.5 text-[13px] font-medium text-[#525d6d] hover:text-[#0f172a]"
                  >
                    <span>Proof of payment</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {activities.length === 0 ? (
                  <p className="py-10 text-center text-[13.5px] text-[#64748b]">
                    No payments yet. Send your first ME ID payment or claim test tUSDT.
                  </p>
                ) : (
                  <>
                  <div className="divide-y divide-[#f1f3f6]">
                    {pagedActivities.map((item) => (
                      <div
                        key={item.id}
                        className="py-3.5 first:pt-1 last:pb-0 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                      >
                        <div className="min-w-0">
                          <p className="text-[14px] font-medium text-[#0f172a] truncate">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[12.5px] text-[#64748b] truncate">
                            {item.subtitle}
                            {(item.explorerUrl || item.txHash) && (
                              <>
                                {' · '}
                                <a
                                  href={
                                    item.explorerUrl ||
                                    (item.txHash
                                      ? explorerTxUrl(item.txHash, 'testnet')
                                      : undefined)
                                  }
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[#0f4c81] hover:underline"
                                >
                                  {item.explorerLabel || 'View tx'}
                                </a>
                              </>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <div className="text-left sm:text-right">
                            <p
                              className={`text-[13.5px] font-semibold font-sans tabular-nums ${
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

                          <button
                            type="button"
                            onClick={() => setSelectedActivity(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-[12px] font-semibold text-[#0f172a] hover:border-[#cbd5e1] hover:bg-[#f8fafc] transition-colors cursor-pointer shrink-0"
                          >
                            <span>View details</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  {totalActivityPages > 1 && (
                    <div className="mt-4 pt-3.5 border-t border-[#f1f3f6] flex items-center justify-between gap-3 text-xs">
                      <span className="text-[#64748b] tabular-nums">
                        Showing {(safeActivityPage - 1) * ACTIVITY_PAGE_SIZE + 1}–
                        {Math.min(safeActivityPage * ACTIVITY_PAGE_SIZE, activities.length)} of{' '}
                        {activities.length}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safeActivityPage <= 1}
                          onClick={() => setActivityPage((p) => Math.max(1, p - 1))}
                          className="rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1 font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          Previous
                        </button>
                        <span className="px-2 font-medium text-[#525d6d] tabular-nums">
                          {safeActivityPage} / {totalActivityPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeActivityPage >= totalActivityPages}
                          onClick={() =>
                            setActivityPage((p) => Math.min(totalActivityPages, p + 1))
                          }
                          className="rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1 font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                  </>
                )}
              </section>
            </div>
          )}

          {tab === 'pay' && <PayTab />}
          {tab === 'deposit' && <BankTab key="deposit" mode="deposit" prefill={bankPrefill} />}
          {tab === 'bank' && <BankTab key="withdraw" mode="withdraw" prefill={bankPrefill} />}
          {tab === 'ai' && (
            <AiAgentTab
              activeThreadId={activeChatId}
              onSelectThread={setActiveChatId}
              onOpenBank={openBankWith}
              onOpenPay={() => setTab('pay')}
            />
          )}
        </WorkspaceShell>
      </div>

      {selectedActivity && (
        <ActivityReceiptModal
          activity={selectedActivity}
          walletAddress={address}
          currency={currency}
          fx={fx}
          onClose={() => setSelectedActivity(null)}
        />
      )}
    </>
  );
}

export default function AppWorkspacePage() {
  return (
    <Suspense fallback={<TekPayLoadingScreen />}>
      <WorkspaceInner />
    </Suspense>
  );
}
