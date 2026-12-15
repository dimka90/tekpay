'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bot,
  Building2,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  Home,
  LogOut,
  QrCode,
  Send,
  ShieldAlert,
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
import { TEKPAY_ESCROW_ADDRESS } from '@/lib/me-network';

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
    meIdLabel,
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
  const activeTabMeta = TABS.find((t) => t.id === tab) || TABS[0];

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
    <div className="min-h-screen bg-[#f8fafc] flex flex-col lg:flex-row">
      {/* Desktop Full-Height Docked Left Sidebar (Zero Double Navbar) */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-[238px] lg:shrink-0 lg:sticky lg:top-0 lg:h-screen border-r border-[#e5e9f0] bg-white">
        {/* Top Brand Header */}
        <div className="h-16 px-5 flex items-center shrink-0">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[#0d1117] group"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0d1117] text-white font-bold text-xs tracking-tight transition-transform group-hover:scale-105">
              T
            </span>
            <span className="text-[19px] font-extrabold tracking-tight">
              TekPay<span className="text-[#0f4c81]">.</span>
            </span>
          </Link>
        </div>

        {/* Navigation Links */}
        <nav
          aria-label="Workspace navigation"
          className="flex-1 overflow-y-auto px-3 py-2 space-y-5"
        >
          <div className="space-y-0.5">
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

          <div className="pt-4 border-t border-[#f1f5f9] space-y-0.5">
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#94a3b8]">
              Merchant Tools
            </p>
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
        </nav>

        {/* Bottom Docked Wallet + Account + Sign Out Footer */}
        <div className="shrink-0 border-t border-[#eef2f6] p-3.5 bg-white">
          {address ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-1 text-[11.5px]">
                <span className="text-[#94a3b8] font-medium">Wallet</span>
                <button
                  type="button"
                  onClick={() => void copyAddress()}
                  title="Copy wallet address"
                  className="inline-flex items-center gap-1.5 font-mono text-[#475569] hover:text-[#0f172a] cursor-pointer transition-colors"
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

              <div className="flex items-center justify-between gap-2 rounded-xl px-1 py-0.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f1f5f9] border border-[#e2e8f0] text-[11px] font-bold text-[#0f172a]">
                    {accountInitial}
                  </span>
                  <span className="text-xs font-medium text-[#0f172a] truncate">
                    {accountLabel}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void disconnect()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer transition-colors"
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
              <Sparkles className="h-3.5 w-3.5 text-sky-300" />
              <span>Sign in / Get started</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Slim Top Header */}
      <header className="no-print lg:hidden sticky top-0 z-40 h-14 border-b border-[#e5e9f0] bg-white/95 backdrop-blur-md px-4 flex items-center justify-between gap-2">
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
            className="flex items-center rounded-full border border-[#e2e8f0] bg-[#f8fafc] p-0.5"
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
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#e2e8f0] bg-white text-[#475569] hover:text-[#0f172a] cursor-pointer"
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

      {/* Main Content Workspace Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Desktop Minimal Top Utility Strip */}
        <div className="no-print hidden lg:flex items-center justify-between h-16 px-8 border-b border-[#edf2f7] bg-[#f8fafc]/90 backdrop-blur-xs sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <h1 className="text-[15px] font-semibold text-[#0f172a] tracking-tight">
              {activeTabMeta.label}
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e2e8f0] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#475569]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              ME Testnet · Chain 400
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div
              className="flex items-center rounded-full border border-[#e2e8f0] bg-white p-0.5"
              role="group"
              aria-label="Display currency"
            >
              {CURRENCIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={currency === c}
                  onClick={() => setCurrency(c)}
                  className={`rounded-full px-3 py-1 text-[11px] font-bold tracking-wide transition-colors cursor-pointer ${
                    currency === c
                      ? 'bg-[#0d1117] text-white'
                      : 'text-[#64748b] hover:text-[#0f172a]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Centered Spacious Main Canvas */}
        <main
          id="main-content"
          className="mx-auto w-full max-w-[980px] px-4 sm:px-6 lg:px-8 py-6 pb-28 lg:pb-10 flex-1"
        >
          {statusMessage && (
            <div className="mb-4 rounded-xl border border-[#dbeafe] bg-white px-4 py-2.5 text-xs text-[#0f4c81] flex items-center justify-between gap-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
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

          {tab === 'home' && (
            <div className="space-y-4">
              {/* Row 1: Balance Hero (8 cols) + Live FX & AI Guardrails Panel (4 cols) */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
                {/* Refined Slate Balance & Built-In Quick Actions */}
                <div className="xl:col-span-8 rounded-2xl border border-[#243247] bg-gradient-to-br from-[#1e293b] via-[#172133] to-[#131c2e] text-white relative overflow-hidden flex flex-col justify-between">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_92%_8%,rgba(56,189,248,0.14),transparent_50%)]"
                  />

                  <div className="relative z-10 p-6">
                    <div className="flex items-center justify-between gap-3">
                      <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-slate-100">
                        <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                        <span className="truncate font-mono">{meIdLabel}</span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {address && (
                          <button
                            type="button"
                            onClick={() => void copyAddress()}
                            title="Copy wallet address"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-1.5 text-[11px] font-mono text-slate-200 hover:bg-white/[0.14] transition-colors cursor-pointer"
                          >
                            <span>
                              {address.slice(0, 6)}…{address.slice(-4)}
                            </span>
                            {copiedAddr ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3 text-slate-300" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={toggleHideBalances}
                          aria-label="Toggle balance visibility"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/[0.07] text-slate-200 hover:bg-white/[0.15] hover:text-white cursor-pointer transition-colors"
                        >
                          {hideBalances ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="mt-5">
                      <p className="text-xs font-medium text-slate-300">
                        Available Balance ({currency})
                      </p>
                      <p className="mt-1.5 text-4xl sm:text-[42px] font-bold tracking-tight text-white leading-none tabular-nums">
                        {hideBalances
                          ? '••••••'
                          : formatFiat(totalUsd, currency, fx.rates)}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px] font-mono text-slate-200">
                        <span className="inline-flex items-center rounded-md border border-white/12 bg-white/[0.07] px-2 py-0.5">
                          {hideBalances ? '•••• MEC' : `${mecBalance} MEC`}
                        </span>
                        <span className="inline-flex items-center rounded-md border border-white/12 bg-white/[0.07] px-2 py-0.5">
                          {hideBalances ? '•••• tUSDT' : `${tUsdtBalance} tUSDT`}
                        </span>
                      </div>
                    </div>

                    {/* Built-in Primary Actions */}
                    <div className="mt-5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTab('pay')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send &amp; Escrow</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('bank')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/16 bg-white/[0.08] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/[0.15] transition-colors cursor-pointer"
                      >
                        <Building2 className="h-3.5 w-3.5 text-sky-300" />
                        <span>Cash Out NGN</span>
                      </button>
                      {address && tUsdtNum === 0 ? (
                        <button
                          type="button"
                          onClick={() => setTab('pay')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-400/15 px-3.5 py-2 text-xs font-medium text-sky-100 hover:bg-sky-400/25 transition-colors cursor-pointer"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-sky-300" />
                          <span>Claim 1,000 tUSDT</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setTab('ai')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/16 bg-white/[0.08] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/[0.15] transition-colors cursor-pointer"
                        >
                          <Bot className="h-3.5 w-3.5 text-sky-300" />
                          <span>AI Agent</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {!address ? (
                    <div className="relative z-10 border-t border-white/10 bg-black/15 px-6 py-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={connectWithPrivy}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Sign in with Email / Google
                      </button>
                      <button
                        type="button"
                        onClick={() => void connectInjectedWallet()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/16 bg-white/[0.07] px-3 py-1.5 text-xs font-medium text-white hover:bg-white/[0.14] cursor-pointer"
                      >
                        <Wallet className="h-3.5 w-3.5" />
                        MetaMask
                      </button>
                      <button
                        type="button"
                        onClick={() => void enterGuestDemo()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/16 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08] cursor-pointer"
                      >
                        Sandbox Demo
                      </button>
                    </div>
                  ) : (
                    <div className="relative z-10 border-t border-white/10 bg-black/15 px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-slate-300">
                      <span className="truncate font-mono">
                        {email || `${address.slice(0, 10)}…${address.slice(-6)}`}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-200">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        {authMode === 'guest'
                          ? 'Sandbox Demo Session'
                          : 'ME Network · Chain 400'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Live FX + AI Spend Cap Companion Card */}
                <div className="xl:col-span-4 rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#64748b]">
                        Live FX Rate
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        Live
                      </span>
                    </div>
                    <p className="mt-2 text-2xl font-bold tracking-tight text-[#0f172a] tabular-nums">
                      ₦{ngnPerUsd.toLocaleString()}
                      <span className="text-xs font-medium text-[#64748b] ml-1">
                        / USD
                      </span>
                    </p>
                    <p className="mt-1 text-[11.5px] text-[#64748b] font-mono">
                      1 USD = €{(fx.rates.EUR || 0.93).toFixed(2)} · 1 MEC = $
                      {fx.mecUsdPrice.toFixed(2)}
                    </p>
                  </div>

                  <div className="pt-3.5 border-t border-[#f1f5f9]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#0f172a]">
                        AI Spend Cap
                      </span>
                      <span className="font-mono text-[11px] text-[#0f4c81] font-semibold">
                        25 / 300 tUSDT
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full rounded-full bg-[#f1f5f9] overflow-hidden">
                      <div className="h-full w-[12%] rounded-full bg-[#0f4c81]" />
                    </div>
                    <p className="mt-1.5 text-[11px] text-[#64748b]">
                      100 tUSDT/tx max · Verified ME ID only
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setTab('proof')}
                    className="w-full inline-flex items-center justify-between rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f1f5f9] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#0f4c81]" />
                      Verify ME ID &amp; Proof
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[#64748b]" />
                  </button>
                </div>
              </div>

              {/* Row 2: 4 Payment Rail Quick Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                {[
                  {
                    title: 'ME ID Pay',
                    sub: 'Escrow, splits & promos',
                    tag: 'Chain 400',
                    icon: CreditCard,
                    onClick: () => setTab('pay'),
                  },
                  {
                    title: 'Naira Bank',
                    sub: '299 banks · Live NUBAN',
                    tag: `₦${ngnPerUsd.toLocaleString()}/$`,
                    icon: Building2,
                    onClick: () => setTab('bank'),
                  },
                  {
                    title: 'AI Guard',
                    sub: 'Propose & red-team lab',
                    tag: '5-Layer Shield',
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
                      className="group rounded-2xl border border-[#e2e8f0] bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#cbd5e1] hover:bg-[#fcfdff] transition-colors cursor-pointer flex flex-col justify-between min-h-[114px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8f0] bg-[#f8fafc] text-[#0f4c81]">
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="text-[10px] font-medium text-[#64748b] rounded-full bg-[#f8fafc] border border-[#edf2f7] px-2 py-0.5">
                          {card.tag}
                        </span>
                      </div>
                      <div className="mt-3 flex items-end justify-between gap-1">
                        <div>
                          <p className="text-[13.5px] font-semibold text-[#0f172a]">
                            {card.title}
                          </p>
                          <p className="text-[11px] text-[#64748b] mt-0.5">
                            {card.sub}
                          </p>
                        </div>
                        <ArrowUpRight className="h-3.5 w-3.5 text-[#94a3b8] group-hover:text-[#0f172a] shrink-0 transition-colors" />
                      </div>
                    </button>
                  );
                })}

                <Link
                  href="/demo-shop"
                  className="group rounded-2xl border border-[#e2e8f0] bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#cbd5e1] hover:bg-[#fcfdff] transition-colors flex flex-col justify-between min-h-[114px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2e8f0] bg-[#f8fafc] text-[#0f4c81]">
                      <Store className="h-4 w-4" />
                    </span>
                    <span className="text-[10px] font-medium text-[#64748b] rounded-full bg-[#f8fafc] border border-[#edf2f7] px-2 py-0.5">
                      2-Line SDK
                    </span>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-1">
                    <div>
                      <p className="text-[13.5px] font-semibold text-[#0f172a]">
                        Demo Shop
                      </p>
                      <p className="text-[11px] text-[#64748b] mt-0.5">
                        Live checkout.js flow
                      </p>
                    </div>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[#94a3b8] group-hover:text-[#0f172a] shrink-0 transition-colors" />
                  </div>
                </Link>
              </div>

              {/* Row 3: Recent Activity (7 cols) + Assets & Settlement Rails (5 cols) */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
                <div className="xl:col-span-7 rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-[#0f172a]">
                        Recent Activity
                      </h2>
                      <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[10.5px] font-semibold text-[#475569]">
                        {activities.length}
                      </span>
                    </div>
                    <Link
                      href="/till"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0f4c81] hover:underline whitespace-nowrap shrink-0"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Open QR Till
                    </Link>
                  </div>

                  <div className="divide-y divide-[#f1f5f9] flex-1">
                    {activities.map((item) => (
                      <div
                        key={item.id}
                        className="py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                              item.direction === 'in'
                                ? 'bg-emerald-50 border-emerald-200/70 text-emerald-700'
                                : item.direction === 'guard'
                                  ? 'bg-rose-50 border-rose-200/70 text-rose-700'
                                  : 'bg-[#f8fafc] border-[#e2e8f0] text-[#334155]'
                            }`}
                          >
                            {item.direction === 'in' ? (
                              <ArrowDownLeft className="h-4 w-4" />
                            ) : item.direction === 'guard' ? (
                              <ShieldAlert className="h-4 w-4" />
                            ) : (
                              <ArrowUpRight className="h-4 w-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-semibold text-[#0f172a] truncate">
                              {item.title}
                            </p>
                            <div className="flex items-center gap-2 mt-0.5">
                              <p className="text-[11.5px] text-[#64748b] truncate">
                                {item.subtitle}
                              </p>
                              {item.txHash && (
                                <a
                                  href={`https://www.explorer-testnet.me/tx/${item.txHash}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-[#0f4c81] hover:underline shrink-0"
                                >
                                  <span>Explorer</span>
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className={`text-xs font-semibold font-mono tabular-nums ${
                              item.direction === 'in'
                                ? 'text-emerald-700'
                                : item.direction === 'guard'
                                  ? 'text-rose-700'
                                  : 'text-[#0f172a]'
                            }`}
                          >
                            {item.amountLabel}
                          </p>
                          <span
                            className={`inline-block mt-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                              item.status === 'Blocked'
                                ? 'bg-rose-50 border-rose-200/70 text-rose-700'
                                : item.status === 'Settled'
                                  ? 'bg-emerald-50 border-emerald-200/70 text-emerald-700'
                                  : 'bg-[#f8fafc] border-[#e2e8f0] text-[#475569]'
                            }`}
                          >
                            {item.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Wallet Assets & Live Settlement Rails */}
                <div className="xl:col-span-5 rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <h2 className="text-sm font-semibold text-[#0f172a]">
                        Assets
                      </h2>
                      <button
                        type="button"
                        onClick={() => setTab('pay')}
                        className="text-xs font-medium text-[#0f4c81] hover:underline cursor-pointer"
                      >
                        Faucet &amp; Pay →
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between rounded-xl border border-[#edf2f7] bg-[#f8fafc]/70 px-3.5 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0f172a] text-[11px] font-bold text-white">
                            ME
                          </span>
                          <div>
                            <p className="text-xs font-semibold text-[#0f172a]">
                              MEC
                            </p>
                            <p className="text-[10.5px] text-[#64748b]">
                              Meta Earth Native
                            </p>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <p className="text-xs font-semibold text-[#0f172a]">
                            {hideBalances ? '••••' : mecBalance}
                          </p>
                          <p className="text-[10.5px] text-[#64748b]">
                            {hideBalances
                              ? '••••'
                              : formatFiat(mecNum * fx.mecUsdPrice, currency, fx.rates)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between rounded-xl border border-[#edf2f7] bg-[#f8fafc]/70 px-3.5 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0f4c81] text-[11px] font-bold text-white">
                            $
                          </span>
                          <div>
                            <p className="text-xs font-semibold text-[#0f172a]">
                              tUSDT
                            </p>
                            <p className="text-[10.5px] text-[#64748b]">
                              TekPay Settlement USD
                            </p>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <p className="text-xs font-semibold text-[#0f172a]">
                            {hideBalances ? '••••' : tUsdtBalance}
                          </p>
                          <p className="text-[10.5px] text-[#64748b]">
                            {hideBalances
                              ? '••••'
                              : formatFiat(tUsdtNum, currency, fx.rates)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#f1f5f9] space-y-1.5 text-[11.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#64748b]">Escrow Contract</span>
                      <a
                        href={`https://www.explorer-testnet.me/address/${TEKPAY_ESCROW_ADDRESS}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[#0f4c81] hover:underline"
                      >
                        <span>
                          {TEKPAY_ESCROW_ADDRESS.slice(0, 6)}…
                          {TEKPAY_ESCROW_ADDRESS.slice(-4)}
                        </span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#64748b]">Nigerian NUBAN Rail</span>
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        Paystack Live
                      </span>
                    </div>
                  </div>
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

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile workspace navigation"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#e5e9f0] bg-white/95 backdrop-blur-md px-2 py-2"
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
        <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center text-sm text-[#59636e]">
          Loading TekPay workspace…
        </div>
      }
    >
      <WorkspaceInner />
    </Suspense>
  );
}
