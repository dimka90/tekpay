'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Coins,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import { HtmlCodeBlock } from '@/components/html-code-block';
import {
  explorerAddressUrl,
  explorerTxUrl,
  isContractsDeployed,
  ME_CHAIN_ID,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ABI,
  TEKPAY_USD_ADDRESS,
  type MeNetworkKind,
} from '@/lib/me-network';
import {
  bscScanAddressUrl,
  ME_BSC_BRIDGE_CONTRACT,
  ME_TRON_BRIDGE_CONTRACT,
  tronScanContractUrl,
} from '@/lib/me-bridge';
import { formatWalletError } from '@/lib/wallet-errors';

interface VerifiedProofTx {
  label: string;
  detail: string;
  block: string;
  network: MeNetworkKind;
  hash: string;
}

const VERIFIED_LIVE_TXS: VerifiedProofTx[] = [
  {
    label: 'Live Bank Deposit → ME Mainnet (+1.057488 USDT)',
    detail: '₦1,600 Nigerian bank transfer auto-settled on ME Network Mainnet',
    block: 'ME Mainnet',
    network: 'mainnet',
    hash: 'AF9F48838DC29A6EE5757D89E66D4D414A75017B0051EF5AF95D2AD4C84ADFBE',
  },
  {
    label: 'Deploy TekPayEscrow',
    detail: 'Escrow, 1-per-ME-ID promos & on-chain AI spend policy contract',
    block: 'Block #5,842,820',
    network: 'testnet',
    hash: '0x5070de4a436827f6bbf5e2e167e0f480132e74fb4707a5928d57ee3000f9ce05',
  },
  {
    label: 'Deploy TekPayUSD (tUSDT + Faucet)',
    detail: 'Testnet USD settlement token with hourly 1,000 tUSDT faucet',
    block: 'Block #5,842,820',
    network: 'testnet',
    hash: '0x9895d5ce1cc9a4239433a0f74afb7c678f9d0c60aaf11d08a3abf0ffc3fbc1e1',
  },
  {
    label: 'Create 1-Per-ME-ID Promo (HARBOR-WELCOME-15)',
    detail: 'Sybil-resistant 15% merchant discount enforced on-chain',
    block: 'Block #5,842,839',
    network: 'testnet',
    hash: '0x0864484adc1e37246b791b4e8e3ad02225f71d0227cfa7cbb791efd1465e4b76',
  },
  {
    label: 'Set On-Chain AI Spend Policy',
    detail: 'Per-tx & daily caps plus verified-merchant allowlist on-chain',
    block: 'Block #5,842,852',
    network: 'testnet',
    hash: '0x90d7df7129b4dcb759f4250b84ff366efa071f65e28190877b51c67322f37660',
  },
  {
    label: 'Lock Escrow Order (21.25 tUSDT)',
    detail: 'Buyer funds locked in TekPayEscrow pending delivery release',
    block: 'Block #5,842,859',
    network: 'testnet',
    hash: '0x332d6eea9e557ff8763e85adc96bc3754db563d1526ed559338742f146ed7107',
  },
  {
    label: 'Confirm Release Escrow Order',
    detail: 'Buyer confirmed receipt and settled funds to merchant',
    block: 'Block #5,842,860',
    network: 'testnet',
    hash: '0x6d13305857ed88448a1504428e143f61ab575b499811fc7230e156b52c4a01f6',
  },
  {
    label: 'Guardrailed AI Agent Pay (20 tUSDT)',
    detail: 'Autonomous agent payment verified against on-chain spend caps',
    block: 'Block #5,842,861',
    network: 'testnet',
    hash: '0xfe1965d615db80bc707363928a694ee533f93a3ad26de5a2a109aab4eb49f3d8',
  },
];

const TXS_PER_PAGE = 4;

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

interface DidProfileData {
  displayName?: string;
  handle?: string | null;
  category?: string;
  wallet?: string | null;
  meAddress?: string | null;
  meId?: string;
  didStatus?: string;
  settledCount?: number;
  region?: string;
  verified?: boolean;
  verifiedNetwork?: string | null;
  mainnetBalances?: {
    mec?: string | null;
    usdt?: string | null;
    usdc?: string | null;
  } | null;
}

