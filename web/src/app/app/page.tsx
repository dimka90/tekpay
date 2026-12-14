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
    <div className="min-h-screen bg-[#f8fafc] flex flex-col">
      <SiteNav />

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 pt-5 pb-28 lg:pb-14 flex-1">
        {statusMessage && (
          <div className="mb-5 rounded-xl border border-[#dbeafe] bg-[#f8fafc] px-4 py-3 text-xs text-[#0f4c81] flex items-center justify-between gap-2">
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
          {/* Desktop Clean Institutional Left Sidebar (Mercury / Stripe style) */}
          <aside className="hidden lg:flex lg:col-span-3 flex-col rounded-2xl border border-[#e2e8f0] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sticky top-24">
            <p className="px-3 pt-1.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#94a3b8]">
              Workspace
            </p>
            <div className="space-y-0.5">
              {TABS.map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`w-full flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#f1f5f9] text-[#0f172a] font-semibold'
                        : 'text-[#475569] font-medium hover:bg-[#f8fafc] hover:text-[#0f172a]'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-[#0f4c81]' : 'text-[#64748b]'
                      }`}
                    />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="my-3 border-t border-[#f1f5f9]" />
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#94a3b8]">
              Merchant Tools
            </p>
            <div className="space-y-0.5">
              <Link
                href="/demo-shop"
                className="w-full flex items-center justify-between rounded-xl px-3 py-2 text-[13px] font-medium text-[#475569] hover:bg-[#f8fafc] hover:text-[#0f172a] transition-colors"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Store className="h-4 w-4 text-[#64748b]" />
                  Demo Shop
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[#94a3b8]" />
              </Link>
              <Link
                href="/till"
                className="w-full flex items-center justify-between rounded-xl px-3 py-2 text-[13px] font-medium text-[#475569] hover:bg-[#f8fafc] hover:text-[#0f172a] transition-colors"
              >
                <span className="inline-flex items-center gap-2.5">
                  <QrCode className="h-4 w-4 text-[#64748b]" />
                  QR Till
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[#94a3b8]" />
              </Link>
            </div>

            <div className="mt-4 rounded-xl bg-[#f8fafc] border border-[#e2e8f0] p-3 text-[11px]">
              <div className="flex items-center gap-1.5 font-semibold text-[#0f172a]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#0f4c81]" />
                ME Network Testnet
              </div>
              <p className="mt-1 font-mono text-[10px] text-[#64748b]">
                chainId: 400 · ME ID #2612149475788
              </p>
            </div>
          </aside>

          {/* Main Workspace Canvas */}
          <main id="main-content" className="lg:col-span-9 space-y-5 min-w-0">
            {tab === 'home' && (
              <div className="space-y-5">
                {/* Clean Refined Slate Balance Card (Clear color, flat crisp edge, no heavy drop-shadow) */}
                <div className="rounded-2xl border border-[#1e293b] bg-gradient-to-br from-[#162136] to-[#111927] text-white shadow-[0_1px_3px_rgba(15,23,42,0.08)] relative overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full border border-white/[0.06]"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-6 -top-6 h-32 w-32 rounded-full border border-white/[0.08]"
                  />

                  <div className="relative z-10 p-6 sm:p-7">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.07] px-2.5 py-1 text-[11px] font-medium text-slate-200">
                          <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                          <span className="truncate font-mono">{meIdLabel}</span>
                        </div>
                        <p className="mt-4 text-xs font-medium text-slate-300/90">
                          Available Balance ({currency})
                        </p>
                        <p className="mt-1.5 text-4xl sm:text-[42px] font-bold tracking-tight text-white leading-none tabular-nums">
                          {hideBalances
                            ? '••••••'
                            : formatFiat(totalUsd, currency, fx.rates)}
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-mono text-slate-200">
                          <span className="inline-flex items-center rounded-md border border-white/10 bg-white/[0.06] px-2 py-0.5">
                            {hideBalances ? '•••• MEC' : `${mecBalance} MEC`}
                          </span>
                          <span className="inline-flex items-center rounded-md border border-white/10 bg-white/[0.06] px-2 py-0.5">
                            {hideBalances ? '•••• tUSDT' : `${tUsdtBalance} tUSDT`}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {address && Number(tUsdtBalance || 0) === 0 && (
                          <button
                            type="button"
                            onClick={() => setTab('pay')}
                            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-white/14 bg-white/[0.08] px-3 py-2 text-xs font-medium text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
                          >
                            <span>Get Test tUSDT</span>
                            <ArrowUpRight className="h-3.5 w-3.5 text-slate-300" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={toggleHideBalances}
                          aria-label="Toggle balance visibility"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/14 bg-white/[0.08] text-slate-200 hover:bg-white/[0.15] hover:text-white cursor-pointer shrink-0 transition-colors"
                        >
                          {hideBalances ? (
                            <Eye className="h-4 w-4" />
                          ) : (
                            <EyeOff className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {!address ? (
                    <div className="relative z-10 border-t border-white/10 bg-white/[0.03] px-6 sm:px-7 py-4 flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={connectWithPrivy}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Continue with Gmail / Email
                      </button>
                      <button
                        type="button"
                        onClick={() => void connectInjectedWallet()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/16 bg-white/[0.08] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
                      >
                        <Wallet className="h-3.5 w-3.5" />
                        MetaMask / ME Wallet
                      </button>
                      <button
                        type="button"
                        onClick={() => void enterGuestDemo()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/16 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
                      >
                        Sandbox Demo
                      </button>
                    </div>
                  ) : (
                    <div className="relative z-10 border-t border-white/10 bg-white/[0.03] px-6 sm:px-7 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                      <span className="font-mono truncate">
                        {email ? `${email} · ` : ''}
                        {address.slice(0, 8)}…{address.slice(-6)}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.07] px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        {authMode === 'guest'
                          ? 'Sandbox Demo Session'
                          : 'ME Network · chainId 400'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Clean Flat Institutional Action Cards */}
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
                        className="group rounded-2xl border border-[#e2e8f0] bg-white p-4 sm:p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#cbd5e1] hover:bg-[#fcfdff] transition-colors cursor-pointer flex flex-col justify-between min-h-[118px]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#e2e8f0] bg-[#f8fafc] text-[#0f4c81]">
                            <Icon className="h-4 w-4" />
                          </span>
                          <ArrowUpRight className="h-4 w-4 text-[#94a3b8] group-hover:text-[#0f172a] transition-colors" />
                        </div>
                        <div className="mt-4">
                          <p className="text-sm font-semibold text-[#0f172a]">
                            {card.title}
                          </p>
                          <p className="text-[11px] text-[#64748b] mt-0.5">
                            {card.sub}
                          </p>
                        </div>
                      </button>
                    );
                  })}

                  <Link
                    href="/demo-shop"
                    className="group rounded-2xl border border-[#e2e8f0] bg-white p-4 sm:p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#cbd5e1] hover:bg-[#fcfdff] transition-colors flex flex-col justify-between min-h-[118px]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#e2e8f0] bg-[#f8fafc] text-[#0f4c81]">
                        <Store className="h-4 w-4" />
                      </span>
                      <ArrowUpRight className="h-4 w-4 text-[#94a3b8] group-hover:text-[#0f172a] transition-colors" />
                    </div>
                    <div className="mt-4">
                      <p className="text-sm font-semibold text-[#0f172a]">
                        Demo Shop
                      </p>
                      <p className="text-[11px] text-[#64748b] mt-0.5">
                        Live checkout.js SDK
                      </p>
                    </div>
                  </Link>
                </div>

                {/* Activity Feed */}
                <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h2 className="text-sm font-semibold text-[#0f172a]">
                      Recent Activity
                    </h2>
                    <Link
                      href="/till"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0f4c81] hover:underline whitespace-nowrap shrink-0"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      QR Till
                    </Link>
                  </div>

                  <div className="divide-y divide-[#f1f5f9]">
                    {activities.map((item) => (
                      <div
                        key={item.id}
                        className="py-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0f172a] truncate">
                            {item.title}
                          </p>
                          <p className="text-xs text-[#64748b] truncate mt-0.5">
                            {item.subtitle}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className={`text-xs font-semibold font-mono tabular-nums ${
                              item.direction === 'in'
                                ? 'text-[#0f4c81]'
                                : item.direction === 'guard'
                                  ? 'text-rose-700'
                                  : 'text-[#0f172a]'
                            }`}
                          >
                            {item.amountLabel}
                          </p>
                          <span className="inline-block mt-1 rounded-full bg-[#f8fafc] border border-[#e2e8f0] px-2.5 py-0.5 text-[10px] font-medium text-[#475569]">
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
