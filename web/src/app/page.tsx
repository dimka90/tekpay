import Link from 'next/link';
import { ArrowDown } from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { TekPayMark } from '@/components/tekpay-logo';
import { StartTekPayCta } from '@/components/start-tekpay-cta';
import { HeroConstellation } from '@/components/hero-constellation';
import { CapabilityMarquee } from '@/components/capability-marquee';
import { BentoShowcase } from '@/components/bento-showcase';

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-white">
      <SiteNav />

      <main id="main-content" className="flex-1">
        {/* Full-Viewport First Screen: Airy Pure-White Hero + Animated Orbital Constellation + Smooth Bottom Marquee */}
        <div className="lg:min-h-[calc(100svh-74px)] flex flex-col justify-between bg-white">
          <section className="mx-auto w-full max-w-[1220px] px-4 sm:px-6 py-10 lg:py-6 flex-1 flex items-center">
            <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
              <div className="lg:col-span-5">
                <span className="inline-flex items-center gap-2 rounded-full border border-[#e6ecf2] bg-[#f8f9fb] px-3 py-1 text-[11.5px] font-semibold text-[#0f4c81]">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  <span>Live on ME Network · Verified by ME ID</span>
                </span>

                <h1 className="mt-5 text-[46px] sm:text-[58px] lg:text-[62px] font-bold tracking-[-0.036em] text-[#0d1117] leading-[1.04]">
                  Your money.
                  <br />
                  Your business.
                  <br />
                  <span className="relative inline-block pb-1 tracking-[-0.02em]">
                    <span className="relative z-10">Your&nbsp;way.</span>
                    <span
                      aria-hidden="true"
                      className="absolute left-0 right-0 bottom-0.5 h-[6px] -rotate-[0.6deg] rounded-full bg-[#bae6fd] z-0"
                    />
                  </span>
                </h1>

                <p className="mt-6 text-[15.5px] sm:text-[16.5px] font-normal text-[#525d6d] leading-[1.68] max-w-[470px]">
                  Fund your <strong className="font-semibold text-[#0d1117]">ME address</strong>{' '}
                  via Bank &amp; Mobile Money across{' '}
                  <strong className="font-semibold text-[#0d1117]">10 African countries</strong>,
                  or deposit crypto from{' '}
                  <strong className="font-semibold text-[#0d1117]">BNB Chain</strong> &amp;{' '}
                  <strong className="font-semibold text-[#0d1117]">TRON</strong>. Send{' '}
                  <strong className="font-semibold text-[#0d1117]">MEC &amp; USDT</strong>,
                  withdraw directly to Nigerian banks, launch a shop, or manage it all with{' '}
                  <strong className="font-semibold text-[#0d1117]">AI</strong>.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-5">
                  <StartTekPayCta />
                  <a
                    href="#how-it-works"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0d1117] hover:text-[#0f4c81] transition-colors"
                  >
                    <span>See how it works</span>
                    <ArrowDown className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              <div className="lg:col-span-7">
                <HeroConstellation />
              </div>
            </div>
          </section>

          {/* Anchored Flush at Bottom of First Screen */}
          <CapabilityMarquee />
        </div>

        {/* Sleek Pure-White How It Works + Safe For People & Agents + Live On-Chain Proof */}
        <BentoShowcase />
      </main>

      <footer className="border-t border-[#f1f3f6] bg-white py-9">
        <div className="mx-auto max-w-[1220px] px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#525d6d]">
          <div className="flex items-center gap-2.5">
            <TekPayMark className="h-6 w-6 shrink-0" />
            <span>
              <strong className="font-bold text-[#0d1117]">TekPay</strong> · Team{' '}
              <strong className="font-semibold text-[#0d1117]">Tekfir</strong> (
              <code className="font-mono">HARBOR-S-TEKFIR</code>) · Meta Earth Hackathon 2026
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-5 font-medium">
            <Link href="/shop" className="hover:text-[#0d1117]">
              My Shop
            </Link>
            <Link href="/till" className="hover:text-[#0d1117]">
              QR Till
            </Link>
            <Link href="/demo-shop" className="hover:text-[#0d1117]">
              Demo Shop
            </Link>
            <Link href="/proof" className="hover:text-[#0d1117]">
              Proof of payment
            </Link>
            <a
              href="https://x.com/useTekPay"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#0d1117]"
            >
              X (@useTekPay)
            </a>
            <a
              href="https://github.com/dimka90/tekpay"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#0d1117]"
            >
              GitHub
            </a>
            <a
              href="https://explorer.mec.me"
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
