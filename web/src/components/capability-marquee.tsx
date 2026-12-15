'use client';

import { useState } from 'react';
import {
  Bot,
  Building2,
  Code2,
  Pause,
  Play,
  QrCode,
  Repeat,
  ShieldCheck,
  Split,
  Tag,
} from 'lucide-react';

const ITEMS = [
  { icon: ShieldCheck, label: 'ME ID Confirmation', tag: 'KYC L2' },
  { icon: Building2, label: '299 Nigerian Banks & Live NUBAN' },
  { icon: Code2, label: '2-Line Checkout SDK', tag: 'checkout.js' },
  { icon: Split, label: 'All-or-Nothing Split Bills' },
  { icon: Tag, label: '1-Per-ME-ID Promos', tag: 'Sybil-proof' },
  { icon: Repeat, label: 'Capped Recurring Subscriptions' },
  { icon: Bot, label: 'Guardrailed AI Payments', tag: 'On-chain' },
  { icon: QrCode, label: 'Merchant QR Till' },
];

export function CapabilityMarquee() {
  const [paused, setPaused] = useState(false);

  return (
    <section
      aria-label="TekPay capabilities"
      className="relative border-t border-[#f1f3f6] bg-white py-4"
    >
      <div className="tekpay-marquee">
        <div className={`tekpay-marquee-track items-center pr-11 ${paused ? 'paused' : ''}`}>
          {[...ITEMS, ...ITEMS].map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={`${item.label}-${idx}`}
                className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[#334155] shrink-0"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#f3f6fa] text-[#0f4c81]">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span>{item.label}</span>
                {item.tag && (
                  <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[10px] font-semibold text-[#475569]">
                    {item.tag}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        aria-label={paused ? 'Resume marquee' : 'Pause marquee'}
        className="absolute right-4 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full border border-[#e5e9f0] bg-white text-[#64748b] hover:text-[#0d1117] cursor-pointer"
      >
        {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
      </button>
    </section>
  );
}
