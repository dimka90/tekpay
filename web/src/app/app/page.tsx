'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowUpRight,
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
    <div className="min-h-screen bg-[#f7f9fc] flex flex-col">
      <SiteNav />

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 pt-4 pb-28 lg:pb-14 flex-1">
        {statusMessage && (
          <div className="mb-5 rounded-2xl border border-[#d5dee9] bg-[#f1f5f9] px-4 py-3 text-xs text-[#0f4c81] flex items-center justify-between gap-2">
            <span className="font-medium">{statusMessage}</span>
            <button
              type="button"
              onClick={clearStatus}
              className="text-[#0f4c81]/70 hover:text-[#0f4c81] cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Desktop Sleek Left Sidebar (Cryptty / Mercury inspired) */}
          <aside className="hidden lg:flex lg:col-span-3 flex-col rounded-[24px] border border-[#e4e9f2] bg-white p-3 shadow-[0_6px_24px_rgba(13,17,23,0.03)] sticky top-24">
            <p className="px-3 pt-2 pb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#8f98a3]">
              Workspace
            </p>
            <div className="space-y-1">
              {TABS.map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0d1117] text-white shadow-[0_6px_16px_rgba(13,17,23,0.22)]'
                        : 'text-[#4b5563] hover:bg-[#f7f9fc] hover:text-[#0d1117]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="my-3 border-t border-[#f0f1ed]" />
            <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#8f98a3]">
              Merchant Tools
            </p>
            <div className="space-y-1">
              <Link
                href="/demo-shop"
                className="w-full flex items-center justify-between rounded-xl px-3.5 py-2 text-[13px] font-medium text-[#4b5563] hover:bg-[#f7f9fc] hover:text-[#0d1117]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Store className="h-4 w-4 text-[#0f4c81]" />
                  Demo Shop
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[#9aa3ad]" />
              </Link>
              <Link
                href="/till"
                className="w-full flex items-center justify-between rounded-xl px-3.5 py-2 text-[13px] font-medium text-[#4b5563] hover:bg-[#f7f9fc] hover:text-[#0d1117]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <QrCode className="h-4 w-4 text-[#0f4c81]" />
                  QR Till
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[#9aa3ad]" />
              </Link>
            </div>

            <div className="mt-4 rounded-xl bg-[#f7f9fc] border border-[#eceee9] p-3 text-[11px]">
              <div className="flex items-center gap-1.5 font-semibold text-[#0f4c81]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#0d1117]" />
                ME Network Testnet
              </div>
              <p className="mt-1 font-mono text-[10px] text-[#59636e]">
                chainId: 400 · ME ID #2612149475788
              </p>
            </div>
          </aside>

          {/* Main Workspace Canvas */}
          <main id="main-content" className="lg:col-span-9 space-y-5 min-w-0">
            {/* Mintly-Style Large Editorial Mode Switcher on Home */}
            {tab === 'home' && (
              <div className="space-y-5">
                {/* Executive Forest-Teal Balance Hero */}
                <div className="rounded-[28px] bg-gradient-to-br from-[#0b101b] via-[#131c2e] to-[#090e18] p-6 sm:p-7 text-white shadow-[0_18px_40px_-16px_rgba(13,17,23,0.45)] relative overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-14 -top-14 h-56 w-56 rounded-full border border-white/12"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-4 -top-4 h-36 w-36 rounded-full border border-white/15"
                  />

                  <div className="relative z-10 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-white/14 px-3 py-1 text-[11px] font-semibold text-white">
                        <span className="h-1.5 w-1.5 rounded-full bg-sky-300" />
                        <span className="truncate">{meIdLabel}</span>
                      </div>
                      <p className="mt-4 text-xs font-medium text-sky-100/80">
                        Available Balance ({currency})
                      </p>
                      <p className="mt-1 text-4xl sm:text-[44px] font-extrabold tracking-tight text-white leading-none">
                        {hideBalances
                          ? '••••••'
                          : formatFiat(totalUsd, currency, fx.rates)}
                      </p>
                      <p className="mt-2 text-xs text-sky-100/85 font-mono">
                        {hideBalances
                          ? '•••• MEC · •••• tUSDT'
                          : `${mecBalance} MEC  ·  ${tUsdtBalance} tUSDT`}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={toggleHideBalances}
                      aria-label="Toggle balance visibility"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/14 text-white hover:bg-white/24 cursor-pointer shrink-0 transition-colors"
                    >
                      {hideBalances ? (
                        <Eye className="h-4 w-4" />
                      ) : (
                        <EyeOff className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  {!address ? (
                    <div className="relative z-10 mt-6 pt-5 border-t border-white/15 flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={connectWithPrivy}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#0d1117] hover:bg-sky-50 cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Continue with Gmail / Email
                      </button>
                      <button
                        type="button"
                        onClick={() => void connectInjectedWallet()}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/25 cursor-pointer"
                      >
                        <Wallet className="h-3.5 w-3.5" />
                        MetaMask / ME Wallet
                      </button>
                      <button
                        type="button"
                        onClick={() => void enterGuestDemo()}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
                      >
                        Sandbox Demo
                      </button>
                    </div>
                  ) : (
                    <div className="relative z-10 mt-6 pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-100/90">
                      <span className="font-mono truncate">
                        {email ? `${email} · ` : ''}
                        {address.slice(0, 8)}…{address.slice(-6)}
                      </span>
                      <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold">
                        {authMode === 'guest'
                          ? 'Sandbox Demo Session'
                          : 'ME Network · chainId 400'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Mintly-Inspired Clean Action Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                  {[
                    {
                      title: 'ME ID Pay',
                      sub: 'Escrow, splits & promos',
                      icon: CreditCard,
                      onClick: () => setTab('pay'),
                    },
                    {
                      title: 'Naira Bank',
                      sub: '299 banks · NUBAN',
                      icon: Building2,
                      onClick: () => setTab('bank'),
                    },
                    {
                      title: 'AI Guard',
                      sub: 'Propose & red-team lab',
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
                        className="group rounded-[22px] border border-[#e4e9f2] bg-white p-4 sm:p-5 text-left hover:border-[#0d1117] hover:shadow-[0_10px_28px_rgba(13,17,23,0.06)] transition-all cursor-pointer flex flex-col justify-between min-h-[120px]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f1f5f9] text-[#0f4c81]">
                            <Icon className="h-4 w-4" />
                          </span>
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0d1117] text-white opacity-80 group-hover:opacity-100 transition-opacity">
                            <ArrowUpRight className="h-3 w-3" />
                          </span>
                        </div>
                        <div className="mt-4">
                          <p className="text-sm font-bold text-[#0d1117]">
                            {card.title}
                          </p>
                          <p className="text-[11px] text-[#59636e] mt-0.5">
                            {card.sub}
                          </p>
                        </div>
                      </button>
                    );
                  })}

                  <Link
                    href="/demo-shop"
                    className="group rounded-[22px] border border-[#e4e9f2] bg-white p-4 sm:p-5 text-left hover:border-[#0d1117] hover:shadow-[0_10px_28px_rgba(13,17,23,0.06)] transition-all flex flex-col justify-between min-h-[120px]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f1f5f9] text-[#0f4c81]">
                        <Store className="h-4 w-4" />
                      </span>
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0d1117] text-white opacity-80 group-hover:opacity-100 transition-opacity">
                        <ArrowUpRight className="h-3 w-3" />
                      </span>
                    </div>
                    <div className="mt-4">
                      <p className="text-sm font-bold text-[#0d1117]">
                        Demo Shop
                      </p>
                      <p className="text-[11px] text-[#59636e] mt-0.5">
                        Live checkout.js SDK
                      </p>
                    </div>
                  </Link>
                </div>

                {/* Activity Feed */}
                <div className="rounded-[24px] border border-[#e4e9f2] bg-white p-5 sm:p-6">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h2 className="text-sm font-bold text-[#0d1117]">
                      Recent Activity
                    </h2>
                    <Link
                      href="/till"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0f4c81] hover:underline whitespace-nowrap shrink-0"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      QR Till
                    </Link>
                  </div>

                  <div className="divide-y divide-[#f1f3f0]">
                    {activities.map((item) => (
                      <div
                        key={item.id}
                        className="py-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0d1117] truncate">
                            {item.title}
                          </p>
                          <p className="text-xs text-[#59636e] truncate mt-0.5">
                            {item.subtitle}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className={`text-xs font-bold font-mono ${
                              item.direction === 'in'
                                ? 'text-[#0f4c81]'
                                : item.direction === 'guard'
                                  ? 'text-rose-700'
                                  : 'text-[#0d1117]'
                            }`}
                          >
                            {item.amountLabel}
                          </p>
                          <span className="inline-block mt-1 rounded-full bg-[#f7f9fc] border border-[#e4e9f2] px-2.5 py-0.5 text-[10px] font-semibold text-[#59636e]">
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
        </div>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Workspace navigation"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#e4e9f2] bg-white/95 backdrop-blur-md px-2 py-2"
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
                  active ? 'text-[#0f4c81] font-bold' : 'text-[#59636e]'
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
        <div className="min-h-screen bg-[#f7f9fc] flex items-center justify-center text-sm text-[#59636e]">
          Loading TekPay workspace…
        </div>
      }
    >
      <WorkspaceInner />
    </Suspense>
  );
}
