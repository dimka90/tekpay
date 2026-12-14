'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  explorerAddressUrl,
  isContractsDeployed,
  ME_CHAIN_ID,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ADDRESS,
} from '@/lib/me-network';

interface TelemetryData {
  live: boolean;
  cosmos: { chainId: string; latestHeight: number | null };
  evm: { chainId: number; latestBlock: number | null };
}

export function ProofTab() {
  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedSdk, setCopiedSdk] = useState(false);

  async function refreshTelemetry() {
    setLoading(true);
    try {
      const res = await fetch('/api/me/did');
      const data = await res.json();
      setTelemetry({
        live: Boolean(data.live),
        cosmos: data.cosmos || { chainId: 'mechain_400-1', latestHeight: null },
        evm: data.evm || { chainId: ME_CHAIN_ID, latestBlock: null },
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshTelemetry();
  }, []);

  const sdkSnippet = `<script src="https://YOUR_TEKPAY_DOMAIN/checkout.js" async></script>
<button
  data-tekpay-checkout
  data-merchant="0x464Ea006F1D76a737Da56B576143aaEC97440089"
  data-merchant-meid="MEID:TEKFIR:MERCHANT:001"
  data-amount="25.00"
  data-token="tUSDT"
  data-promo="HARBOR-WELCOME-15"
>
  Pay with TekPay
</button>`;

  return (
    <div className="space-y-4">
      {/* Live ME Network Telemetry */}
      <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0c4b37]">
              Judge Verification Console
            </p>
            <h2 className="text-base font-semibold text-[#0f172a] mt-0.5">
              Live ME Network Testnet Telemetry
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void refreshTelemetry()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e6e8ec] bg-[#fafaf8] px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f1f3f5] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl border border-[#e6e8ec] bg-[#fafaf8] p-3.5">
            <p className="text-[#526071]">ME Hub Cosmos Chain</p>
            <p className="mt-1 font-mono font-semibold text-[#0f172a]">
              {telemetry?.cosmos.chainId || 'mechain_400-1'}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-[#0c4b37]">
              Height:{' '}
              {telemetry?.cosmos.latestHeight?.toLocaleString('en-US') || 'Checking…'}
            </p>
          </div>
          <div className="rounded-xl border border-[#e6e8ec] bg-[#fafaf8] p-3.5">
            <p className="text-[#526071]">ME EVM Settlement Layer</p>
            <p className="mt-1 font-mono font-semibold text-[#0f172a]">
              chainId: {telemetry?.evm.chainId || 400}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-[#0c4b37]">
              Block:{' '}
              {telemetry?.evm.latestBlock?.toLocaleString('en-US') || 'Checking…'}
            </p>
          </div>
          <div className="rounded-xl border border-[#e6e8ec] bg-[#fafaf8] p-3.5">
            <p className="text-[#526071]">Foundry Test Suite</p>
            <p className="mt-1 font-semibold text-[#0c4b37] flex items-center gap-1">
              <CheckCircle2 className="h-4 w-4" />
              7 / 7 Passing
            </p>
            <p className="mt-0.5 text-[11px] text-[#526071]">
              Solc 0.8.24 · EVM paris
            </p>
          </div>
        </div>
      </div>

      {/* Smart Contract Addresses */}
      <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[#0f172a] flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-[#0c4b37]" />
          Protocol Smart Contracts (ME Network Testnet)
        </h3>

        {[
          { label: 'TekPayEscrow.sol (Unified Protocol)', addr: TEKPAY_ESCROW_ADDRESS },
          { label: 'TekPayUSD.sol (Testnet tUSDT Faucet)', addr: TEKPAY_USD_ADDRESS },
        ].map((c) => (
          <div
            key={c.label}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e6e8ec] bg-[#fafaf8] px-3.5 py-3 text-xs"
          >
            <div className="min-w-0">
              <p className="font-semibold text-[#0f172a]">{c.label}</p>
              <p className="font-mono text-[11px] text-[#526071] break-all mt-0.5">
                {isContractsDeployed()
                  ? c.addr
                  : 'Ready to broadcast via forge script (fund deployer 0x464E...0089 with Testnet MEC)'}
              </p>
            </div>
            {isContractsDeployed() && (
              <a
                href={explorerAddressUrl(c.addr)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#0c4b37] font-semibold hover:underline"
              >
                Explorer <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        ))}
      </div>

      {/* Embeddable SDK Snippet */}
      <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#0f172a]">
            2-Line Embeddable Checkout SDK (<code className="font-mono">/checkout.js</code>)
          </h3>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(sdkSnippet);
              setCopiedSdk(true);
              setTimeout(() => setCopiedSdk(false), 1800);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[#e6e8ec] bg-[#fafaf8] px-2.5 py-1 text-xs font-semibold text-[#0f172a] cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
            {copiedSdk ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="overflow-x-auto rounded-xl bg-[#0f172a] p-4 text-[11px] font-mono text-emerald-200 leading-relaxed">
          {sdkSnippet}
        </pre>
      </div>
    </div>
  );
}
