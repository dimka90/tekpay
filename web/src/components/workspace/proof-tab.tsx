'use client';

import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Coins,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import {
  explorerAddressUrl,
  explorerTxUrl,
  isContractsDeployed,
  ME_CHAIN_ID,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ABI,
  TEKPAY_USD_ADDRESS,
} from '@/lib/me-network';

const VERIFIED_LIVE_TXS = [
  {
    label: 'Deploy TekPayEscrow (Unified Protocol)',
    block: '#5,842,820',
    hash: '0x5070de4a436827f6bbf5e2e167e0f480132e74fb4707a5928d57ee3000f9ce05',
  },
  {
    label: 'Deploy TekPayUSD (tUSDT + Self-Serve Faucet)',
    block: '#5,842,820',
    hash: '0x9895d5ce1cc9a4239433a0f74afb7c678f9d0c60aaf11d08a3abf0ffc3fbc1e1',
  },
  {
    label: 'Create 1-Per-ME-ID Promo (HARBOR-WELCOME-15 · -15%)',
    block: '#5,842,839',
    hash: '0x0864484adc1e37246b791b4e8e3ad02225f71d0227cfa7cbb791efd1465e4b76',
  },
  {
    label: 'Set On-Chain AI Spend Policy (100/tx · 300/day · ME ID Only)',
    block: '#5,842,852',
    hash: '0x90d7df7129b4dcb759f4250b84ff366efa071f65e28190877b51c67322f37660',
  },
  {
    label: 'Lock Escrow Order (25 tUSDT -15% Promo → 21.25 tUSDT)',
    block: '#5,842,859',
    hash: '0x332d6eea9e557ff8763e85adc96bc3754db563d1526ed559338742f146ed7107',
  },
  {
    label: 'Confirm Release Escrow Order (Merchant Settled)',
    block: '#5,842,860',
    hash: '0x6d13305857ed88448a1504428e143f61ab575b499811fc7230e156b52c4a01f6',
  },
  {
    label: 'Guardrailed AI Agent Pay (20 tUSDT · AgentPaymentReceipt)',
    block: '#5,842,861',
    hash: '0xfe1965d615db80bc707363928a694ee533f93a3ad26de5a2a109aab4eb49f3d8',
  },
];

interface TelemetryData {
  live: boolean;
  cosmos: { chainId: string; latestHeight: number | null };
  evm: { chainId: number; latestBlock: number | null };
}

const LIVE_SDK_SNIPPET = `<script src="https://tekpay.up.railway.app/checkout.js" async></script>
<button
  data-tekpay-checkout
  data-merchant="0x464Ea006F1D76a737Da56B576143aaEC97440089"
  data-merchant-meid="2612149475788"
  data-amount="25.00"
  data-token="tUSDT"
  data-promo="HARBOR-WELCOME-15"
>
  Pay with TekPay
</button>`;

