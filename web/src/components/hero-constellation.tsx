'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Check,
  Landmark,
  ReceiptText,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useTekPayWallet } from './wallet-provider';
import { formatFiat } from '@/lib/fx';

interface ConstellationPhase {
  id: string;
  converting: boolean;
  walletBadge: string;
  walletAsset: string;
  walletStatus: string;
  walletFooter: string;
  coinSymbol: '$' | '₦';
  invoiceCode: string;
  invoiceUsd: number;
  invoiceLabel: string;
  invoiceLinkLabel: string;
  receiverEyebrow: string;
  receiverTitle: string;
  receiverUsd: number;
  receiverMode: 'ngn' | 'tusdt';
  receiverStatus: string;
}

const PHASES: ConstellationPhase[] = [
  {
    id: 'ngn-converting',
    converting: true,
    walletBadge: 'ME · 400',
    walletAsset: '100 tUSDT',
    walletStatus: 'Sending as Naira…',
    walletFooter: 'ME ID #2612149475788 · KYC L2',
    coinSymbol: '$',
    invoiceCode: 'ESCROW #1042',
    invoiceUsd: 21.25,
    invoiceLabel: 'Kola Commerce',
    invoiceLinkLabel: '-15% ME ID Promo',
    receiverEyebrow: 'RECEIVER GETS',
    receiverTitle: 'GTBank · NUBAN Verified',
    receiverUsd: 100,
    receiverMode: 'ngn',
    receiverStatus: 'Verifying NUBAN via Paystack…',
  },
  {
    id: 'ngn-settled',
    converting: false,
    walletBadge: 'ME · 400',
    walletAsset: '100 tUSDT',
    walletStatus: 'Delivered as Naira.',
    walletFooter: 'ME ID #2612149475788 · KYC L2',
    coinSymbol: '₦',
    invoiceCode: 'ESCROW #1042',
    invoiceUsd: 21.25,
    invoiceLabel: 'Paid in full',
    invoiceLinkLabel: 'Receipt verified',
    receiverEyebrow: 'RECEIVER GETS',
    receiverTitle: 'GTBank · NUBAN Verified',
    receiverUsd: 100,
    receiverMode: 'ngn',
    receiverStatus: 'Naira delivered instantly',
  },
  {
    id: 'agent-checking',
    converting: true,
    walletBadge: 'AI GUARD',
    walletAsset: '25.00 tUSDT',
    walletStatus: 'Checking ME ID & cap…',
    walletFooter: '100 tUSDT/tx · 300/day enforced',
    coinSymbol: '$',
    invoiceCode: 'CHECKOUT #208',
    invoiceUsd: 25,
    invoiceLabel: 'Lagos Cloud Tools',
    invoiceLinkLabel: 'ME ID locked',
    receiverEyebrow: 'MERCHANT GETS',
    receiverTitle: 'Verified ME ID Treasury',
    receiverUsd: 25,
    receiverMode: 'tusdt',
    receiverStatus: 'Validating on TekPayEscrow…',
  },
  {
    id: 'agent-settled',
    converting: false,
    walletBadge: 'AI GUARD',
    walletAsset: '25.00 tUSDT',
    walletStatus: 'Settled on Meta Earth.',
    walletFooter: 'Spoofed payees blocked on-chain',
    coinSymbol: '₦',
    invoiceCode: 'CHECKOUT #208',
    invoiceUsd: 25,
    invoiceLabel: 'Confirmed on Chain 400',
    invoiceLinkLabel: 'View proof',
    receiverEyebrow: 'MERCHANT GETS',
    receiverTitle: 'Verified ME ID Treasury',
    receiverUsd: 25,
    receiverMode: 'tusdt',
    receiverStatus: 'Settled on ME Network',
  },
];

function StarburstIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 2.5v19M2.5 12h19M5.28 5.28l13.44 13.44M18.72 5.28L5.28 18.72" />
    </svg>
  );
}

