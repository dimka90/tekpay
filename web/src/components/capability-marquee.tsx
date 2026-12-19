'use client';

import { useState } from 'react';
import {
  Bot,
  Building2,
  Code2,
  Coins,
  Globe,
  Pause,
  Play,
  QrCode,
  ReceiptText,
  ShieldCheck,
  Store,
} from 'lucide-react';

const ITEMS = [
  { icon: Coins, label: 'ME Network Mainnet · MEC & USDT', tag: 'Live' },
  { icon: Globe, label: '10 African Countries · Bank & MoMo', tag: 'Live' },
  { icon: Coins, label: 'BNB Chain & TRON Deposits' },
  { icon: Building2, label: 'Instant Nigerian Bank Withdrawals' },
  { icon: Bot, label: 'Ask TekPay AI · Gen UI', tag: 'Smart' },
  { icon: Store, label: 'Multi-Shop Storefronts' },
  { icon: Code2, label: 'Interactive Embed Studio', tag: 'checkout.js' },
  { icon: QrCode, label: 'Counter QR Till' },
  { icon: ReceiptText, label: 'Printable On-Chain Receipts' },
  { icon: ShieldCheck, label: 'ME ID Confirmation & Caps', tag: 'KYC L2' },
];

export function CapabilityMarquee() {
  const [paused, setPaused] = useState(false);

  return (
    <section
      aria-label="TekPay capabilities"
      className="relative border-y border-[#e4e9f2] bg-white py-4 overflow-hidden"
    >
      <div className="tekpay-marquee">
        <div
          className={`tekpay-marquee-track items-center gap-10 pr-10 ${
            paused ? 'paused' : ''
          }`}
        >
          {[...ITEMS, ...ITEMS].map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={`${item.label}-${idx}`}
                className="inline-flex items-center gap-2.5 text-[13px] font-semibold text-[#1f2937] shrink-0"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#e4e9f2] bg-[#f7f9fc] text-[#0f4c81]">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span>{item.label}</span>
                {item.tag && (
                  <span className="rounded-full bg-[#0d1117] px-2 py-0.5 text-[10px] font-bold text-white">
                    {item.tag}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Edge Fade + Pause Toggle */}
      <div className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-white to-transparent" />
      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        aria-label={paused ? 'Resume marquee' : 'Pause marquee'}
        className="absolute right-4 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full border border-[#e2e4de] bg-white text-[#4b5563] hover:text-[#0d1117] shadow-2xs cursor-pointer"
      >
        {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
      </button>
    </section>
  );
}
