'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  Building2,
  Check,
  Copy,
  CreditCard,
  Home,
  KeyRound,
  LogOut,
  MessageCircle,
  PlusCircle,
  QrCode,
  Settings,
  Store,
  X,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import { TekPayLogo } from '@/components/tekpay-logo';
import type { DisplayCurrency } from '@/lib/fx';

export type WorkspaceTabId = 'home' | 'ai' | 'deposit' | 'pay' | 'bank';
export type WorkspaceNavId = WorkspaceTabId | 'shop' | 'demo-shop' | 'till' | 'claim';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];

const PRIMARY_TABS: Array<{
  id: WorkspaceTabId;
  href: string;
  label: string;
  shortLabel: string;
  icon: typeof Home;
}> = [
  { id: 'home', href: '/app', label: 'Overview', shortLabel: 'Home', icon: Home },
  { id: 'ai', href: '/app?tab=ai', label: 'Ask TekPay', shortLabel: 'Ask', icon: MessageCircle },
  { id: 'deposit', href: '/app?tab=deposit', label: 'Deposit', shortLabel: 'Deposit', icon: PlusCircle },
  { id: 'pay', href: '/app?tab=pay', label: 'Pay & Shop', shortLabel: 'Pay', icon: CreditCard },
  { id: 'bank', href: '/app?tab=bank', label: 'Withdraw', shortLabel: 'Withdraw', icon: Building2 },
];

const MERCHANT_LINKS: Array<{
  id: 'shop' | 'till';
  href: string;
  label: string;
  icon: typeof Store;
}> = [
  { id: 'shop', href: '/shop', label: 'My Shop', icon: Store },
  { id: 'till', href: '/till', label: 'QR Till', icon: QrCode },
];

interface WorkspaceShellProps {
  activeNav: WorkspaceNavId;
  onSelectTab?: (tab: WorkspaceTabId) => void;
  maxWidthClass?: string;
  fullHeightCanvas?: boolean;
  sidebarTop?: ReactNode;
  sidebarAfterNav?: ReactNode;
  children: ReactNode;
}

