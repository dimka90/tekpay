'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowRight, LogOut, Sparkles, Wallet, X } from 'lucide-react';
import { useTekPayWallet } from './wallet-provider';
import type { DisplayCurrency } from '@/lib/fx';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];

export function SiteNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const {
    address,
    authMode,
    currency,
    setCurrency,
    connectWithPrivy,
    connectInjectedWallet,
    enterGuestDemo,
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
    <>
      <header className="no-print sticky top-0 z-40 bg-[#f7f9fc]/85 backdrop-blur-md">
        <div className="mx-auto flex h-20 max-w-[1220px] items-center justify-between gap-4 px-4 sm:px-6">
          {/* Brand Wordmark */}
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[#0d1117] shrink-0 group"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0d1117] text-white font-bold text-sm tracking-tight transition-transform group-hover:scale-105">
              T
            </span>
            <span className="text-[20px] font-extrabold tracking-tight">
              TekPay<span className="text-[#0f4c81]">.</span>
            </span>
          </Link>

          {/* Floating Center Pill Capsule (Desktop) */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-1 rounded-full border border-[#e4e9f2] bg-white/95 px-2.5 py-1.5 shadow-[0_2px_14px_rgba(13,17,23,0.04)]"
          >
            {navLinks.map((item) => {
              const baseHref = item.href.split('?')[0];
              const active =
                baseHref !== '/app' && pathname.startsWith(baseHref);
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={`rounded-full px-4 py-1.5 text-[13.5px] font-medium transition-colors ${
                    active
                      ? 'bg-[#f1f5f9] text-[#0d1117]'
                      : 'text-[#4b5563] hover:text-[#0d1117]'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Right Controls: Larger Currency Switcher + Single Unified CTA */}
          <div className="flex items-center gap-3 shrink-0">
            <div
              className="hidden sm:flex items-center rounded-full border border-[#dde4f0] bg-white p-1 shadow-[0_2px_10px_rgba(13,17,23,0.03)]"
              role="group"
              aria-label="Display currency"
            >
              {CURRENCIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCurrency(c)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold tracking-wide transition-colors cursor-pointer ${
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
              <div className="flex items-center gap-2">
                <Link
                  href="/app"
                  className="inline-flex items-center gap-2 rounded-full border border-[#d5dee9] bg-white px-4 py-2 text-xs font-bold text-[#0d1117] shadow-2xs"
                >
                  <span className="h-2 w-2 rounded-full bg-[#0f4c81]" />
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
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#dde4f0] bg-white text-[#59636e] hover:text-[#0d1117] cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-full bg-[#0d1117] px-5 py-2.5 text-[13.5px] font-bold text-white hover:bg-[#1f2937] transition-colors cursor-pointer shadow-xs"
              >
                <span>Get started</span>
                <ArrowRight className="h-3.5 w-3.5 hidden sm:inline" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Unified Sign In / Get Started Modal */}
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-xs p-4"
          onClick={() => setAuthModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-[28px] border border-[#e4e9f2] bg-white p-6 sm:p-7 shadow-[0_24px_60px_rgba(13,17,23,0.22)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#0f4c81]">
                  Sign In or Create Account
                </p>
                <h2 className="mt-1 text-xl font-extrabold tracking-tight text-[#0d1117]">
                  Get started with TekPay.
                </h2>
                <p className="mt-1 text-xs text-[#59636e]">
                  Sign in with Gmail/Email for an embedded ME Network wallet, or connect MetaMask / ME Wallet directly.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#e4e9f2] text-[#59636e] hover:text-[#0d1117] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setAuthModalOpen(false);
                  connectWithPrivy();
                  router.push('/app');
                }}
                className="w-full flex items-center justify-between rounded-2xl bg-[#0d1117] px-5 py-3.5 text-sm font-bold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Sparkles className="h-4 w-4 text-sky-300" />
                  Continue with Gmail / Email
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setAuthModalOpen(false);
                  void connectInjectedWallet().then(() => router.push('/app'));
                }}
                className="w-full flex items-center justify-between rounded-2xl border border-[#dde4f0] bg-white px-5 py-3.5 text-sm font-bold text-[#0d1117] hover:bg-[#f7f9fc] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Wallet className="h-4 w-4 text-[#0d1117]" />
                  Connect MetaMask / ME Wallet
                </span>
                <ArrowRight className="h-4 w-4 text-[#64748b]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setAuthModalOpen(false);
                  enterGuestDemo();
                  router.push('/app');
                }}
                className="w-full rounded-2xl bg-[#f1f5f9] px-5 py-3 text-xs font-bold text-[#475569] hover:bg-[#e2e8f0] hover:text-[#0d1117] transition-colors cursor-pointer"
              >
                Explore Workspace in Sandbox Demo Mode (No Wallet Needed)
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