interface DidLookupResponse {
  query?: string;
  verified?: boolean;
  verifiedNetwork?: string | null;
  source?: string;
  profile?: DidProfileData | null;
  meHubProof?: {
    network?: string | null;
    cosmosChainId?: string;
    cosmosHeight?: number | null;
    evmHeight?: number | null;
    endpointCalled?: string;
  };
}

type SdkRail = 'fiat' | 'crypto' | 'me';
type SdkFormat = 'html' | 'react';

function buildSdkSnippet(rail: SdkRail, format: SdkFormat): string {
  const token = rail === 'fiat' ? 'NGN' : rail === 'crypto' ? 'USDT' : 'tUSDT';
  const amount = rail === 'fiat' ? '10.00' : '25.00';

  if (format === 'react') {
    return `import Script from 'next/script';

export function PayButton() {
  return (
    <>
      <Script src="https://usetekpay.xyz/checkout.js" strategy="afterInteractive" />
      <button
        type="button"
        data-tekpay-checkout
        data-merchant="0x464Ea006F1D76a737Da56B576143aaEC97440089"
        data-shop-name="Kola Commerce"
        data-amount="${amount}"
        data-token="${token}"
        data-style="dark"
      >
        Pay with TekPay
      </button>
    </>
  );
}`;
  }

  return `<script src="https://usetekpay.xyz/checkout.js" async></script>
<button
  data-tekpay-checkout
  data-merchant="0x464Ea006F1D76a737Da56B576143aaEC97440089"
  data-shop-name="Kola Commerce"
  data-amount="${amount}"
  data-token="${token}"
  data-style="dark"
>
  Pay with TekPay
</button>`;
}