export function WorkspaceShell({
  activeNav,
  onSelectTab,
  maxWidthClass = 'max-w-[920px]',
  fullHeightCanvas = false,
  sidebarTop,
  sidebarAfterNav,
  children,
}: WorkspaceShellProps) {
  const {
    address,
    managedMeAddress,
    managedMeUsdtBalance,
    managedMeMecBalance,
    exportBrowserMeKey,
    importBrowserMeKey,
    email,
    authMode,
    currency,
    setCurrency,
    connectWithPrivy,
    disconnect,
  } = useTekPayWallet();
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportKey, setExportKey] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [importInput, setImportInput] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  // Auto-hide revealed private key after 30s and clear on unmount
  useEffect(() => {
    if (!exportKey) return;
    const timer = window.setTimeout(() => {
      setExportKey(null);
      setCopiedKey(false);
    }, 30_000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [exportKey]);

  useEffect(() => {
    return () => {
      setExportKey(null);
    };
  }, []);

  const displayWalletAddr = managedMeAddress || address;

  async function copyAddress() {
    if (!displayWalletAddr) return;
    try {
      await navigator.clipboard.writeText(displayWalletAddr);
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  function handleRevealMeKey() {
    setExportError(null);
    const localKey = exportBrowserMeKey();
    if (!localKey) {
      setExportError('No local ME Network wallet key found in this browser.');
      return;
    }
    setExportKey(localKey);
  }

  async function handleImportMeKey() {
    setExportError(null);
    setImportSuccess(null);
    const hasFunds =
      (Number(managedMeUsdtBalance) || 0) > 0 || (Number(managedMeMecBalance) || 0) > 0;
    if (hasFunds && !confirmOverwrite) {
      setConfirmOverwrite(true);
      setExportError(
        'Your current browser ME wallet has funds. Export your current key first, then click "Confirm Replace" to overwrite it.'
      );
      return;
    }
    setImportBusy(true);
    try {
      const res = await importBrowserMeKey(importInput);
      if (!res.ok) {
        setExportError(res.error || 'Invalid private key.');
      } else {
        setImportInput('');
        setExportKey(null);
        setConfirmOverwrite(false);
        setImportSuccess(`Restored ME Wallet ${res.meAddress?.slice(0, 10)}…${res.meAddress?.slice(-6)}`);
      }
    } finally {
      setImportBusy(false);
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
      {/* Persistent Desktop Docked Left Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-[240px] lg:shrink-0 lg:sticky lg:top-0 lg:h-screen border-r border-[#eceef2] bg-white">
        <div className="px-5 pt-5 pb-4 shrink-0">
          <Link
            href="/"
            className="inline-flex items-center hover:opacity-90 transition-opacity"
            aria-label="TekPay Home"
          >
            <TekPayLogo size="md" />
          </Link>
        </div>

        <nav
          aria-label="Workspace navigation"
          className="flex-1 overflow-y-auto px-3 py-1 space-y-0.5"
        >
          {sidebarTop && <div className="mb-3">{sidebarTop}</div>}

          {PRIMARY_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeNav === t.id;
            const cls = `w-full flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] transition-colors cursor-pointer ${
              active
                ? 'bg-[#f3f5f8] text-[#0f172a] font-semibold'
                : 'text-[#525d6d] font-medium hover:bg-[#f8f9fb] hover:text-[#0f172a]'
            }`;
            const iconCls = `h-4 w-4 shrink-0 ${
              active ? 'text-[#0f172a]' : 'text-[#7c8798]'
            }`;

            if (onSelectTab) {
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTab(t.id)}
                  className={cls}
                >
                  <Icon className={iconCls} />
                  <span>{t.label}</span>
                </button>
              );
            }

            return (
              <Link key={t.id} href={t.href} className={cls}>
                <Icon className={iconCls} />
                <span>{t.label}</span>
              </Link>
            );
          })}

          <div className="pt-3 mt-2.5 border-t border-[#f1f3f6] space-y-0.5">
            <p className="px-3 pb-1 text-[11px] font-medium text-[#94a3b8]">
              Business
            </p>
            {MERCHANT_LINKS.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] transition-colors ${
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
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>

          {sidebarAfterNav && (
            <div className="pt-2.5 mt-2.5 border-t border-[#f1f3f6]">
              {sidebarAfterNav}
            </div>
          )}
        </nav>

        {/* Bottom Docked Wallet + Account + Sign Out */}
        <div className="shrink-0 border-t border-[#f0f2f5] px-4 py-4 bg-white">
          {address ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                <span className="text-[#525d6d]">
                  {managedMeAddress ? 'ME Wallet' : 'Wallet'}
                </span>
                <button
                  type="button"
                  onClick={() => void copyAddress()}
                  title={
                    managedMeAddress
                      ? 'Copy ME Network address (me1…)'
                      : 'Copy wallet address'
                  }
                  className="inline-flex items-center gap-1.5 font-mono text-[#525d6d] hover:text-[#0f172a] cursor-pointer transition-colors"
                >
                  <span>
                    {displayWalletAddr
                      ? `${displayWalletAddr.slice(0, 7)}…${displayWalletAddr.slice(-4)}`
                      : ''}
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
                <div className="flex items-center gap-0.5 shrink-0">
                  {managedMeAddress && (
                    <button
                      type="button"
                      onClick={() => {
                        setExportOpen(true);
                        setExportKey(null);
                        setExportError(null);
                        setImportSuccess(null);
                      }}
                      title="Wallet Settings"
                      aria-label="Wallet Settings"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f3f5f8] hover:text-[#0f172a] cursor-pointer transition-colors"
                    >
                      <Settings className="h-3.5 w-3.5" />
                    </button>
                  )}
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
        <Link
          href="/"
          className="inline-flex items-center shrink-0"
          aria-label="TekPay Home"
        >
          <TekPayLogo size="sm" />
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href="/shop"
            title="My Shop"
            aria-label="Open My Shop"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
              activeNav === 'shop'
                ? 'border-[#0d1117] bg-[#0d1117] text-white'
                : 'border-[#e5e9f0] bg-white text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            <Store className="h-3.5 w-3.5" />
          </Link>
          <Link
            href="/till"
            title="QR Till"
            aria-label="Open QR Till"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
              activeNav === 'till'
                ? 'border-[#0d1117] bg-[#0d1117] text-white'
                : 'border-[#e5e9f0] bg-white text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            <QrCode className="h-3.5 w-3.5" />
          </Link>
          {address && (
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
          )}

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

      {/* Main Workspace Canvas */}
      <main
        id="main-content"
        className={
          fullHeightCanvas
            ? 'flex-1 min-w-0 flex flex-col min-h-[calc(100vh-3.5rem)] lg:min-h-screen px-4 sm:px-6 lg:px-10 pt-4 lg:pt-6 pb-24 lg:pb-6'
            : 'flex-1 min-w-0 px-4 sm:px-6 lg:px-10 pt-6 lg:pt-12 pb-28 lg:pb-14'
        }
      >
        <div
          className={`mx-auto w-full ${maxWidthClass} ${
            fullHeightCanvas ? 'flex-1 flex flex-col' : ''
          }`}
        >
          {children}
        </div>
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (5 thumb-friendly primary workspace tabs) */}
      <nav
        aria-label="Mobile workspace navigation"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#eceef2] bg-white/95 backdrop-blur-md px-2 py-2"
      >
        <div className="grid grid-cols-5 gap-1">
          {PRIMARY_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeNav === t.id;
            const cls = `flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium cursor-pointer ${
              active ? 'text-[#0f172a] font-semibold' : 'text-[#64748b]'
            }`;
            if (onSelectTab) {
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTab(t.id)}
                  className={cls}
                >
                  <Icon className="h-4 w-4" />
                  <span>{t.shortLabel}</span>
                </button>
              );
            }
            return (
              <Link key={t.id} href={t.href} className={cls}>
                <Icon className="h-4 w-4" />
                <span>{t.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {exportOpen && managedMeAddress && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onClick={() => {
            if (exportKey) return;
            setExportOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#e6eaf0] bg-white p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Settings className="h-4 w-4 text-[#0f172a]" />
                <h2 className="text-sm font-bold text-[#0f172a]">
                  Wallet Settings (Self-Custody)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  setExportKey(null);
                }}
                className="rounded-lg p-1 text-[#64748b] hover:bg-[#f3f5f8] hover:text-[#0f172a] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#f8f9fb] border border-[#e6eaf0] px-3.5 py-2.5 text-xs">
              <p className="text-[11px] font-semibold text-[#64748b]">
                Self-Custodial ME Network Address (stored only in your browser)
              </p>
              <p className="mt-0.5 font-mono text-[#0f172a] break-all">{managedMeAddress}</p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 leading-relaxed">
              TekPay never sees or stores your private key. Back it up safely so you can restore
              your wallet on another device or browser.
            </div>

            {exportError && (
              <p className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-xs text-[#991b1b]">
                {exportError}
              </p>
            )}
            {importSuccess && (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                {importSuccess}
              </p>
            )}

            {exportKey ? (
              <div className="space-y-2">
                <div className="rounded-xl border border-[#e2e8f0] bg-[#0d1117] px-3.5 py-3 font-mono text-xs text-emerald-300 break-all">
                  {exportKey}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(exportKey).catch(() => {});
                    setCopiedKey(true);
                    setTimeout(() => setCopiedKey(false), 1800);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] cursor-pointer"
                >
                  {copiedKey ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedKey ? 'Private key copied' : 'Copy private key'}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleRevealMeKey}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Export ME Wallet Key</span>
              </button>
            )}

            <div className="border-t border-[#f0f2f5] pt-3 space-y-2">
              <p className="text-xs font-semibold text-[#0f172a]">Import existing key</p>
              <div className="flex gap-2">
                <input
                  type="password"
                  autoComplete="off"
                  value={importInput}
                  onChange={(e) => setImportInput(e.target.value)}
                  placeholder="0x… 64-char private key"
                  className="flex-1 min-w-0 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs font-mono text-[#0f172a] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={importBusy || !importInput.trim()}
                  onClick={() => void handleImportMeKey()}
                  className="shrink-0 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f3f5f8] disabled:opacity-45 cursor-pointer"
                >
                  {importBusy ? 'Importing…' : confirmOverwrite ? 'Confirm Replace' : 'Import'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
