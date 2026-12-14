'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogOut, Wallet } from 'lucide-react';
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
    { href: '/app', label: 'Personal' },
    { href: '/demo-shop', label: 'Business' },
    { href: '/app?tab=ai', label: 'Agents' },
    { href: '/till', label: 'QR Till' },
    { href: '/app?tab=proof', label: 'Proof of payment' },
  ];

  return (
    <header className="no-print sticky top-0 z-40 bg-[#f7f9fc]/85 backdrop-blur-md">
      <div className="mx-auto flex h-20 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Brand Wordmark (10kobo-inspired crisp mark) */}
        <Link
          href="/"
          className="flex items-center gap-2.5 text-[#0d1117] shrink-0 group"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0d1117] text-white font-bold text-sm tracking-tight transition-transform group-hover:scale-105">
            T
          </span>
          <span className="text-[19px] font-extrabold tracking-tight">
            TekPay<span className="text-[#1162e8]">.</span>
          </span>
        </Link>

        {/* Floating Center Pill Capsule (Desktop) */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-1 rounded-full border border-[#e4e9f2] bg-white/95 px-2 py-1.5 shadow-[0_2px_14px_rgba(13,17,23,0.04)]"
        >
          {navLinks.map((item) => {
            const baseHref = item.href.split('?')[0];
            const active =
              baseHref !== '/app' && pathname.startsWith(baseHref);
            return (
              <Link
                key={item.label}
                href={item.href}
                className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-[#f2f4f2] text-[#0d1117]'
                    : 'text-[#4b5563] hover:text-[#0d1117]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right Controls */}
        <div className="flex items-center gap-2.5 shrink-0">
          {/* Minimal Currency Toggle */}
          <div
            className="hidden sm:flex items-center rounded-full border border-[#e4e9f2] bg-white p-0.5 text-[11px]"
            role="group"
            aria-label="Display currency"
          >
            {CURRENCIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCurrency(c)}
                className={`rounded-full px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                  currency === c
                    ? 'bg-[#0d1117] text-white'
                    : 'text-[#59636e] hover:text-[#0d1117]'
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
                className="inline-flex items-center gap-2 rounded-full border border-[#c3dcff] bg-[#eef5ff] px-3.5 py-2 text-xs font-semibold text-[#1162e8]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#1162e8]" />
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
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#e4e9f2] bg-white text-[#59636e] hover:text-[#0d1117] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={connectWithPrivy}
                className="hidden sm:inline-flex items-center px-3 py-2 text-[13px] font-semibold text-[#0d1117] hover:text-[#1162e8] transition-colors cursor-pointer"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => void connectInjectedWallet()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0d1117] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer shadow-xs"
              >
                <Wallet className="h-3.5 w-3.5 sm:hidden" />
                <span>Get started</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
