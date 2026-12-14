import Link from 'next/link';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { HeroConstellation } from '@/components/hero-constellation';
import { CapabilityMarquee } from '@/components/capability-marquee';
import { BentoShowcase } from '@/components/bento-showcase';

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#f7f9fc]">
      <SiteNav />

      <main id="main-content" className="flex-1">
        {/* Full-Viewport First Screen: Hero centered + Marquee anchored strictly to bottom */}
        <div className="lg:min-h-[calc(100svh-80px)] flex flex-col justify-between">
          <section className="mx-auto w-full max-w-[1220px] px-4 sm:px-6 py-10 lg:py-8 flex-1 flex items-center">
            <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
              <div className="lg:col-span-5">
                <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[#475569]">
                  <span className="h-[1.5px] w-6 bg-[#0d1117]" />
                  <span>Built for Meta Earth · ME ID Verified</span>
                </div>

                <h1 className="mt-6 text-[44px] sm:text-[58px] font-extrabold tracking-[-0.04em] text-[#0d1117] leading-[1.06]">
                  Crypto &amp; bank
                  <br />
                  payments, verified
                  <br />
                  by{' '}
                  <span className="relative inline-block pb-1">
                    <span className="relative z-10">ME ID.</span>
                    <span
                      aria-hidden="true"
                      className="absolute left-0 right-0 bottom-0 h-[6px] rounded-full bg-[#38bdf8]/50 z-0"
                    />
                  </span>
                </h1>

                <p className="mt-6 text-[16px] sm:text-[17.5px] font-normal text-[#334155] leading-[1.65] max-w-[465px]">
                  Pay verified merchants in <strong className="font-semibold text-[#0d1117]">MEC</strong> or stablecoins, drop a 2-line checkout onto any storefront, cash out straight to local banks, and put hard on-chain spend caps on AI agents.
                </p>

                <div className="mt-9 flex flex-wrap items-center gap-5">
                  <Link
                    href="/app"
                    className="inline-flex items-center gap-3 rounded-full bg-[#0d1117] px-7 py-3.5 text-sm font-bold text-white hover:bg-[#1f2937] transition-colors shadow-[0_12px_28px_rgba(13,17,23,0.22)]"
                  >
                    <span>Start with TekPay</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <a
                    href="#how-it-works"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0d1117] hover:text-[#4b5563] transition-colors"
                  >
                    <span>See how it works</span>
                    <ArrowDown className="h-4 w-4" />
                  </a>
                </div>
              </div>

              <div className="lg:col-span-7">
                <HeroConstellation />
              </div>
            </div>
          </section>

          {/* Anchored Flush at Bottom of Viewport */}
          <CapabilityMarquee />
        </div>

        {/* Below-the-Fold Bento Grid + Live On-Chain Attack Proof */}
        <BentoShowcase />
      </main>

      <footer className="border-t border-[#e4e9f2] bg-[#f7f9fc] py-9">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#59636e]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#0d1117] text-white font-bold text-[11px]">
              T
            </span>
            <span>
              <strong className="font-bold text-[#0d1117]">TekPay.</strong> · Team{' '}
              <strong className="font-semibold text-[#0d1117]">Tekfir</strong> (
              <code className="font-mono">HARBOR-S-TEKFIR</code>) · Meta Earth Hackathon 2026
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-5 font-medium">
            <Link href="/demo-shop" className="hover:text-[#0d1117]">
              Demo Shop
            </Link>
            <Link href="/till" className="hover:text-[#0d1117]">
              QR Till
            </Link>
            <a
              href="https://github.com/dimka90/tekpay"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#0d1117]"
            >
              GitHub
            </a>
            <a
              href="https://www.explorer-testnet.me/address/0xf512Ffc14767F4A9Ee3B837d936D47B42c836304"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#0d1117]"
            >
              ME Explorer
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
