import Link from 'next/link';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { HeroConstellation } from '@/components/hero-constellation';
import { CapabilityMarquee } from '@/components/capability-marquee';
import { BentoShowcase } from '@/components/bento-showcase';

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#f8f8f5]">
      <SiteNav />

      <main className="flex-1">
        {/* 10kobo-Inspired Calm Editorial Hero */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-8 pb-14 sm:pt-14 sm:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
            <div className="lg:col-span-6">
              <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[#59636e]">
                <span className="h-[1.5px] w-6 bg-[#0d1117]" />
                <span>Payments for Humans, Merchants &amp; AI Agents</span>
              </div>

              <h1 className="mt-6 text-[42px] sm:text-[58px] font-extrabold tracking-[-0.04em] text-[#0d1117] leading-[1.06]">
                MEC, stablecoins
                <br />
                &amp; local banks,
                <br />
                <span className="relative inline-block">
                  <span className="relative z-10">both ways.</span>
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 bottom-1.5 sm:bottom-2 h-2.5 sm:h-3 -rotate-[0.8deg] rounded-full bg-[#a7ebd5]/80 z-0"
                  />
                </span>
              </h1>

              <p className="mt-6 text-[15px] sm:text-[17px] text-[#59636e] leading-relaxed max-w-[460px]">
                Pay verified merchants in MEC or stablecoins. Bridge straight to 299 Nigerian banks. Collect payments with 2-line checkout. Let guardrailed AI agents pay safely on Meta Earth.
              </p>

              <div className="mt-9 flex flex-wrap items-center gap-5">
                <Link
                  href="/app"
                  className="inline-flex items-center gap-3 rounded-full bg-[#0b6e5c] px-7 py-3.5 text-sm font-bold text-white hover:bg-[#085749] transition-colors shadow-[0_10px_26px_rgba(11,110,92,0.28)]"
                >
                  <span>Start with TekPay</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href="#how-it-works"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0d1117] hover:text-[#0b6e5c] transition-colors"
                >
                  <span>See how it works</span>
                  <ArrowDown className="h-4 w-4" />
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <HeroConstellation />
            </div>
          </div>
        </section>

        {/* Edge-to-Edge Scrolling Capability Strip */}
        <CapabilityMarquee />

        {/* Spondify-Inspired Bento Grid + Live On-Chain Attack Proof */}
        <BentoShowcase />
      </main>

      <footer className="border-t border-[#e7e8e3] bg-[#f8f8f5] py-9">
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