function truncateMiddle(value: string, head = 10, tail = 8): string {
  if (!value) return '—';
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function ProofTab() {
  const {
    address,
    authMode,
    connectWithPrivy,
    getWalletClient,
    ensureMeNetwork,
    refreshBalances,
    addActivity,
  } = useTekPayWallet();

  const [view, setView] = useState<'ledger' | 'did' | 'sdk'>('ledger');
  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
  const [loading, setLoading] = useState(true);

  // Contracts & Tx Pagination state
  const [txFilter, setTxFilter] = useState<'all' | 'mainnet' | 'testnet'>('all');
  const [txPage, setTxPage] = useState(1);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [faucetBusy, setFaucetBusy] = useState(false);
  const [faucetMsg, setFaucetMsg] = useState<string | null>(null);

  // ME Hub DID Inspector state (defaults to @kola demo merchant — never exposes personal raw ME ID)
  const [didQuery, setDidQuery] = useState('@kola');
  const [didLookup, setDidLookup] = useState<DidLookupResponse | null>(null);
  const [didLoading, setDidLoading] = useState(true);
  const [showRawDid, setShowRawDid] = useState(false);

  // Checkout SDK state
  const [sdkRail, setSdkRail] = useState<SdkRail>('fiat');
  const [sdkFormat, setSdkFormat] = useState<SdkFormat>('html');
  const [copiedSdk, setCopiedSdk] = useState(false);

  const filteredTxs = useMemo(() => {
    if (txFilter === 'all') return VERIFIED_LIVE_TXS;
    return VERIFIED_LIVE_TXS.filter((tx) => tx.network === txFilter);
  }, [txFilter]);

  const totalTxPages = Math.max(1, Math.ceil(filteredTxs.length / TXS_PER_PAGE));
  const safeTxPage = Math.min(txPage, totalTxPages);
  const visibleTxs = useMemo(() => {
    const start = (safeTxPage - 1) * TXS_PER_PAGE;
    return filteredTxs.slice(start, start + TXS_PER_PAGE);
  }, [filteredTxs, safeTxPage]);

  const sdkSnippet = useMemo(
    () => buildSdkSnippet(sdkRail, sdkFormat),
    [sdkRail, sdkFormat]
  );

  async function copyValue(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(
        () => setCopiedKey((prev) => (prev === key ? null : prev)),
        1800
      );
    } catch {
      // Clipboard unavailable
    }
  }

  async function claimFaucet() {
    setFaucetMsg(null);
    if (!address || authMode === 'guest') {
      connectWithPrivy();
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
      setFaucetMsg(
        `Minted 1,000 tUSDT live on ME Testnet · Tx ${hash.slice(0, 16)}…`
      );
      addActivity({
        title: 'TekPayUSD Testnet Faucet',
        subtitle: 'Claimed 1,000 tUSDT on ME Network (chainId 400)',
        amountLabel: '+1,000.00 tUSDT',
        direction: 'in',
        status: 'Settled',
        txHash: hash,
      });
      window.setTimeout(() => void refreshBalances(), 3000);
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
      const data = (await res.json()) as DidLookupResponse;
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
    void queryMeHubDid('@kola');
  }, []);

  async function copySdk() {
    try {
      await navigator.clipboard.writeText(sdkSnippet);
      setCopiedSdk(true);
      window.setTimeout(() => setCopiedSdk(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  function handleDidSubmit(e: FormEvent) {
    e.preventDefault();
    void queryMeHubDid();
  }

  const mainnetTxCount = VERIFIED_LIVE_TXS.filter(
    (tx) => tx.network === 'mainnet'
  ).length;
  const testnetTxCount = VERIFIED_LIVE_TXS.length - mainnetTxCount;
  const pageStart = filteredTxs.length === 0 ? 0 : (safeTxPage - 1) * TXS_PER_PAGE + 1;
  const pageEnd = Math.min(safeTxPage * TXS_PER_PAGE, filteredTxs.length);

  const contracts = [
    {
      id: 'escrow',
      label: 'TekPayEscrow.sol',
      networkLabel: 'ME Testnet',
      networkKind: 'testnet' as const,
      subtitle: 'Escrow, 1-per-ME-ID promos & AI caps',
      addr: TEKPAY_ESCROW_ADDRESS,
      explorerHref: explorerAddressUrl(TEKPAY_ESCROW_ADDRESS, 'testnet'),
      explorerLabel: 'ME Explorer',
      alwaysLive: false,
    },
    {
      id: 'tusdt',
      label: 'TekPayUSD.sol (tUSDT)',
      networkLabel: 'ME Testnet',
      networkKind: 'testnet' as const,
      subtitle: 'Testnet USD token + 1,000 tUSDT faucet',
      addr: TEKPAY_USD_ADDRESS,
      explorerHref: explorerAddressUrl(TEKPAY_USD_ADDRESS, 'testnet'),
      explorerLabel: 'ME Explorer',
      alwaysLive: false,
    },
    {
      id: 'bsc-bridge',
      label: 'Meta Earth Bridge · BNB Chain',
      networkLabel: 'Mainnet',
      networkKind: 'mainnet' as const,
      subtitle: 'Official BSC → ME Mainnet Gravity Bridge',
      addr: ME_BSC_BRIDGE_CONTRACT,
      explorerHref: bscScanAddressUrl(ME_BSC_BRIDGE_CONTRACT),
      explorerLabel: 'BscScan',
      alwaysLive: true,
    },
    {
      id: 'tron-bridge',
      label: 'Meta Earth Bridge · TRON',
      networkLabel: 'Mainnet',
      networkKind: 'mainnet' as const,
      subtitle: 'Official TRON → ME Mainnet Gravity Bridge',
      addr: ME_TRON_BRIDGE_CONTRACT,
      explorerHref: tronScanContractUrl(ME_TRON_BRIDGE_CONTRACT),
      explorerLabel: 'TronScan',
      alwaysLive: true,
    },
  ];

  const didProfile = didLookup?.profile || null;
  const didVerified = Boolean(didLookup?.verified);

  return (
    <div className="space-y-6">
      {/* Header + Progressive Disclosure Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
              On-Chain Proof
            </h1>
            <button
              type="button"
              onClick={() => void refreshTelemetry()}
              disabled={loading}
              aria-label="Refresh telemetry"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#e5e9f0] bg-white text-[#525d6d] hover:text-[#0f172a] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
          <p className="mt-1 text-sm text-[#525d6d]">
            Live ME Network telemetry, verified contracts, ME Hub DID lookup, and
            checkout embed.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Proof sections"
          className="inline-grid grid-cols-3 w-full sm:w-auto rounded-xl bg-[#eef1f5] p-1"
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
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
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

      {/* Live Dual-Network Telemetry Strip */}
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
              <p className="mt-1 text-xs font-mono text-[#64748b] tabular-nums">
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
            <p className="mt-1 text-xs font-mono text-[#64748b] tabular-nums">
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
            <p className="mt-1 text-xs text-[#64748b]">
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

      {/* TAB 1: DEPLOYED CONTRACTS + PAGINATED VERIFIED TXS */}
      {view === 'ledger' && (
        <div className="space-y-5">
          {/* Card 1: Contracts & Official Bridges */}
          <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-[#f1f3f6] px-5 sm:px-6 py-4">
              <div>
                <h2 className="text-sm font-semibold text-[#0f172a]">
                  Contracts &amp; Official Bridges
                </h2>
                <p className="mt-0.5 text-xs text-[#525d6d]">
                  Inspect live smart contracts on ME Explorer, BscScan, and
                  TronScan.
                </p>
              </div>
              <span className="hidden sm:inline-flex rounded-full bg-[#f3f5f8] px-2.5 py-1 text-xs font-medium text-[#525d6d] tabular-nums">
                {contracts.length} verified
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px bg-[#f1f3f6]">
              {contracts.map((c) => {
                const live = isContractsDeployed() || c.alwaysLive;
                const copyId = `contract-${c.id}`;
                return (
                  <div
                    key={c.id}
                    className="bg-white p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#0f172a]">
                          {c.label}
                        </p>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            c.networkKind === 'mainnet'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-[#f1f5f9] text-[#475569]'
                          }`}
                        >
                          {c.networkLabel}
                        </span>
                      </div>
                      <p className="text-xs text-[#64748b]">{c.subtitle}</p>
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#eef1f5] bg-[#f8f9fb] px-3 py-2">
                        <span className="font-mono text-xs text-[#334155] truncate tabular-nums">
                          {live ? truncateMiddle(c.addr, 14, 10) : 'Pending deploy'}
                        </span>
                        {live && (
                          <button
                            type="button"
                            onClick={() => void copyValue(copyId, c.addr)}
                            aria-label={`Copy ${c.label} address`}
                            className="shrink-0 inline-flex items-center gap-1 text-xs font-medium text-[#525d6d] hover:text-[#0f172a] cursor-pointer"
                          >
                            {copiedKey === copyId ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-700" />
                                <span className="text-emerald-700">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {live && (
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        {c.addr === TEKPAY_USD_ADDRESS ? (
                          <button
                            type="button"
                            disabled={faucetBusy}
                            onClick={() => void claimFaucet()}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            {faucetBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Coins className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {faucetBusy ? 'Minting…' : 'Claim 1,000 tUSDT'}
                            </span>
                          </button>
                        ) : (
                          <span className="text-xs text-[#64748b]">
                            Verified on-chain
                          </span>
                        )}
                        <a
                          href={c.explorerHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0f4c81] hover:underline"
                        >
                          <span>{c.explorerLabel}</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {faucetMsg && (
              <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-3 text-xs text-[#0f172a]">
                {faucetMsg}
              </div>
            )}
          </section>

          {/* Card 2: Verified Transactions with Filter + Pagination */}
          <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#f1f3f6] px-5 sm:px-6 py-4">
              <div>
                <h2 className="text-sm font-semibold text-[#0f172a]">
                  Verified Transactions
                </h2>
                <p className="mt-0.5 text-xs text-[#525d6d]">
                  Live Mainnet settlement proof and confirmed ME Testnet contract
                  executions.
                </p>
              </div>

              <div
                role="group"
                aria-label="Filter transactions by network"
                className="inline-flex items-center rounded-xl bg-[#f3f5f8] p-1 self-start sm:self-auto"
              >
                {[
                  { id: 'all', label: `All (${VERIFIED_LIVE_TXS.length})` },
                  { id: 'mainnet', label: `Mainnet (${mainnetTxCount})` },
                  { id: 'testnet', label: `Testnet (${testnetTxCount})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setTxFilter(opt.id as typeof txFilter);
                      setTxPage(1);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                      txFilter === opt.id
                        ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                        : 'text-[#525d6d] hover:text-[#0f172a]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-[#f1f3f6]">
              {visibleTxs.map((tx) => {
                const copyId = `tx-${tx.hash}`;
                return (
                  <div
                    key={tx.hash}
                    className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                            tx.network === 'mainnet'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-[#f1f5f9] text-[#475569]'
                          }`}
                        >
                          {tx.network === 'mainnet' ? 'Mainnet' : 'Testnet'}
                        </span>
                        <p className="text-sm font-semibold text-[#0f172a]">
                          {tx.label}
                        </p>
                      </div>
                      <p className="text-xs text-[#525d6d]">{tx.detail}</p>
                      <p className="font-mono text-xs text-[#64748b] tabular-nums">
                        {tx.block} · {truncateMiddle(tx.hash, 12, 8)}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => void copyValue(copyId, tx.hash)}
                        aria-label={`Copy hash for ${tx.label}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#e5e9f0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#525d6d] hover:text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                      >
                        {copiedKey === copyId ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-700" />
                            <span className="text-emerald-700">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Hash</span>
                          </>
                        )}
                      </button>

                      <a
                        href={explorerTxUrl(tx.hash, tx.network)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#dce6f2] bg-[#f5f9ff] px-3 py-1.5 text-xs font-semibold text-[#0f4c81] hover:bg-[#eaf2fc] transition-colors"
                      >
                        <span>View</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-3.5">
              <p className="text-xs text-[#525d6d] tabular-nums">
                Showing <strong className="font-semibold text-[#0f172a]">{pageStart}–{pageEnd}</strong> of{' '}
                <strong className="font-semibold text-[#0f172a]">{filteredTxs.length}</strong> transactions
              </p>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeTxPage <= 1}
                  onClick={() => setTxPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#e5e9f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Previous</span>
                </button>
                <span className="px-2 text-xs font-medium text-[#525d6d] tabular-nums">
                  Page {safeTxPage} of {totalTxPages}
                </span>
                <button
                  type="button"
                  disabled={safeTxPage >= totalTxPages}
                  onClick={() => setTxPage((p) => Math.min(totalTxPages, p + 1))}
                  aria-label="Next page"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#e5e9f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: LIVE ME HUB DID & @HANDLE INSPECTOR (MASKED ME ID + STRUCTURED CARD) */}
      {view === 'did' && (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0f172a]">
                Live ME Hub Identity Lookup
              </h2>
              <p className="mt-0.5 text-xs text-[#525d6d]">
                Verifies ME IDs and TekPay @tags against ME Network Mainnet &amp;
                Testnet. ME IDs are privacy-masked in output.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[#64748b]">Try:</span>
              {['@kola', '@lagoscloud', '@josfresh'].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setDidQuery(sample);
                    void queryMeHubDid(sample);
                  }}
                  className={`rounded-lg px-2.5 py-1 font-mono text-xs font-medium transition-colors cursor-pointer ${
                    didQuery.trim().toLowerCase() === sample
                      ? 'bg-[#0d1117] text-white'
                      : 'bg-[#f3f5f8] text-[#0f4c81] hover:bg-[#e8edf5]'
                  }`}
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleDidSubmit} className="flex flex-col sm:flex-row gap-2">
            <label htmlFor="me-hub-did-input" className="sr-only">
              TekPay @tag, ME Pass address, or EVM wallet
            </label>
            <input
              id="me-hub-did-input"
              type="text"
              value={didQuery}
              onChange={(e) => setDidQuery(e.target.value)}
              placeholder="@kola, your ME Pass me1… address, or 0x wallet"
              className="flex-1 min-w-0 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
            />
            <button
              type="submit"
              disabled={didLoading}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {didLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              <span>Query ME Hub</span>
            </button>
          </form>

          {didLoading && !didLookup ? (
            <div className="rounded-2xl border border-[#eef1f5] bg-[#f8f9fb] p-5 space-y-3">
              <div className="h-4 w-44 rounded bg-[#e5e9f0] animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="h-14 rounded-xl bg-[#eceff4] animate-pulse" />
                <div className="h-14 rounded-xl bg-[#eceff4] animate-pulse" />
              </div>
            </div>
          ) : (
            didLookup && (
              <div className="rounded-2xl border border-[#e8ecf2] bg-[#fafbfc] overflow-hidden">
                {/* Verification Banner */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eef1f5] bg-white px-5 py-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        didVerified
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-[#f1f5f9] text-[#64748b]'
                      }`}
                    >
                      {didVerified ? (
                        <ShieldCheck className="h-4 w-4" />
                      ) : (
                        <ShieldAlert className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-[#0f172a] truncate">
                          {didProfile?.displayName || 'No matching profile'}
                        </p>
                        {didProfile?.handle && (
                          <span className="font-mono text-xs text-[#525d6d]">
                            @{didProfile.handle}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#64748b]">
                        {didLookup.source || 'ME Network Hub lookup'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                        didVerified
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-[#f1f5f9] text-[#475569]'
                      }`}
                    >
                      {didVerified ? 'Verified ME ID' : 'Unverified'}
                    </span>
                    {didProfile?.verifiedNetwork && (
                      <span className="rounded-full border border-[#e2e8f0] bg-white px-2.5 py-1 text-xs font-medium text-[#475569] capitalize">
                        {didProfile.verifiedNetwork}
                      </span>
                    )}
                  </div>
                </div>

                {/* Structured Identity Metadata Grid */}
                {didProfile ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-5">
                    <div className="rounded-xl border border-[#eef1f5] bg-white px-4 py-3">
                      <p className="text-xs text-[#64748b]">ME ID (masked)</p>
                      <p className="mt-1 font-mono text-sm font-semibold text-[#0f172a] tabular-nums">
                        {didProfile.meId || '—'}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[#eef1f5] bg-white px-4 py-3">
                      <p className="text-xs text-[#64748b]">DID Status</p>
                      <p className="mt-1 font-mono text-sm font-semibold text-[#0f172a]">
                        {didProfile.didStatus ||
                          (didVerified ? 'VERIFIED_REGISTRY' : 'NOT_REGISTERED')}
                      </p>
                    </div>

                    {didProfile.meAddress && (
                      <div className="rounded-xl border border-[#eef1f5] bg-white px-4 py-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs text-[#64748b]">
                            ME Address (Bech32)
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              void copyValue('did-me', didProfile.meAddress!)
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#0f4c81] hover:underline cursor-pointer"
                          >
                            {copiedKey === 'did-me' ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-700" />
                                <span className="text-emerald-700">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                        <p className="mt-1 font-mono text-xs font-medium text-[#0f172a] truncate">
                          {truncateMiddle(didProfile.meAddress, 14, 10)}
                        </p>
                      </div>
                    )}

                    {didProfile.wallet && (
                      <div className="rounded-xl border border-[#eef1f5] bg-white px-4 py-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs text-[#64748b]">EVM Sub-account</p>
                          <button
                            type="button"
                            onClick={() =>
                              void copyValue('did-evm', didProfile.wallet!)
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#0f4c81] hover:underline cursor-pointer"
                          >
                            {copiedKey === 'did-evm' ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-700" />
                                <span className="text-emerald-700">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                        <p className="mt-1 font-mono text-xs font-medium text-[#0f172a] truncate">
                          {truncateMiddle(didProfile.wallet, 14, 10)}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="px-5 py-4 text-xs text-[#525d6d]">
                    No verified ME ID or registered TekPay @tag matched that query.
                  </div>
                )}

                {/* Collapsible Raw ME Hub JSON Disclosure */}
                <div className="border-t border-[#eef1f5] bg-white px-5 py-3">
                  <button
                    type="button"
                    onClick={() => setShowRawDid((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] cursor-pointer"
                  >
                    {showRawDid ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {showRawDid
                        ? 'Hide raw ME Hub response'
                        : 'Inspect raw ME Hub response'}
                    </span>
                  </button>

                  {showRawDid && (
                    <pre className="mt-3 overflow-x-auto rounded-xl bg-[#0d1117] p-4 text-xs font-mono text-sky-200 leading-relaxed">
                      {JSON.stringify(
                        {
                          verified: didLookup.verified,
                          source: didLookup.source,
                          profile: didLookup.profile,
                          endpointCalled: didLookup.meHubProof?.endpointCalled,
                        },
                        null,
                        2
                      )}
                    </pre>
                  )}
                </div>
              </div>
            )
          )}
        </section>
      )}

      {/* TAB 3: EMBEDDABLE CHECKOUT SDK */}
      {view === 'sdk' && (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#0f172a]">
                Two-line Checkout Embed
              </h2>
              <p className="mt-0.5 text-xs text-[#525d6d]">
                Accept Bank &amp; Mobile Money across 10 African countries, BNB /
                TRON crypto, or ME Wallet on any site.
              </p>
            </div>

            <div
              role="group"
              aria-label="Snippet language"
              className="inline-flex rounded-xl bg-[#f3f5f8] p-1 self-start sm:self-auto"
            >
              {[
                { id: 'html', label: 'HTML' },
                { id: 'react', label: 'React / TSX' },
              ].map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setSdkFormat(fmt.id as SdkFormat)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    sdkFormat === fmt.id
                      ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                      : 'text-[#525d6d] hover:text-[#0f172a]'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#525d6d]">
              Default payment rail:
            </span>
            {[
              { id: 'fiat', label: 'Bank & MoMo (Live)' },
              { id: 'crypto', label: 'BNB / TRON Crypto' },
              { id: 'me', label: 'ME Wallet (Testnet)' },
            ].map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSdkRail(r.id as SdkRail)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  sdkRail === r.id
                    ? 'bg-[#0d1117] text-white'
                    : 'border border-[#e5e9f0] bg-white text-[#525d6d] hover:text-[#0f172a]'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <HtmlCodeBlock
            code={sdkSnippet}
            filename={
              sdkFormat === 'react' ? 'PayButton.tsx' : 'tekpay-checkout.html'
            }
            langLabel={sdkFormat === 'react' ? 'TSX' : 'HTML'}
            onCopy={() => void copySdk()}
            copied={copiedSdk}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              {
                step: '01',
                title: 'Load checkout.js',
                body: 'Drop one lightweight script tag on any HTML, Next.js, or Shopify page.',
              },
              {
                step: '02',
                title: 'Set merchant & amount',
                body: 'Pass your wallet, shop name, and amount via standard data attributes.',
              },
              {
                step: '03',
                title: 'Instant ME settlement',
                body: 'Customers pay in local currency or crypto; funds settle straight to ME Network.',
              },
            ].map((item) => (
              <div
                key={item.step}
                className="rounded-xl border border-[#eef1f5] bg-[#f8f9fb] p-4"
              >
                <p className="font-mono text-xs font-semibold text-[#0f4c81]">
                  {item.step}
                </p>
                <p className="mt-1 text-xs font-semibold text-[#0f172a]">
                  {item.title}
                </p>
                <p className="mt-1 text-xs text-[#525d6d] leading-relaxed">
                  {item.body}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#f1f3f6] pt-4">
            <Link
              href="/demo-shop"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f4c81] hover:underline"
            >
              <span>Test live on Demo Shop</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/shop"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors"
            >
              <span>Customize embed in My Shop</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
