'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Bot,
  Building2,
  CreditCard,
  Eye,
  EyeOff,
  Home,
  QrCode,
  ShieldCheck,
  Sparkles,
  Store,
  Wallet,
  X,
} from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { useTekPayWallet } from '@/components/wallet-provider';
import { PayTab } from '@/components/workspace/pay-tab';
import { BankTab } from '@/components/workspace/bank-tab';
import { AiAgentTab } from '@/components/workspace/ai-agent-tab';
import { ProofTab } from '@/components/workspace/proof-tab';
import { formatFiat } from '@/lib/fx';

type TabId = 'home' | 'pay' | 'bank' | 'ai' | 'proof';

const TABS: Array<{ id: TabId; label: string; shortLabel: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', shortLabel: 'Home', icon: Home },
  { id: 'pay', label: 'Pay & Shop', shortLabel: 'Pay', icon: CreditCard },
  { id: 'bank', label: 'Bank Bridge', shortLabel: 'Bank', icon: Building2 },
  { id: 'ai', label: 'AI Agent', shortLabel: 'AI', icon: Bot },
  { id: 'proof', label: 'Proof', shortLabel: 'Proof', icon: ShieldCheck },
];

function WorkspaceInner() {
  const search = useSearchParams();
  const initialTabParam = search.get('tab') as TabId | null;
  const [tab, setTab] = useState<TabId>(
    initialTabParam && TABS.some((t) => t.id === initialTabParam)
      ? initialTabParam
      : 'home'
  );

  useEffect(() => {
    if (initialTabParam && TABS.some((t) => t.id === initialTabParam)) {
      setTab(initialTabParam);
    }
  }, [initialTabParam]);

  const {
    address,
    email,
    meIdLabel,
    authMode,
    mecBalance,
    tUsdtBalance,
    currency,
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

  const totalUsd =
    Number(tUsdtBalance || 0) + Number(mecBalance || 0) * fx.mecUsdPrice;

  return (
    <div className="min-h-screen bg-[#fafaf8] flex flex-col">
      <SiteNav />

      <main className="mx-auto w-full max-w-4xl px-4 sm:px-6 pt-5 pb-28 md:pb-12 flex-1 space-y-5">
        {statusMessage && (
          <div className="rounded-xl border border-[#c5e4d7] bg-[#edf7f3] px-4 py-2.5 text-xs text-[#0c4b37] flex items-center justify-between gap-2">
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={clearStatus}
              className="text-[#0c4b37]/70 hover:text-[#0c4b37] cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Desktop 5-Tab Bar */}
        <div className="hidden md:grid grid-cols-5 gap-1.5 rounded-2xl border border-[#e6e8ec] bg-white p-1.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0c4b37] text-white'
                    : 'text-[#526071] hover:bg-[#fafaf8] hover:text-[#0f172a]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: HOME */}
        {tab === 'home' && (
          <div className="space-y-4">
            {/* Executive Forest Emerald Balance Hero */}
            <div className="rounded-2xl bg-gradient-to-br from-[#0c4b37] to-[#146c50] p-5 sm:p-6 text-white shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-white">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                    <span className="truncate">{meIdLabel}</span>
                  </div>
                  <p className="mt-3 text-xs text-white/80">
                    Total Balance ({currency})
                  </p>
                  <p className="mt-1 text-3xl sm:text-4xl font-semibold tracking-tight text-white">
                    {hideBalances
                      ? '••••••'
                      : formatFiat(totalUsd, currency, fx.rates)}
                  </p>
                  <p className="mt-1.5 text-xs text-white/85 font-mono">
                    {hideBalances
                      ? '•••• MEC · •••• tUSDT'
                      : `${mecBalance} MEC · ${tUsdtBalance} tUSDT`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={toggleHideBalances}
                  aria-label="Toggle balance visibility"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25 cursor-pointer shrink-0"
                >
                  {hideBalances ? (
                    <Eye className="h-4 w-4" />
                  ) : (
                    <EyeOff className="h-4 w-4" />
                  )}
                </button>
              </div>

              {!address ? (
                <div className="mt-5 pt-4 border-t border-white/15 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={connectWithPrivy}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-[#0c4b37] hover:bg-emerald-50 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Continue with Gmail / Email
                  </button>
                  <button
                    type="button"
                    onClick={() => void connectInjectedWallet()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/25 cursor-pointer"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    MetaMask / ME Wallet
                  </button>
                  <button
                    type="button"
                    onClick={enterGuestDemo}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/10 cursor-pointer"
                  >
                    Try Sandbox Demo
                  </button>
                </div>
              ) : (
                <div className="mt-5 pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs text-white/85">
                  <span className="font-mono truncate">
                    {email ? `${email} · ` : ''}
                    {address.slice(0, 8)}…{address.slice(-6)}
                  </span>
                  <span className="rounded-md bg-white/15 px-2 py-0.5 text-[11px] font-medium">
                    {authMode === 'guest'
                      ? 'Sandbox Demo Session'
                      : 'ME Network Testnet · 400'}
                  </span>
                </div>
              )}
            </div>

            {/* Quick Actions */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => setTab('pay')}
                className="rounded-2xl border border-[#e6e8ec] bg-white p-4 text-left hover:border-[#0c4b37] transition-colors cursor-pointer"
              >
                <CreditCard className="h-5 w-5 text-[#0c4b37]" />
                <p className="mt-2.5 text-sm font-semibold text-[#0f172a]">
                  ME ID Pay
                </p>
                <p className="text-[11px] text-[#526071] mt-0.5">
                  Escrow, splits &amp; promos
                </p>
              </button>

              <button
                type="button"
                onClick={() => setTab('bank')}
                className="rounded-2xl border border-[#e6e8ec] bg-white p-4 text-left hover:border-[#0c4b37] transition-colors cursor-pointer"
              >
                <Building2 className="h-5 w-5 text-[#0c4b37]" />
                <p className="mt-2.5 text-sm font-semibold text-[#0f172a]">
                  Naira Bank
                </p>
                <p className="text-[11px] text-[#526071] mt-0.5">
                  300+ banks · NUBAN
                </p>
              </button>

              <button
                type="button"
                onClick={() => setTab('ai')}
                className="rounded-2xl border border-[#e6e8ec] bg-white p-4 text-left hover:border-[#0c4b37] transition-colors cursor-pointer"
              >
                <Bot className="h-5 w-5 text-[#0c4b37]" />
                <p className="mt-2.5 text-sm font-semibold text-[#0f172a]">
                  AI Guard
                </p>
                <p className="text-[11px] text-[#526071] mt-0.5">
                  Propose &amp; red-team lab
                </p>
              </button>

              <Link
                href="/demo-shop"
                className="rounded-2xl border border-[#e6e8ec] bg-white p-4 text-left hover:border-[#0c4b37] transition-colors"
              >
                <Store className="h-5 w-5 text-[#0c4b37]" />
                <p className="mt-2.5 text-sm font-semibold text-[#0f172a]">
                  Demo Shop
                </p>
                <p className="text-[11px] text-[#526071] mt-0.5">
                  Live checkout.js SDK
                </p>
              </Link>
            </div>

            {/* Activity Feed */}
            <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-semibold text-[#0f172a]">
                  Recent Activity
                </h2>
                <Link
                  href="/till"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0c4b37] hover:underline whitespace-nowrap shrink-0"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  QR Till
                </Link>
              </div>

              <div className="divide-y divide-[#f1f3f5]">
                {activities.map((item) => (
                  <div
                    key={item.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0f172a] truncate">
                        {item.title}
                      </p>
                      <p className="text-xs text-[#526071] truncate mt-0.5">
                        {item.subtitle}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`text-xs font-semibold font-mono ${
                          item.direction === 'in'
                            ? 'text-[#0c4b37]'
                            : item.direction === 'guard'
                              ? 'text-[#991b1b]'
                              : 'text-[#0f172a]'
                        }`}
                      >
                        {item.amountLabel}
                      </p>
                      <span className="inline-block mt-0.5 rounded-full bg-[#fafaf8] border border-[#e6e8ec] px-2 py-0.5 text-[10px] font-medium text-[#526071]">
                        {item.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'pay' && <PayTab />}
        {tab === 'bank' && <BankTab />}
        {tab === 'ai' && <AiAgentTab />}
        {tab === 'proof' && <ProofTab />}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (OPay / Abide Style) */}
      <nav
        aria-label="Workspace navigation"
        className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#e6e8ec] bg-white/95 backdrop-blur-md px-2 py-1.5"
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
                  active ? 'text-[#0c4b37] font-semibold' : 'text-[#526071]'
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
        <div className="min-h-screen bg-[#fafaf8] flex items-center justify-center text-sm text-[#526071]">
          Loading TekPay workspace…
        </div>
      }
    >
      <WorkspaceInner />
    </Suspense>
  );
}
