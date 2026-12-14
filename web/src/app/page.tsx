import Link from 'next/link';
import {
  ArrowRight,
  Bot,
  Building2,
  CheckCircle2,
  Code2,
  QrCode,
  ShieldCheck,
  Split,
} from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { LiveGuardPreview } from '@/components/live-guard-preview';
import { ME_SERVER_EVM_RPC, ME_SERVER_HUB_REST } from '@/lib/me-network';

async function fetchLiveChainStatus() {
  try {
    const [evmRes, hubRes] = await Promise.allSettled([
      fetch(ME_SERVER_EVM_RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_blockNumber',
          params: [],
        }),
        signal: AbortSignal.timeout(3500),
        cache: 'no-store',
      }).then((r) => r.json()),
      fetch(`${ME_SERVER_HUB_REST}/cosmos/base/tendermint/v1beta1/blocks/latest`, {
        signal: AbortSignal.timeout(3500),
        cache: 'no-store',
      }).then((r) => r.json()),
    ]);

    const evmBlock =
      evmRes.status === 'fulfilled' && evmRes.value?.result
        ? Number.parseInt(evmRes.value.result, 16)
        : null;
    const cosmosHeight =
      hubRes.status === 'fulfilled' && hubRes.value?.block?.header?.height
        ? Number(hubRes.value.block.header.height)
        : null;
    return { evmBlock, cosmosHeight };
  } catch {
    return { evmBlock: null, cosmosHeight: null };
  }
}

const CAPABILITIES = [
  {
    icon: ShieldCheck,
    title: 'ME ID Confirmation & Escrow',
    body: 'Verify every merchant against ME Hub DID before locking MEC or tUSDT into TekPayEscrow with automatic expiry refunds.',
  },
  {
    icon: Building2,
    title: '2-Way Nigerian Bank Bridge',
    body: 'Live directory of 300+ Nigerian banks, 10-digit NUBAN account verification, live FX quotes, and escrow-backed settlement.',
  },
  {
    icon: Split,
    title: 'Split Bills & 1-Per-ME-ID Promos',
    body: 'All-or-nothing group bill escrow plus Sybil-proof merchant discounts keyed to verified ME IDs instead of throwaway wallets.',
  },
  {
    icon: Bot,
    title: 'Guardrailed AI Payments',
    body: 'Propose-only AI assistant with 5-layer scam screening backed by hard on-chain per-tx, 24h daily, and verified-payee caps.',
  },
];

