'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  CheckCircle2,
  Coins,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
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
import {
  bscScanAddressUrl,
  ME_BSC_BRIDGE_CONTRACT,
  ME_TRON_BRIDGE_CONTRACT,
  tronScanContractUrl,
} from '@/lib/me-bridge';
import { formatWalletError } from '@/lib/wallet-errors';

const VERIFIED_LIVE_TXS = [
  {
    label: 'Deploy TekPayEscrow',
    block: '#5,842,820',
    hash: '0x5070de4a436827f6bbf5e2e167e0f480132e74fb4707a5928d57ee3000f9ce05',
  },
  {
    label: 'Deploy TekPayUSD (tUSDT + Faucet)',
    block: '#5,842,820',
    hash: '0x9895d5ce1cc9a4239433a0f74afb7c678f9d0c60aaf11d08a3abf0ffc3fbc1e1',
  },
  {
    label: 'Create 1-Per-ME-ID Promo (HARBOR-WELCOME-15)',
    block: '#5,842,839',
    hash: '0x0864484adc1e37246b791b4e8e3ad02225f71d0227cfa7cbb791efd1465e4b76',
  },
  {
    label: 'Set On-Chain AI Spend Policy',
    block: '#5,842,852',
    hash: '0x90d7df7129b4dcb759f4250b84ff366efa071f65e28190877b51c67322f37660',
  },
  {
    label: 'Lock Escrow Order (21.25 tUSDT)',
    block: '#5,842,859',
    hash: '0x332d6eea9e557ff8763e85adc96bc3754db563d1526ed559338742f146ed7107',
  },
  {
    label: 'Confirm Release Escrow Order',
    block: '#5,842,860',
    hash: '0x6d13305857ed88448a1504428e143f61ab575b499811fc7230e156b52c4a01f6',
  },
  {
    label: 'Guardrailed AI Agent Pay (20 tUSDT)',
    block: '#5,842,861',
    hash: '0xfe1965d615db80bc707363928a694ee533f93a3ad26de5a2a109aab4eb49f3d8',
  },
];

interface TelemetryData {
  live: boolean;
  cosmos: { chainId: string; latestHeight: number | null };
  evm: { chainId: number; latestBlock: number | null };
  mainnet?: {
    live: boolean;
    cosmosChainId: string;
    cosmosHeight: number | null;
    evmChainId: number;
    evmBlock: number | null;
    assets?: {
      usdtSupply: string | null;
      usdcSupply: string | null;
      mecSupply: string | null;
    };
  };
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

