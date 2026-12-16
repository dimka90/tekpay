'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Building2,
  ChevronRight,
  CreditCard,
  Eye,
  EyeOff,
  MessageCircle,
  Sparkles,
  SquarePen,
  Store,
  Wallet,
  X,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import {
  WorkspaceShell,
  type WorkspaceTabId,
} from '@/components/workspace-shell';
import { PayTab } from '@/components/workspace/pay-tab';
import { BankTab, type BankTabPrefill } from '@/components/workspace/bank-tab';
import {
  AiAgentTab,
  type ChatThreadSummary,
} from '@/components/workspace/ai-agent-tab';
import { formatFiat, formatNgnRate, type DisplayCurrency } from '@/lib/fx';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];
const VALID_TABS: WorkspaceTabId[] = ['home', 'pay', 'bank', 'ai'];

function WorkspaceInner() {
  const router = useRouter();
  const search = useSearchParams();
  const rawTabParam = search.get('tab');
  const initialTabParam = rawTabParam as WorkspaceTabId | null;
  const [tab, setTab] = useState<WorkspaceTabId>(
    initialTabParam && VALID_TABS.includes(initialTabParam)
      ? initialTabParam
      : 'home'
  );

  useEffect(() => {
    if (rawTabParam === 'proof') {
      router.replace('/proof');
      return;
    }
    if (initialTabParam && VALID_TABS.includes(initialTabParam)) {
      setTab(initialTabParam);
    }
  }, [rawTabParam, initialTabParam, router]);

  const {
    address,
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
    statusMessage,
    clearStatus,
  } = useTekPayWallet();

  const mecNum = Number(mecBalance || 0);
  const tUsdtNum = Number(tUsdtBalance || 0);
  const totalUsd = tUsdtNum + mecNum * fx.mecUsdPrice;
  const ngnPerUsd = Number((fx.rates.NGN || 1380).toFixed(2));
  const ngnBalance = Math.round(totalUsd * ngnPerUsd);

  const [bankPrefill, setBankPrefill] = useState<BankTabPrefill | null>(null);
  const [chatThreads, setChatThreads] = useState<ChatThreadSummary[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);

  function openBankWith(prefill: BankTabPrefill) {
    setBankPrefill(prefill);
    setTab('bank');
  }

  const aiSidebarTop =
    tab === 'ai' ? (
      <div className="space-y-2.5">
        <div className="rounded-xl border border-[#eceef2] bg-white px-3.5 py-3">
          <p className="text-[11px] font-medium text-[#64748b]">Your balance</p>
          <p className="mt-0.5 text-[22px] font-bold tracking-[-0.03em] text-[#0f172a] leading-tight tabular-nums">
            {hideBalances
              ? '••••••'
              : formatFiat(totalUsd, currency, fx.rates)}
          </p>
          <p className="mt-0.5 text-[11.5px] text-[#64748b] tabular-nums">
            {hideBalances
              ? 'In naira: ••••••'
              : `In naira: ₦${ngnBalance.toLocaleString('en-US')}`}
          </p>
          <div className="mt-2.5 pt-2 border-t border-[#f1f3f6] flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#7c8798]">Today&apos;s rate</span>
            <span className="font-semibold text-[#0f172a] tabular-nums">
              {formatNgnRate(ngnPerUsd)} per $1
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => openBankWith({ direction: 'deposit' })}
            className="rounded-xl border border-[#e5e9f0] bg-white px-2.5 py-2 text-[12px] font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
          >
            Deposit
          </button>
          <button
            type="button"
            onClick={() => setTab('pay')}
            className="rounded-xl border border-[#e5e9f0] bg-white px-2.5 py-2 text-[12px] font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
          >
            Send
          </button>
        </div>
      </div>
    ) : undefined;

  const aiSidebarAfterNav =
    tab === 'ai' ? (
      <div className="space-y-1.5">
        <button
          type="button"
          onClick={() => setActiveChatId(null)}
          className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
        >
          <SquarePen className="h-3.5 w-3.5 text-[#525d6d]" />
          <span>New chat</span>
        </button>

        {chatThreads.length > 0 && (
          <div className="pt-1.5 space-y-0.5">
            <p className="px-3 pb-1 text-[11px] font-medium text-[#94a3b8]">
              Recent chats
            </p>
            {chatThreads.slice(0, 6).map((thread) => {
              const isSelected = activeChatId === thread.id;
              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => setActiveChatId(thread.id)}
                  className={`w-full text-left truncate rounded-xl px-3 py-1.5 text-[12.5px] transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#f3f5f8] font-semibold text-[#0f172a]'
                      : 'text-[#525d6d] hover:bg-[#f8f9fb] hover:text-[#0f172a]'
                  }`}
                >
                  {thread.title}
                </button>
              );
            })}
          </div>
        )}
      </div>
    ) : undefined;

  return (
    <WorkspaceShell
      activeNav={tab}
      onSelectTab={setTab}
      fullHeightCanvas={tab === 'ai'}
      sidebarTop={aiSidebarTop}
      sidebarAfterNav={aiSidebarAfterNav}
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

            <div className="border-t border-[#f1f3f6] px-6 sm:px-7 py-3.5 flex items-center justify-between gap-4 text-[13.5px]">
              <span className="text-[#525d6d]">Live exchange rate</span>
              <span className="font-semibold text-[#0f172a] tabular-nums">
                {formatNgnRate(ngnPerUsd)} / USD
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
                title: 'Bank Bridge',
                sub: '300+ Nigerian banks',
                icon: Building2,
                onClick: () => setTab('bank'),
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
      {tab === 'bank' && <BankTab prefill={bankPrefill} />}
      {tab === 'ai' && (
        <AiAgentTab
          activeThreadId={activeChatId}
          onSelectThread={setActiveChatId}
          onThreadsUpdated={setChatThreads}
          onOpenBank={openBankWith}
          onOpenPay={() => setTab('pay')}
        />
      )}
    </WorkspaceShell>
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