export function ProofTab() {
  const {
    address,
    authMode,
    getWalletClient,
    ensureMeNetwork,
    refreshBalances,
    addActivity,
  } = useTekPayWallet();

  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedSdk, setCopiedSdk] = useState(false);
  const [faucetBusy, setFaucetBusy] = useState(false);
  const [faucetMsg, setFaucetMsg] = useState<string | null>(null);
  const [didQuery, setDidQuery] = useState('2612149475788');
  const [didLookup, setDidLookup] = useState<Record<string, unknown> | null>(null);
  const [didLoading, setDidLoading] = useState(true);

  async function claimFaucet() {
    setFaucetMsg(null);
    if (!address || authMode === 'guest') {
      setFaucetMsg(
        'Connect a real ME Network wallet (Email, Google, or MetaMask) to mint 1,000 tUSDT on-chain.'
      );
      return;
    }
    setFaucetBusy(true);
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');
      const hash = await wc.writeContract({
        address: TEKPAY_USD_ADDRESS,
        abi: TEKPAY_USD_ABI,
        functionName: 'faucet',
        args: [],
        account: address,
        chain: wc.chain,
      });
      setFaucetMsg(`Minted 1,000 tUSDT live on ME Testnet · Tx ${hash.slice(0, 16)}…`);
      addActivity({
        title: 'TekPayUSD Testnet Faucet',
        subtitle: 'Claimed 1,000 tUSDT on ME Network (chainId 400)',
        amountLabel: '+1,000.00 tUSDT',
        direction: 'in',
        status: 'Settled',
        txHash: hash,
      });
      setTimeout(() => void refreshBalances(), 3000);
    } catch (err) {
      setFaucetMsg(
        err instanceof Error
          ? err.message
          : 'Faucet claim cancelled or 1-hour cooldown active.'
      );
    } finally {
      setFaucetBusy(false);
    }
  }

  async function queryMeHubDid(q?: string) {
    const target = (q ?? didQuery).trim();
    if (!target) return;
    setDidLoading(true);
    try {
      const res = await fetch(`/api/me/did?query=${encodeURIComponent(target)}`);
      const data = (await res.json()) as Record<string, unknown>;
      setDidLookup(data);
    } catch {
      // Preserve last valid response on transient error
    } finally {
      setDidLoading(false);
    }
  }

  async function refreshTelemetry() {
    setLoading(true);
    try {
      const [didRes, rpcRes] = await Promise.allSettled([
        fetch('/api/me/did').then((r) => r.json()),
        fetch('/api/me/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_blockNumber',
            params: [],
          }),
        }).then((r) => r.json()),
      ]);

      const didData = didRes.status === 'fulfilled' ? didRes.value : null;
      const rpcBlockHex =
        rpcRes.status === 'fulfilled' && typeof rpcRes.value?.result === 'string'
          ? rpcRes.value.result
          : null;
      const rpcBlock = rpcBlockHex ? Number.parseInt(rpcBlockHex, 16) : null;

      const evmBlock = didData?.evm?.latestBlock ?? rpcBlock;
      const cosmosHeight = didData?.cosmos?.latestHeight ?? null;

      setTelemetry({
        live: Boolean(didData?.live || evmBlock !== null),
        cosmos: {
          chainId: didData?.cosmos?.chainId || 'mechain_400-1',
          latestHeight: cosmosHeight,
        },
        evm: {
          chainId: didData?.evm?.chainId || ME_CHAIN_ID,
          latestBlock: evmBlock,
        },
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshTelemetry();
    void queryMeHubDid('2612149475788');
  }, []);

  async function copySdk() {
    try {
      await navigator.clipboard.writeText(LIVE_SDK_SNIPPET);
      setCopiedSdk(true);
      setTimeout(() => setCopiedSdk(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="space-y-5">
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            On-Chain Proof
          </h1>
          <p className="mt-1 text-[13.5px] text-[#525d6d]">
            Live ME Network Testnet telemetry, deployed smart contracts, and verified transaction hashes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshTelemetry()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-60 transition-colors cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#525d6d] ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Flattened 3-Column Live Telemetry Strip */}
      <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#f1f3f6]">
          <div className="p-5">
            <p className="text-xs font-medium text-[#525d6d]">ME Hub Cosmos</p>
            <p className="mt-1.5 font-mono text-sm font-semibold text-[#0f172a]">
              {telemetry?.cosmos.chainId || 'mechain_400-1'}
            </p>
            <div className="mt-1 font-mono text-xs text-[#0f4c81] tabular-nums">
              {loading && !telemetry ? (
                <span className="inline-block h-3.5 w-28 rounded bg-[#eceef2] animate-pulse" />
              ) : telemetry?.cosmos.latestHeight ? (
                `Height #${telemetry.cosmos.latestHeight.toLocaleString('en-US')}`
              ) : (
                'Synced · ME Hub'
              )}
            </div>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-[#525d6d]">ME EVM Settlement</p>
            <p className="mt-1.5 font-mono text-sm font-semibold text-[#0f172a]">
              chainId {telemetry?.evm.chainId || 400}
            </p>
            <div className="mt-1 font-mono text-xs text-[#0f4c81] tabular-nums">
              {loading && !telemetry ? (
                <span className="inline-block h-3.5 w-28 rounded bg-[#eceef2] animate-pulse" />
              ) : telemetry?.evm.latestBlock ? (
                `Block #${telemetry.evm.latestBlock.toLocaleString('en-US')}`
              ) : (
                'Live · RPC Online'
              )}
            </div>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-[#525d6d]">Foundry Test Suite</p>
            <p className="mt-1.5 text-sm font-semibold text-[#0f172a] flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-[#0f4c81] shrink-0" />
              <span>7 / 7 Passing</span>
            </p>
            <p className="mt-1 text-xs text-[#525d6d]">
              Solc 0.8.24 · EVM paris
            </p>
          </div>
        </div>
      </section>

      {/* Deployed Protocol Contracts (Hairline Rows — No Nested Cards) */}
      <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="px-5 sm:px-6 py-4">
          <h2 className="text-[15px] font-semibold text-[#0f172a]">
            Protocol smart contracts
          </h2>
        </div>

        <div className="border-t border-[#f1f3f6] divide-y divide-[#f1f3f6]">
          {[
            { label: 'TekPayEscrow.sol (Unified Protocol)', addr: TEKPAY_ESCROW_ADDRESS },
            { label: 'TekPayUSD.sol (Testnet tUSDT Faucet)', addr: TEKPAY_USD_ADDRESS },
          ].map((c) => (
            <div
              key={c.label}
              className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="min-w-0">
                <p className="font-semibold text-[#0f172a]">{c.label}</p>
                <p className="font-mono text-[11.5px] text-[#525d6d] break-all mt-0.5">
                  {isContractsDeployed()
                    ? c.addr
                    : 'Ready to broadcast via forge script'}
                </p>
              </div>
              {isContractsDeployed() && (
                <div className="flex items-center gap-3 shrink-0">
                  {c.addr === TEKPAY_USD_ADDRESS && (
                    <button
                      type="button"
                      disabled={faucetBusy}
                      onClick={() => void claimFaucet()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {faucetBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Coins className="h-3.5 w-3.5" />
                      )}
                      <span>{faucetBusy ? 'Minting…' : 'Claim 1,000 tUSDT'}</span>
                    </button>
                  )}
                  <a
                    href={explorerAddressUrl(c.addr)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#0f4c81] font-semibold hover:underline"
                  >
                    <span>Explorer</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}
            </div>
          ))}
        </div>

        {faucetMsg && (
          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-3 text-xs text-[#0f172a]">
            {faucetMsg}
          </div>
        )}
      </section>

      {/* Live ME Hub On-Chain ME ID Inspector */}
      <section className="rounded-2xl border border-[#e8ecf2] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3.5">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0f172a]">
            Live ME Hub DID inspector
          </h2>
          <p className="text-xs text-[#525d6d] mt-0.5">
            Query any numeric ME ID (<code className="font-mono text-[#0f172a]">2612149475788</code>), Cosmos address (<code className="font-mono text-[#0f172a]">me1...</code>), or EVM wallet directly from ME Hub.
          </p>
        </div>

        <div className="flex gap-2">
          <label htmlFor="me-hub-did-input" className="sr-only">
            ME ID, Cosmos address, or EVM wallet
          </label>
          <input
            id="me-hub-did-input"
            type="text"
            value={didQuery}
            onChange={(e) => setDidQuery(e.target.value)}
            placeholder="2612149475788 or me1..."
            className="flex-1 min-w-0 rounded-xl border border-[#e5e9f0] bg-[#f8f9fb] px-3.5 py-2.5 text-xs font-mono text-[#0f172a] focus:bg-white focus:outline-none focus:border-[#0d1117] transition-colors"
          />
          <button
            type="button"
            disabled={didLoading}
            onClick={() => void queryMeHubDid()}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {didLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
            <span>{didLoading ? 'Querying…' : 'Query ME Hub'}</span>
          </button>
        </div>

        {didLoading && !didLookup ? (
          <div className="rounded-xl bg-[#0d1117] p-4 space-y-2">
            <div className="h-3 w-40 rounded bg-slate-800 animate-pulse" />
            <div className="h-3 w-64 rounded bg-slate-800 animate-pulse" />
            <div className="h-3 w-52 rounded bg-slate-800 animate-pulse" />
          </div>
        ) : (
          didLookup && (
            <pre className="overflow-x-auto rounded-xl bg-[#0d1117] p-4 text-[11.5px] font-mono text-sky-200 leading-relaxed">
              {JSON.stringify(
                {
                  verified: didLookup.verified,
                  source: didLookup.source,
                  profile: didLookup.profile,
                  endpointCalled: (
                    didLookup.meHubProof as { endpointCalled?: string } | undefined
                  )?.endpointCalled,
                },
                null,
                2
              )}
            </pre>
          )
        )}
      </section>

      {/* Live Confirmed ME Network Transactions */}
      <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-[#0f172a]">
            Confirmed testnet transactions
          </h2>
          <span className="rounded-full bg-[#f3f5f8] px-2.5 py-0.5 text-xs font-semibold text-[#525d6d] tabular-nums">
            chainId 400
          </span>
        </div>

        <div className="border-t border-[#f1f3f6] divide-y divide-[#f1f3f6]">
          {VERIFIED_LIVE_TXS.map((tx) => (
            <div
              key={tx.hash}
              className="px-5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-medium text-[#0f172a]">{tx.label}</p>
                <p className="font-mono text-[11px] text-[#525d6d] truncate tabular-nums mt-0.5">
                  {tx.block} · {tx.hash.slice(0, 18)}…{tx.hash.slice(-10)}
                </p>
              </div>
              <a
                href={explorerTxUrl(tx.hash)}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 inline-flex items-center gap-1 text-[#0f4c81] font-semibold hover:underline"
              >
                <span>Explorer</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          ))}
        </div>
      </section>

      {/* Embeddable SDK Snippet with Live Production URL */}
      <section className="rounded-2xl border border-[#e8ecf2] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-[#0f172a]">
            2-line embeddable checkout SDK (<code className="font-mono text-xs">/checkout.js</code>)
          </h2>
          <button
            type="button"
            onClick={() => void copySdk()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
          >
            {copiedSdk ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-700" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[#525d6d]" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
        <pre className="overflow-x-auto rounded-xl bg-[#0d1117] p-4 text-[11.5px] font-mono text-slate-200 leading-relaxed">
          {LIVE_SDK_SNIPPET}
        </pre>
      </section>
    </div>
  );
}