export function HeroConstellation() {
  const { currency, fx } = useTekPayWallet();
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [liveBlock, setLiveBlock] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/me/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_blockNumber',
        params: [],
      }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (alive && typeof d?.result === 'string') {
          const parsed = Number.parseInt(d.result, 16);
          if (Number.isFinite(parsed) && parsed > 0) setLiveBlock(parsed);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.matches) return;

    const timer = window.setInterval(() => {
      setPhaseIdx((prev) => (prev + 1) % PHASES.length);
    }, 2800);

    return () => window.clearInterval(timer);
  }, []);

  const phase = PHASES[phaseIdx];
  const ngnAmount = Math.round(phase.receiverUsd * (fx.rates.NGN || 1380));
  const receiverMajor =
    phase.receiverMode === 'ngn'
      ? `₦${ngnAmount.toLocaleString('en-US')}`
      : `${phase.receiverUsd.toFixed(0)} tUSDT`;
  const receiverMinor = phase.receiverMode === 'ngn' ? '.00' : '';

  return (
    <div className="relative mx-auto w-full max-w-[590px] select-none">
      {/* DESKTOP / TABLET ANIMATED ORBITAL CONSTELLATION (Exact Non-Overlapping Spatial Choreography) */}
      <div className="relative hidden h-[495px] sm:block">
        {/* Whisper-Soft Ambient Cool Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-12 rounded-full bg-gradient-to-tr from-[#e8f1fb]/75 via-[#f1f5f9]/55 to-transparent blur-3xl"
        />

        {/* Dual Counter-Rotating Orbital SVG Rings + Live Orbiting Beads */}
        <svg
          aria-hidden="true"
          viewBox="0 0 590 495"
          className="pointer-events-none absolute inset-0 h-full w-full"
          fill="none"
        >
          <circle cx="272" cy="252" r="196" stroke="#e2e8f0" strokeWidth="1.2" />

          <g
            className="tekpay-orbit-spin"
            style={{ transformOrigin: '272px 252px' }}
          >
            <circle
              cx="272"
              cy="252"
              r="142"
              stroke="#cbd5e1"
              strokeWidth="1.15"
              strokeDasharray="4 6"
            />
            <circle cx="272" cy="110" r="3.5" fill="#0f4c81" opacity="0.65" />
          </g>

          <g
            className="tekpay-orbit-spin-reverse"
            style={{ transformOrigin: '272px 252px' }}
          >
            <circle cx="468" cy="252" r="4" fill="#38bdf8" opacity="0.75" />
          </g>
        </svg>

        {/* 1. TOP-LEFT WALLET CARD */}
        <div
          className={`tekpay-float absolute left-2 top-3 z-10 w-[286px] -rotate-[2.4deg] rounded-[22px] border bg-white p-5 transition-all duration-500 ${
            phase.converting
              ? 'border-[#bfdbfe] shadow-[0_18px_46px_rgba(15,76,129,0.09)]'
              : 'border-[#e6ecf2] shadow-[0_16px_42px_rgba(15,23,42,0.05)]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#64748b]">
              <Wallet className="h-3.5 w-3.5 text-[#64748b]" />
              YOUR ME WALLET
            </span>
            <span className="rounded-md border border-[#dbeafe] bg-[#f0f7ff] px-2 py-0.5 font-mono text-[9.5px] font-semibold tracking-wide text-[#0f4c81]">
              {phase.walletBadge}
            </span>
          </div>

          <p
            key={phase.walletAsset}
            className="tekpay-fade-swap tnum mt-3 text-[31px] font-bold leading-none tracking-[-0.03em] text-[#0d1117]"
          >
            {phase.walletAsset}
          </p>

          <p
            key={phase.walletStatus}
            className="tekpay-fade-swap mt-1.5 text-[13px] text-[#59636e]"
          >
            {phase.walletStatus}
          </p>

          <div className="mt-4 flex items-center justify-between border-t border-[#f1f5f9] pt-3 text-[11px] text-[#64748b]">
            <span className="truncate">{phase.walletFooter}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#0d1117]/70" />
          </div>
        </div>

        {/* 2. TOP-RIGHT FLOATING COIN ($ <-> ₦) */}
        <div className="tekpay-float-coin absolute right-[72px] top-1 z-20">
          <div className="relative grid h-12 w-12 place-items-center rounded-full bg-gradient-to-br from-[#1e293b] to-[#0d1117] text-white shadow-[0_12px_26px_rgba(13,17,23,0.24)] ring-4 ring-[#0f4c81]/10">
            <span className="grid h-9 w-9 place-items-center rounded-full border border-white/20">
              <span
                key={phase.coinSymbol}
                className="tekpay-fade-swap text-[15px] font-bold leading-none"
              >
                {phase.coinSymbol}
              </span>
            </span>
          </div>
        </div>

        {/* 3. MIDDLE-LEFT TEKPAY BRAND BRIDGE PILL (Clean 56px Air Gap Before Right Card) */}
        <div
          className={`absolute left-[54px] top-[210px] z-20 inline-flex items-center gap-3 rounded-2xl border bg-white px-4 py-2.5 transition-all duration-500 ${
            phase.converting
              ? 'border-[#0f4c81]/50 shadow-[0_12px_32px_rgba(15,76,129,0.12)] ring-4 ring-[#0f4c81]/8'
              : 'border-[#e2e8f0] shadow-[0_10px_28px_rgba(15,23,42,0.05)]'
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-[#0d1117] text-xs font-bold text-white shadow-2xs">
              T
            </span>
            <span className="text-[16px] font-extrabold tracking-[-0.03em] text-[#0d1117]">
              TekPay
            </span>
          </div>

          <span className="h-7 w-px bg-[#e6ecf2]" aria-hidden="true" />

          <div className="leading-tight">
            <p className="text-[9.5px] text-[#64748b]">Meta Earth</p>
            <p className="font-mono text-[10.5px] font-semibold text-[#0f4c81] flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {liveBlock ? `#${liveBlock.toLocaleString('en-US')}` : 'Chain 400'}
            </p>
          </div>
        </div>

        {/* 4. MIDDLE-RIGHT TALL ESCROW / CHECKOUT CARD */}
        <Link
          href="/demo-shop"
          className="tekpay-float-delayed group absolute right-2 top-[88px] z-10 block w-[208px] rotate-[3.2deg] rounded-[22px] border border-[#e6ecf2] bg-white p-5 shadow-[0_16px_42px_rgba(15,23,42,0.05)] transition-all duration-300 hover:border-[#0f4c81]/40 hover:shadow-[0_20px_48px_rgba(15,76,129,0.1)]"
        >
          <div className="flex items-center justify-between">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f1f5f9] text-[#0f4c81]">
              <ReceiptText className="h-4 w-4" />
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[#0d1117]/70 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </div>

          <p
            key={phase.invoiceCode}
            className="tekpay-fade-swap mt-5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#64748b]"
          >
            {phase.invoiceCode}
          </p>

          <p
            key={`${phase.invoiceUsd}-${currency}`}
            className="tekpay-fade-swap tnum mt-1 text-[25px] font-bold leading-tight tracking-[-0.03em] text-[#0d1117]"
          >
            {formatFiat(phase.invoiceUsd, currency, fx.rates)}
          </p>

          <p
            key={phase.invoiceLabel}
            className="tekpay-fade-swap mt-1 text-[12px] text-[#59636e]"
          >
            {phase.invoiceLabel}
          </p>

          <div className="mt-5 flex items-center justify-between border-t border-[#f1f5f9] pt-3 text-[11px] font-semibold text-[#0f4c81]">
            <span>{phase.invoiceLinkLabel}</span>
            <ArrowUpRight className="h-3 w-3" />
          </div>
        </Link>

        {/* 5. BOTTOM-LEFT WIDE RECEIVER CARD (Smoothly solidifies silver -> solid black on delivery) */}
        <div
          className={`tekpay-float-slow absolute bottom-[34px] left-[28px] z-10 w-[338px] -rotate-[1.5deg] rounded-[22px] border bg-white p-5 transition-all duration-500 ${
            !phase.converting
              ? 'border-[#bfdbfe] shadow-[0_20px_48px_rgba(15,76,129,0.08)]'
              : 'border-[#e6ecf2] shadow-[0_18px_44px_rgba(15,23,42,0.05)]'
          }`}
        >
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#f1f5f9] text-[#0f4c81]">
              {phase.receiverMode === 'ngn' ? (
                <Landmark className="h-4 w-4" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
            </span>
            <div className="leading-tight">
              <p className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#64748b]">
                {phase.receiverEyebrow}
              </p>
              <p className="mt-0.5 text-[13px] font-semibold text-[#0d1117]">
                {phase.receiverTitle}
              </p>
            </div>
          </div>

          <p className="tnum mt-4 text-[33px] font-bold leading-none tracking-[-0.03em] transition-all duration-500">
            <span
              className={
                phase.converting
                  ? 'text-[#0d1117]/22 transition-colors duration-500'
                  : 'text-[#0d1117] transition-colors duration-500'
              }
            >
              {receiverMajor}
            </span>
            {receiverMinor && (
              <span
                className={
                  phase.converting
                    ? 'text-[22px] text-[#0d1117]/12 transition-colors duration-500'
                    : 'text-[22px] text-[#64748b]/60 transition-colors duration-500'
                }
              >
                {receiverMinor}
              </span>
            )}
          </p>

          <div className="mt-4 flex items-center gap-2 border-t border-[#f1f5f9] pt-3 text-[11.5px]">
            {phase.converting ? (
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0f4c81] opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#38bdf8]" />
              </span>
            ) : (
              <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700">
                <Check className="h-2.5 w-2.5" strokeWidth={3} />
              </span>
            )}
            <span
              key={phase.receiverStatus}
              className={`tekpay-fade-swap font-medium ${
                phase.converting ? 'text-[#64748b]' : 'text-emerald-700'
              }`}
            >
              {phase.receiverStatus}
            </span>
          </div>
        </div>

        {/* 6. BOTTOM-RIGHT SLEEK EXECUTIVE PILL */}
        <Link
          href="/app"
          className="group absolute bottom-0 right-2 z-20 inline-flex items-center gap-3 rounded-[18px] bg-[#0d1117] px-4 py-3 text-white shadow-[0_14px_32px_rgba(13,17,23,0.2)] transition-all duration-200 hover:bg-[#1e293b]"
        >
          <StarburstIcon className="h-5 w-5 shrink-0 text-sky-300 transition-transform duration-500 group-hover:rotate-45" />
          <div className="leading-tight">
            <p className="text-[12.5px] font-bold tracking-[-0.01em] text-white">
              Humans. Merchants. Agents.
            </p>
            <p className="mt-0.5 text-[10px] text-slate-300">
              One ME ID rail for everyday payments.
            </p>
          </div>
          <ArrowUpRight className="ml-0.5 h-3.5 w-3.5 shrink-0 text-sky-300 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </Link>
      </div>

      {/* MOBILE CLEAN RESPONSIVE STACK */}
      <div className="space-y-3 sm:hidden">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-[20px] border border-[#e6ecf2] bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#64748b]">
                ME WALLET
              </span>
              <span className="rounded-md bg-[#f0f7ff] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#0f4c81]">
                {phase.walletBadge}
              </span>
            </div>
            <p className="tnum mt-2 text-xl font-bold text-[#0d1117]">
              {phase.walletAsset}
            </p>
            <p className="mt-1 text-xs text-[#59636e]">{phase.walletStatus}</p>
          </div>

          <div className="rounded-[20px] border border-[#e6ecf2] bg-white p-4 shadow-2xs">
            <p className="font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#64748b]">
              {phase.invoiceCode}
            </p>
            <p className="tnum mt-2 text-xl font-bold text-[#0d1117]">
              {formatFiat(phase.invoiceUsd, currency, fx.rates)}
            </p>
            <p className="mt-1 text-xs font-medium text-[#0f4c81]">
              {phase.invoiceLinkLabel} ↗
            </p>
          </div>
        </div>

        <div className="flex justify-center">
          <div className="inline-flex items-center gap-2.5 rounded-2xl border border-[#e2e8f0] bg-white px-4 py-2 shadow-2xs">
            <span className="grid h-6 w-6 place-items-center rounded-lg bg-[#0d1117] text-[11px] font-bold text-white">
              T
            </span>
            <span className="text-sm font-bold text-[#0d1117]">TekPay</span>
            <span className="h-4 w-px bg-[#e6ecf2]" />
            <span className="font-mono text-[11px] font-medium text-[#0f4c81]">
              {liveBlock ? `Block #${liveBlock.toLocaleString('en-US')}` : 'ME · 400'}
            </span>
          </div>
        </div>

        <div className="rounded-[20px] border border-[#e6ecf2] bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#64748b]">
                {phase.receiverEyebrow}
              </p>
              <p className="text-xs font-semibold text-[#0d1117]">
                {phase.receiverTitle}
              </p>
            </div>
            <span className="grid h-8 w-8 place-items-center rounded-full bg-[#f1f5f9] text-[#0f4c81]">
              <Landmark className="h-4 w-4" />
            </span>
          </div>
          <p className="tnum mt-3 text-3xl font-bold">
            <span
              className={
                phase.converting ? 'text-[#0d1117]/25' : 'text-[#0d1117]'
              }
            >
              {receiverMajor}
            </span>
            {receiverMinor && (
              <span
                className={
                  phase.converting
                    ? 'text-xl text-[#0d1117]/15'
                    : 'text-xl text-[#64748b]/60'
                }
              >
                {receiverMinor}
              </span>
            )}
          </p>
          <p className="mt-2 flex items-center gap-2 text-xs font-medium text-[#0f4c81]">
            <span
              className={`h-2 w-2 rounded-full ${
                phase.converting
                  ? 'animate-pulse bg-[#38bdf8]'
                  : 'bg-emerald-500'
              }`}
            />
            {phase.receiverStatus}
          </p>
        </div>
      </div>
    </div>
  );
}
