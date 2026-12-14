'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldCheck, Wallet, LogOut, Sparkles } from 'lucide-react';
import { useTekPayWallet } from './wallet-provider';
import type { DisplayCurrency } from '@/lib/fx';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];

export function SiteNav() {
  const pathname = usePathname();
  const {
    address,
    authMode,
    currency,
    setCurrency,
    connectWithPrivy,
    connectInjectedWallet,
    disconnect,
  } = useTekPayWallet();

  const navLinks = [
    { href: '/', label: 'Overview' },
    { href: '/app', label: 'Workspace' },
    { href: '/demo-shop', label: 'Demo Shop' },
    { href: '/till', label: 'QR Till' },
  ];

  return (
    <header className="no-print sticky top-0 z-40 border-b border-[#e6e8ec] bg-[#fafaf8]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-6 min-w-0">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[#0f172a] font-semibold tracking-tight shrink-0"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0c4b37] text-white">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span className="text-[16px]">TekPay</span>
            <span className="hidden sm:inline-flex items-center rounded-full border border-[#c5e4d7] bg-[#edf7f3] px-2 py-0.5 text-[11px] font-medium text-[#0c4b37]">
              ME Testnet
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {navLinks.map((item) => {
              const active =
                item.href === '/'
                  ? pathname === '/'
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-white text-[#0f172a] shadow-2xs border border-[#e6e8ec]'
                      : 'text-[#526071] hover:text-[#0f172a]'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Global Currency Switcher */}
          <div
            className="flex items-center rounded-lg border border-[#e6e8ec] bg-white p-0.5 text-xs"
            role="group"
            aria-label="Display currency"
          >
            {CURRENCIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCurrency(c)}
                className={`rounded-md px-2 py-1 font-medium transition-colors cursor-pointer ${
                  currency === c
                    ? 'bg-[#0f172a] text-white'
                    : 'text-[#526071] hover:text-[#0f172a]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          {address ? (
            <div className="flex items-center gap-1.5">
              <Link
                href="/app"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#c5e4d7] bg-[#edf7f3] px-2.5 py-1.5 text-xs font-medium text-[#0c4b37]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#0c4b37]" />
                <span className="font-mono">
                  {authMode === 'guest'
                    ? 'Demo'
                    : `${address.slice(0, 6)}…${address.slice(-4)}`}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => void disconnect()}
                title="Disconnect"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#e6e8ec] bg-white text-[#526071] hover:text-[#0f172a] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={connectWithPrivy}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[#e6e8ec] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f4f5f7] cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#0c4b37]" />
                Gmail / Email
              </button>
              <button
                type="button"
                onClick={() => void connectInjectedWallet()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0c4b37] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#083828] cursor-pointer"
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>Connect</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