export default async function HomePage() {
  const chain = await fetchLiveChainStatus();

  return (
    <div className="min-h-screen flex flex-col bg-[#fafaf8]">
      <SiteNav />

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-10 pb-14 sm:pt-16 sm:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-7">
              <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-[#c5e4d7] bg-[#edf7f3] px-3 py-1 text-xs font-medium text-[#0c4b37]">
                <span className="h-2 w-2 rounded-full bg-[#0c4b37]" />
                <span>Live on ME Network Testnet (chainId: 400)</span>
                {chain.evmBlock && (
                  <span className="font-mono text-[#0c4b37]/80">
                    · Block #{chain.evmBlock.toLocaleString('en-US')}
                  </span>
                )}
              </div>

              <h1 className="mt-5 text-3xl sm:text-5xl font-semibold tracking-tight text-[#0f172a] leading-[1.12]">
                ME ID–verified payments, checkout &amp; AI escrow on Meta Earth.
              </h1>

              <p className="mt-4 text-base sm:text-lg text-[#526071] leading-relaxed max-w-xl">
                Pay verified merchants in <strong className="font-semibold text-[#0f172a]">MEC</strong> or{' '}
                <strong className="font-semibold text-[#0f172a]">tUSDT</strong>, split group bills,
                cap AI agent spending on-chain, and bridge to Nigerian bank accounts without P2P scam risk.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  href="/app"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0c4b37] px-5 py-3 text-sm font-semibold text-white hover:bg-[#083828] transition-colors"
                >
                  Open TekPay App
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/demo-shop"
                  className="inline-flex items-center gap-2 rounded-xl border border-[#e6e8ec] bg-white px-5 py-3 text-sm font-semibold text-[#0f172a] hover:bg-[#f4f5f7] transition-colors"
                >
                  <Code2 className="h-4 w-4 text-[#0c4b37]" />
                  Try Demo Store
                </Link>
                <Link
                  href="/till"
                  className="inline-flex items-center gap-2 rounded-xl border border-[#e6e8ec] bg-white px-4 py-3 text-sm font-semibold text-[#0f172a] hover:bg-[#f4f5f7] transition-colors"
                >
                  <QrCode className="h-4 w-4 text-[#0c4b37]" />
                  QR Till
                </Link>
              </div>

              {/* Crisp Proof Strip */}
              <div className="mt-8 grid grid-cols-2 sm:grid-cols-3 gap-3 max-w-xl">
                <div className="rounded-xl border border-[#e6e8ec] bg-white p-3.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#526071]">
                    EVM + Cosmos
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[#0f172a] font-mono">
                    {chain.cosmosHeight
                      ? `ME #${chain.cosmosHeight.toLocaleString('en-US')}`
                      : 'mechain_400-1'}
                  </p>
                </div>
                <div className="rounded-xl border border-[#e6e8ec] bg-white p-3.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#526071]">
                    Bank Corridor #1
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[#0f172a]">
                    300+ NG Banks
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1 rounded-xl border border-[#e6e8ec] bg-white p-3.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#526071]">
                    Merchant SDK
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[#0f172a]">
                    2-Line Embed
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <LiveGuardPreview />
            </div>
          </div>
        </section>

        {/* Core Pillars */}
        <section className="border-t border-[#e6e8ec] bg-white py-14 sm:py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#0c4b37]">
                  Unified Protocol · TekPayEscrow.sol
                </p>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#0f172a]">
                  Built natively for Meta Earth consumers and merchants
                </h2>
              </div>
              <Link
                href="/app?tab=proof"
                className="text-sm font-medium text-[#0c4b37] hover:underline inline-flex items-center gap-1"
              >
                Inspect smart contract proofs <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {CAPABILITIES.map((cap) => {
                const Icon = cap.icon;
                return (
                  <div
                    key={cap.title}
                    className="rounded-2xl border border-[#e6e8ec] bg-[#fafaf8] p-5"
                  >
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white border border-[#e6e8ec] text-[#0c4b37]">
                      <Icon className="h-4 w-4" />
                    </span>
                    <h3 className="mt-3.5 text-sm font-semibold text-[#0f172a]">
                      {cap.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#526071]">
                      {cap.body}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* 2-line Merchant Embed Preview */}
            <div className="mt-8 rounded-2xl border border-[#e6e8ec] bg-[#0f172a] p-5 sm:p-6 text-white">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Zero-dependency Merchant Checkout SDK
                  </span>
                  <h3 className="mt-1 text-base font-semibold">
                    Drop TekPay onto any storefront in 2 lines of HTML
                  </h3>
                </div>
                <Link
                  href="/demo-shop"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-slate-100"
                >
                  See live Demo Shop <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <pre className="mt-4 overflow-x-auto rounded-xl bg-slate-950/70 border border-slate-800 p-4 text-xs font-mono text-emerald-200 leading-relaxed">
{`<script src="/checkout.js" async></script>
<button data-tekpay-checkout data-merchant="0x464E...0089" data-amount="25.00" data-token="tUSDT" data-promo="HARBOR-WELCOME-15">
  Pay with TekPay
</button>`}
              </pre>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#e6e8ec] bg-[#fafaf8] py-8">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-[#526071]">
          <p>
            <strong className="font-semibold text-[#0f172a]">TekPay</strong> · Team{' '}
            <strong className="font-semibold text-[#0f172a]">Tekfir</strong> (
            <code className="font-mono">HARBOR-S-TEKFIR</code>) · Meta Earth Hackathon 2026: HARBOR
          </p>
          <div className="flex items-center gap-4">
            <a
              href="https://github.com/dimka90/tekpay"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#0f172a]"
            >
              GitHub Repo
            </a>
            <a
              href="https://www.explorer-testnet.me"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#0f172a]"
            >
              ME Testnet Explorer
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