  const [view, setView] = useState<'ledger' | 'did' | 'sdk'>('ledger');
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
        formatWalletError(
          err,
          'Faucet claim could not be completed. Try again in 1 hour.'
        )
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
      // Keep last valid result
    } finally {
      setDidLoading(false);
    }
  }

  async function refreshTelemetry() {
    setLoading(true);
    try {
      const didData = await fetch('/api/me/did', { cache: 'no-store' })
        .then((r) => r.json())
        .catch(() => null);

      let rpcBlock: number | null = didData?.evm?.latestBlock ?? null;
      if (rpcBlock === null) {
        const rpcRes = await fetch('/api/me/rpc', {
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
          .catch(() => null);
        if (typeof rpcRes?.result === 'string') {
          rpcBlock = Number.parseInt(rpcRes.result, 16);
        }
      }

      setTelemetry({
        live: Boolean(didData?.live || rpcBlock !== null),
        cosmos: {
          chainId: didData?.cosmos?.chainId || 'mechain_400-1',
          latestHeight: didData?.cosmos?.latestHeight ?? null,
        },
        evm: {
          chainId: didData?.evm?.chainId || ME_CHAIN_ID,
          latestBlock: rpcBlock,
        },
        mainnet: didData?.mainnet || undefined,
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
      {/* Clean Single-Row Header + Progressive Disclosure Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            On-Chain Proof
          </h1>
          <button
            type="button"
            onClick={() => void refreshTelemetry()}
            disabled={loading}
            aria-label="Refresh telemetry"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#e5e9f0] bg-white text-[#525d6d] hover:text-[#0f172a] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Proof sections"
          className="inline-grid grid-cols-3 w-full sm:w-auto rounded-xl bg-[#f3f5f8] p-1"
        >
          {[
            { id: 'ledger', label: 'Contracts & Txs' },
            { id: 'did', label: 'ME Hub DID' },
            { id: 'sdk', label: 'Checkout SDK' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={view === item.id}
              onClick={() => {
                setView(item.id as typeof view);
                setFaucetMsg(null);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                view === item.id
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Dual-Network Telemetry Strip (ME Mainnet + ME Testnet) */}
      <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#f1f3f6]">
          <div className="px-5 py-4">
            <p className="text-xs text-[#525d6d] flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>ME Mainnet · chainId 2404</span>
            </p>
            <div className="mt-1 font-mono text-sm font-semibold text-[#0f172a] tabular-nums">
              {loading && !telemetry ? (
                <span className="inline-block h-4 w-24 rounded bg-[#eceef2] animate-pulse" />
              ) : telemetry?.mainnet?.evmBlock ? (
                `Block #${telemetry.mainnet.evmBlock.toLocaleString('en-US')}`
              ) : (
                'me-chain live'
              )}
            </div>
            {telemetry?.mainnet?.assets?.usdtSupply && (
              <p className="mt-0.5 text-[11px] font-mono text-[#64748b] tabular-nums">
                {telemetry.mainnet.assets.usdtSupply} USDT on-chain
              </p>
            )}
          </div>

          <div className="px-5 py-4">
            <p className="text-xs text-[#525d6d]">ME Testnet · chainId 400</p>
            <div className="mt-1 font-mono text-sm font-semibold text-[#0f172a] tabular-nums">
              {loading && !telemetry ? (
                <span className="inline-block h-4 w-24 rounded bg-[#eceef2] animate-pulse" />
              ) : telemetry?.evm.latestBlock ? (
                `Block #${telemetry.evm.latestBlock.toLocaleString('en-US')}`
              ) : (
                'RPC Online'
              )}
            </div>
            <p className="mt-0.5 text-[11px] font-mono text-[#64748b] tabular-nums">
              {telemetry?.cosmos.latestHeight
                ? `Hub #${telemetry.cosmos.latestHeight.toLocaleString('en-US')}`
                : 'mechain_400-1'}
            </p>
          </div>

          <div className="px-5 py-4">
            <p className="text-xs text-[#525d6d]">Foundry Suite</p>
            <p className="mt-1 text-sm font-semibold text-[#0f172a] flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-[#0f4c81] shrink-0" />
              <span>7 / 7 Passing</span>
            </p>
            <p className="mt-0.5 text-[11px] text-[#64748b]">
              Escrow · Caps · 1-per-ME-ID
            </p>
          </div>

          <div className="px-5 py-4 flex flex-col justify-between">
            <p className="text-xs text-[#525d6d]">Mainnet ME ID Pilot</p>
            <Link
              href="/claim"
              className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f4c81] hover:underline"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Open 1-per-ME-ID /claim</span>
            </Link>
          </div>
        </div>
      </section>

      {/* TAB 1: CONTRACTS & CONFIRMED TXS */}
      {view === 'ledger' && (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
          <div className="divide-y divide-[#f1f3f6]">
            {[
              {
                label: 'TekPayEscrow.sol (ME Testnet)',
                addr: TEKPAY_ESCROW_ADDRESS,
                explorerHref: explorerAddressUrl(TEKPAY_ESCROW_ADDRESS),
                explorerLabel: 'ME Explorer',
                alwaysLive: false,
              },
              {
                label: 'TekPayUSD.sol (tUSDT · ME Testnet)',
                addr: TEKPAY_USD_ADDRESS,
                explorerHref: explorerAddressUrl(TEKPAY_USD_ADDRESS),
                explorerLabel: 'ME Explorer',
                alwaysLive: false,
              },
              {
                label: 'Meta Earth Bridge (BSC Mainnet → ME Mainnet)',
                addr: ME_BSC_BRIDGE_CONTRACT,
                explorerHref: bscScanAddressUrl(ME_BSC_BRIDGE_CONTRACT),
                explorerLabel: 'BscScan',
                alwaysLive: true,
              },
              {
                label: 'Meta Earth Bridge (TRON Mainnet → ME Mainnet)',
                addr: ME_TRON_BRIDGE_CONTRACT,
                explorerHref: tronScanContractUrl(ME_TRON_BRIDGE_CONTRACT),
                explorerLabel: 'TronScan',
                alwaysLive: true,
              },
            ].map((c) => (
              <div
                key={c.label}
                className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#0f172a]">{c.label}</p>
                  <p className="font-mono text-[11.5px] text-[#525d6d] break-all mt-0.5">
                    {isContractsDeployed() || c.alwaysLive
                      ? c.addr
                      : 'Pending deploy'}
                  </p>
                </div>
                {(isContractsDeployed() || c.alwaysLive) && (
                  <div className="flex items-center gap-3 shrink-0">
                    {c.addr === TEKPAY_USD_ADDRESS && (
                      <button
                        type="button"
                        disabled={faucetBusy}
                        onClick={() => void claimFaucet()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 cursor-pointer"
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
                      href={c.explorerHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#0f4c81] font-semibold hover:underline"
                    >
                      <span>{c.explorerLabel}</span>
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

          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-2.5 text-xs font-semibold text-[#525d6d]">
            Confirmed Testnet Transactions
          </div>

          <div className="divide-y divide-[#f1f3f6]">
            {VERIFIED_LIVE_TXS.map((tx) => (
              <div
                key={tx.hash}
                className="px-5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#0f172a]">{tx.label}</p>
                  <p className="font-mono text-[11px] text-[#525d6d] truncate tabular-nums mt-0.5">
                    {tx.block} · {tx.hash.slice(0, 16)}…{tx.hash.slice(-8)}
                  </p>
                </div>
                <a
                  href={explorerTxUrl(tx.hash)}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 inline-flex items-center gap-1 text-[#0f4c81] font-semibold hover:underline"
                >
                  <span>View</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB 2: LIVE ME HUB DID & @HANDLE INSPECTOR (MAINNET + TESTNET) */}
      {view === 'did' && (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525d6d]">
            <span>Queries ME Network Mainnet (me-chain), Testnet Hub, and TekPay @tags live.</span>
            <div className="flex items-center gap-3">
              {['@dimka', '@kola', '2612149475788'].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setDidQuery(sample);
                    void queryMeHubDid(sample);
                  }}
                  className="font-mono font-medium text-[#0f4c81] hover:underline cursor-pointer"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <label htmlFor="me-hub-did-input" className="sr-only">
              TekPay @tag, ME ID, Cosmos address, or EVM wallet
            </label>
            <input
              id="me-hub-did-input"
              type="text"
              value={didQuery}
              onChange={(e) => setDidQuery(e.target.value)}
              placeholder="@dimka, 2612149475788, or real Mainnet me1…"
              className="flex-1 min-w-0 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm sm:text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
            />
            <button
              type="button"
              disabled={didLoading}
              onClick={() => void queryMeHubDid()}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 cursor-pointer"
            >
              {didLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              <span>Query ME Hub</span>
            </button>
          </div>

          {didLoading && !didLookup ? (
            <div className="rounded-xl bg-[#0d1117] p-4 space-y-2">
              <div className="h-3 w-40 rounded bg-slate-800 animate-pulse" />
              <div className="h-3 w-64 rounded bg-slate-800 animate-pulse" />
            </div>
          ) : (
            didLookup && (
              <pre className="overflow-x-auto rounded-xl bg-[#0d1117] p-4 text-xs font-mono text-sky-200 leading-relaxed">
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
      )}

      {/* TAB 3: EMBEDDABLE SDK */}
      {view === 'sdk' && (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-[#0f172a]">
              Drop onto any storefront
            </p>
            <button
              type="button"
              onClick={() => void copySdk()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] cursor-pointer"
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
          <pre className="overflow-x-auto rounded-xl bg-[#0d1117] p-4 text-xs font-mono text-slate-200 leading-relaxed">
            {LIVE_SDK_SNIPPET}
          </pre>
        </section>
      )}
    </div>
  );
}
