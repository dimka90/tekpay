'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowRight, Loader2, LogOut, Mail, Menu, ShieldCheck, Sparkles, Wallet, X } from 'lucide-react';
import { useTekPayWallet } from './wallet-provider';
import { TekPayLogo } from './tekpay-logo';
import type { DisplayCurrency } from '@/lib/fx';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];

export function SiteNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const {
    address,
    email,
    authMode,
    privyConfigured,
    currency,
    setCurrency,
    connectWithPrivy,
    signInWithEmail,
    connectInjectedWallet,
    enterGuestDemo,
    disconnect,
  } = useTekPayWallet();

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await signInWithEmail(emailInput);
      if (!res.ok) {
        setAuthError(res.error || 'Please enter a valid email.');
      } else {
        setAuthModalOpen(false);
        setEmailInput('');
        router.push('/app');
      }
    } finally {
      setAuthBusy(false);
    }
  }

  // Close overlays cleanly on Escape key (keyboard accessibility)
  useEffect(() => {
    if (!authModalOpen && !mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAuthModalOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authModalOpen, mobileMenuOpen]);

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  const navLinks = [
    { href: '/app', label: 'Personal' },
    { href: '/demo-shop', label: 'Business' },
    { href: '/app?tab=ai', label: 'Agents' },
    { href: '/till', label: 'QR Till' },
    { href: '/proof', label: 'Proof of payment' },
  ];

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-[#0d1117] focus:px-4 focus:py-2 focus:text-xs focus:font-bold focus:text-white"
      >
        Skip to main content
      </a>

      <header className="no-print sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-[#f1f3f6]">
        <div className="mx-auto flex h-[74px] max-w-[1220px] items-center justify-between gap-3 px-4 sm:px-6">
          {/* Brand Lockup */}
          <Link
            href="/"
            className="inline-flex items-center shrink-0 group transition-opacity hover:opacity-90"
            aria-label="TekPay Home"
          >
            <TekPayLogo size="md" />
          </Link>

          {/* Clean Flat Minimal Center Navigation (Desktop) */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-1"
          >
            {navLinks.map((item) => {
              const baseHref = item.href.split('?')[0];
              const isExactApp = item.href === '/app' && pathname === '/app';
              const active =
                isExactApp ||
                (baseHref !== '/app' && pathname.startsWith(baseHref));
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`rounded-full px-3.5 py-1.5 text-[13.5px] transition-colors ${
                    active
                      ? 'text-[#0d1117] font-semibold'
                      : 'text-[#525d6d] font-medium hover:text-[#0d1117]'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Right Controls: Unified Auth CTA (+ Display Currency once signed in) + Mobile Menu */}
          <div className="flex items-center gap-2.5 shrink-0">
            {address && (
              <div
                className="hidden sm:flex items-center rounded-full bg-[#f3f5f8] p-0.5"
                role="group"
                aria-label="Display currency"
              >
                {CURRENCIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={currency === c}
                    onClick={() => setCurrency(c)}
                    className={`rounded-full px-3 py-1 text-[11.5px] font-semibold tracking-wide transition-colors cursor-pointer ${
                      currency === c
                        ? 'bg-white text-[#0d1117] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                        : 'text-[#64748b] hover:text-[#0d1117]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}

            {address ? (
              <div className="flex items-center gap-1.5">
                <Link
                  href="/app"
                  className="inline-flex items-center gap-2 rounded-full border border-[#d5dee9] bg-white px-3.5 py-2 text-xs font-bold text-[#0d1117] shadow-2xs"
                >
                  <span className="h-2 w-2 rounded-full bg-[#0f4c81]" />
                  <span className="font-mono">
                    {authMode === 'guest'
                      ? 'Demo'
                      : email
                        ? email.split('@')[0]
                        : `${address.slice(0, 6)}…${address.slice(-4)}`}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void disconnect();
                  }}
                  title="Sign out"
                  aria-label="Sign out"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#dde4f0] bg-white text-[#59636e] hover:text-[#0d1117] hover:border-[#0d1117]/30 cursor-pointer transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (privyConfigured) {
                    connectWithPrivy();
                  } else {
                    setAuthModalOpen(true);
                  }
                }}
                className="inline-flex items-center gap-2 rounded-full bg-[#0d1117] px-4 sm:px-5 py-2.5 text-[13px] sm:text-[13.5px] font-bold text-white hover:bg-[#1f2937] transition-colors cursor-pointer shadow-xs"
              >
                <span>Get started</span>
                <ArrowRight className="h-3.5 w-3.5 hidden sm:inline" />
              </button>
            )}

            {/* Mobile / Tablet Navigation Drawer Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#dde4f0] bg-white text-[#0d1117] hover:bg-[#f1f5f9] cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" />
              ) : (
                <Menu className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Dropdown Menu */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-[#e4e9f2] bg-white px-4 py-4 shadow-lg">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {navLinks.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[#0d1117] hover:bg-[#f7f9fc]"
                >
                  {item.label}
                </Link>
              ))}
            </nav>

            {address && (
              <div className="mt-3 pt-3 border-t border-[#f1f5f9] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#59636e]">
                    Display Currency
                  </span>
                  <div
                    className="flex items-center rounded-full border border-[#dde4f0] bg-[#f7f9fc] p-0.5"
                    role="group"
                    aria-label="Mobile display currency"
                  >
                    {CURRENCIES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={currency === c}
                        onClick={() => setCurrency(c)}
                        className={`rounded-full px-3 py-1 text-xs font-bold cursor-pointer ${
                          currency === c
                            ? 'bg-[#0d1117] text-white'
                            : 'text-[#59636e]'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void disconnect();
                  }}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-[#dde4f0] bg-[#f7f9fc] px-3.5 py-2.5 text-xs font-bold text-[#0d1117] hover:bg-[#f1f5f9] cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Accessible Unified Sign In / Get Started Modal */}
      {authModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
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
                <h2
                  id="auth-modal-title"
                  className="mt-1 text-xl font-extrabold tracking-tight text-[#0d1117]"
                >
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
                className="shrink-0 flex h-8 w-8 items-center justify-center rounded-full border border-[#e4e9f2] text-[#59636e] hover:text-[#0d1117] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              {privyConfigured ? (
                <button
                  type="button"
                  onClick={() => {
                    setAuthModalOpen(false);
                    connectWithPrivy();
                  }}
                  className="w-full flex items-center justify-between rounded-2xl bg-[#0d1117] px-5 py-3.5 text-sm font-bold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Sparkles className="h-4 w-4 text-sky-300" />
                    Continue with Gmail / Email
                  </span>
                  <ArrowRight className="h-4 w-4 text-slate-400" />
                </button>
              ) : (
                <form onSubmit={handleEmailSubmit} className="space-y-2">
                  <label htmlFor="tekpay-auth-email" className="sr-only">
                    Email address
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Mail className="h-4 w-4 text-[#64748b] absolute left-3.5 top-3.5" />
                      <input
                        id="tekpay-auth-email"
                        type="email"
                        required
                        value={emailInput}
                        onChange={(e) => setEmailInput(e.target.value)}
                        placeholder="you@gmail.com"
                        className="w-full rounded-2xl border border-[#e2e8f0] bg-[#f8f9fb] pl-10 pr-3.5 py-3 text-sm text-[#0d1117] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={authBusy}
                      className="shrink-0 inline-flex items-center gap-1.5 rounded-2xl bg-[#0d1117] px-4 py-3 text-xs font-bold text-white hover:bg-[#1f2937] disabled:opacity-60 cursor-pointer"
                    >
                      {authBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <span>Sign In</span>
                      )}
                    </button>
                  </div>
                  {authError && (
                    <p className="text-xs text-rose-700 px-1">{authError}</p>
                  )}
                </form>
              )}

              <div className="flex items-center gap-3 text-[11px] font-medium text-[#94a3b8]">
                <span className="h-px flex-1 bg-[#e4e9f2]" />
                <span>or connect Web3 wallet</span>
                <span className="h-px flex-1 bg-[#e4e9f2]" />
              </div>

              <button
                type="button"
                disabled={authBusy}
                onClick={async () => {
                  setAuthBusy(true);
                  const ok = await connectInjectedWallet();
                  setAuthBusy(false);
                  if (ok) {
                    setAuthModalOpen(false);
                    router.push('/app');
                  }
                }}
                className="w-full flex items-center justify-between rounded-2xl border border-[#dde4f0] bg-white px-5 py-3.5 text-sm font-bold text-[#0d1117] hover:bg-[#f7f9fc] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Wallet className="h-4 w-4 text-[#0d1117]" />
                  MetaMask / ME Wallet (SIWE Sign)
                </span>
                <ArrowRight className="h-4 w-4 text-[#64748b]" />
              </button>

              <button
                type="button"
                disabled={authBusy}
                onClick={async () => {
                  setAuthBusy(true);
                  await enterGuestDemo();
                  setAuthBusy(false);
                  setAuthModalOpen(false);
                  router.push('/app');
                }}
                className="w-full rounded-2xl bg-[#f1f5f9] px-5 py-3 text-xs font-bold text-[#475569] hover:bg-[#e2e8f0] hover:text-[#0d1117] transition-colors cursor-pointer"
              >
                Try Sandbox Demo (No Wallet Needed)
              </button>

              <p className="pt-1 flex items-center justify-center gap-1.5 text-[11px] text-[#64748b]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0f4c81]" />
                <span>Protected by HMAC-signed HttpOnly session cookies</span>
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
