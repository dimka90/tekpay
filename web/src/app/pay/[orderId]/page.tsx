'use client';

import { use, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Printer,
  ShieldCheck,
  Sparkles,
  Tag,
  Wallet,
} from 'lucide-react';
import { keccak256, parseEther, parseUnits, stringToHex, type Address } from 'viem';
import { SiteNav } from '@/components/site-nav';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat } from '@/lib/fx';
import {
  explorerTxUrl,
  isContractsDeployed,
  TEKPAY_ESCROW_ABI,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ADDRESS,
  VERIFIED_MERCHANTS,
  ZERO_ADDRESS,
} from '@/lib/me-network';

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export default function HostedPayPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = use(params);
  const search = useSearchParams();
  const isEmbed = search.get('embed') === '1';
  const autoSignIn = search.get('signin') === '1';
  const [inIframe, setInIframe] = useState(isEmbed);
  const autoTriggeredSignInRef = useRef(false);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.self !== window.top) {
        setInIframe(true);
      }
    } catch {
      setInIframe(true);
    }
  }, []);

  const rawMerchantParam = (search.get('merchant') || '').trim();
  const rawMeIdParam = (search.get('meid') || '').trim();
  const itemName = search.get('item') || 'Merchant Escrow Invoice';
  const rawAmount = Math.max(0.5, Number(search.get('amount') || '25') || 25);
  const initialToken = search.get('token') === 'MEC' ? 'MEC' : 'tUSDT';
  const initialPromo = search.get('promo') || 'HARBOR-WELCOME-15';

  const {
    address,
    currency,
    fx,
    meIdLabel,
    sessionLoading,
    privyConfigured,
    connectWithPrivy,
    connectInjectedWallet,
    enterGuestDemo,
    getWalletClient,
    addActivity,
  } = useTekPayWallet();

  // Auto-open Privy login cleanly once we land in a top-level window from an embedded checkout modal
  useEffect(() => {
    if (
      !autoSignIn ||
      inIframe ||
      sessionLoading ||
      address ||
      !privyConfigured ||
      autoTriggeredSignInRef.current
    ) {
      return;
    }
    autoTriggeredSignInRef.current = true;
    connectWithPrivy();
  }, [autoSignIn, inIframe, sessionLoading, address, privyConfigured, connectWithPrivy]);

  function openTopLevelSignIn() {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('embed');
    url.searchParams.set('signin', '1');
    const target = url.toString();

    try {
      window.parent?.postMessage({ type: 'TEKPAY_OPEN_TOP', url: target }, '*');
    } catch {
      // Ignore postMessage restriction
    }
    try {
      if (window.top && window.top.location.origin === window.location.origin) {
        window.top.location.href = target;
        return;
      }
    } catch {
      // Cross-origin parent storefront — open secure checkout tab
    }
    window.open(target, '_blank', 'noopener,noreferrer');
  }

  const [token, setToken] = useState<'MEC' | 'tUSDT'>(initialToken);
  const [applyPromo, setApplyPromo] = useState(Boolean(initialPromo));
  const [promoClaimedLocal, setPromoClaimedLocal] = useState(false);
  const [paying, setPaying] = useState(false);
  const [paidTx, setPaidTx] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const matchedMerchant = useMemo(() => {
    const q = rawMerchantParam.toLowerCase();
    return (
      VERIFIED_MERCHANTS.find(
        (m) =>
          (q && m.wallet.toLowerCase() === q) ||
          (q && m.name.toLowerCase() === q) ||
          (rawMeIdParam && m.meId === rawMeIdParam)
      ) || VERIFIED_MERCHANTS[0]
    );
  }, [rawMerchantParam, rawMeIdParam]);

  const merchantWallet: Address = EVM_ADDRESS_RE.test(rawMerchantParam)
    ? (rawMerchantParam as Address)
    : matchedMerchant.wallet;
  const merchantMeId = rawMeIdParam || matchedMerchant.meId;
  const shortMerchantWallet = `${merchantWallet.slice(0, 6)}…${merchantWallet.slice(-4)}`;

  const discountPct = applyPromo && !promoClaimedLocal ? 15 : 0;
  const netAmount = Number((rawAmount * (1 - discountPct / 100)).toFixed(2));

  async function handleLockEscrow() {
    setErrorMsg(null);
    setPaying(true);
    try {
      const walletClient = await getWalletClient();
      if (walletClient && isContractsDeployed() && address) {
        const orderBytes = keccak256(stringToHex(`${orderId}-${Date.now()}`));
        const promoBytes =
          discountPct > 0
            ? keccak256(stringToHex(initialPromo || 'HARBOR-WELCOME-15'))
            : ('0x0000000000000000000000000000000000000000000000000000000000000000' as `0x${string}`);
        const payerHash = keccak256(stringToHex(meIdLabel));
        const receiptRef = keccak256(stringToHex(itemName));
        const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 3600);

        const hash = await walletClient.writeContract({
          address: TEKPAY_ESCROW_ADDRESS,
          abi: TEKPAY_ESCROW_ABI,
          functionName: 'lockEscrow',
          args: [
            orderBytes,
            merchantWallet,
            token === 'MEC' ? ZERO_ADDRESS : TEKPAY_USD_ADDRESS,
            token === 'MEC'
              ? parseEther(String(rawAmount))
              : parseUnits(String(rawAmount), 6),
            expiresAt,
            promoBytes,
            payerHash,
            receiptRef,
          ],
          value: token === 'MEC' ? parseEther(String(netAmount)) : 0n,
          account: address,
          chain: walletClient.chain,
        });
        setPaidTx(hash);
        if (discountPct > 0) setPromoClaimedLocal(true);
        addActivity({
          title: matchedMerchant.name,
          subtitle: `${itemName} · Order ${orderId}`,
          amountLabel: `-${netAmount} ${token}`,
          direction: 'out',
          status: 'Escrow Locked',
          txHash: hash,
        });
      } else {
        const simHash = keccak256(
          stringToHex(`TEKPAY-ESCROW-${orderId}-${netAmount}-${Date.now()}`)
        );
        await new Promise((r) => setTimeout(r, 450));
        setPaidTx(simHash);
        if (discountPct > 0) setPromoClaimedLocal(true);
        addActivity({
          title: matchedMerchant.name,
          subtitle: `${itemName} · Sandbox Escrow Receipt (${orderId})`,
          amountLabel: `-${netAmount} ${token}`,
          direction: 'out',
          status: 'Sandbox Settled',
          txHash: simHash,
        });
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Transaction rejected or failed.'
      );
    } finally {
      setPaying(false);
    }
  }

  async function copyHash() {
    if (!paidTx) return;
    try {
      await navigator.clipboard.writeText(paidTx);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="min-h-screen bg-[#f8f9fb] flex flex-col">
      {!isEmbed && <SiteNav />}

      <main
        id="main-content"
        className="mx-auto w-full max-w-[460px] px-4 py-8 sm:py-12 flex-1"
      >
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
          {/* Header */}
          <div className="px-6 py-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-mono text-[#525d6d]">Order {orderId}</p>
              <h1 className="mt-1 text-lg font-bold tracking-tight text-[#0f172a] leading-snug">
                {itemName}
              </h1>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                paidTx
                  ? 'bg-[#eff6ff] text-[#0f4c81]'
                  : 'bg-[#f3f5f8] text-[#525d6d]'
              }`}
            >
              {paidTx ? 'Escrow locked' : 'Awaiting payment'}
            </span>
          </div>

          {/* ME ID Confirmation of Payee — Clean Tonal Band, No Duplicate Name */}
          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-6 py-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f4c81]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>ME ID confirmed payee</span>
              </span>
              <span className="font-mono text-[11px] text-[#525d6d]">
                ME ID #{merchantMeId}
              </span>
            </div>
            <p className="mt-1.5 text-sm font-semibold text-[#0f172a]">
              {matchedMerchant.name}
            </p>
            <p className="mt-0.5 font-mono text-xs text-[#525d6d]">
              {shortMerchantWallet} · ME Network (chainId 400)
            </p>
          </div>

          {/* Asset & Promo Controls */}
          {!paidTx && (
            <div className="border-t border-[#f1f3f6] px-6 py-4 space-y-4">
              <div>
                <span className="block text-xs font-semibold text-[#525d6d]">
                  Pay with asset
                </span>
                <div
                  role="group"
                  aria-label="Payment asset"
                  className="mt-2 grid grid-cols-2 rounded-xl bg-[#f3f5f8] p-1"
                >
                  {(['tUSDT', 'MEC'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={token === t}
                      onClick={() => setToken(t)}
                      className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        token === t
                          ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                          : 'text-[#525d6d] hover:text-[#0f172a]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {initialPromo && (
                <label className="flex items-center justify-between gap-3 pt-3 border-t border-[#f1f3f6] cursor-pointer">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Tag className="h-4 w-4 text-[#0f4c81] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0f172a] truncate">
                        {initialPromo} (-15%)
                      </p>
                      <p className="text-[11px] text-[#525d6d]">
                        1-per-ME-ID Sybil-proof merchant discount
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={applyPromo}
                    onChange={(e) => setApplyPromo(e.target.checked)}
                    className="h-4 w-4 accent-[#0d1117] cursor-pointer"
                  />
                </label>
              )}
            </div>
          )}

          {/* Price Breakdown */}
          <div className="border-t border-[#f1f3f6] px-6 py-4 space-y-2 text-xs">
            <div className="flex items-center justify-between text-[#525d6d]">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">
                {rawAmount.toFixed(2)} {token}
              </span>
            </div>
            {discountPct > 0 && (
              <div className="flex items-center justify-between text-[#0f4c81]">
                <span>ME ID promo ({initialPromo})</span>
                <span className="font-mono tabular-nums">
                  -{(rawAmount - netAmount).toFixed(2)} {token}
                </span>
              </div>
            )}
            <div className="flex items-baseline justify-between pt-2.5 border-t border-[#f1f3f6]">
              <span className="text-sm font-semibold text-[#0f172a]">
                Total in escrow
              </span>
              <div className="text-right">
                <p className="text-base font-bold font-mono text-[#0f172a] tabular-nums">
                  {netAmount.toFixed(2)} {token}
                </p>
                <p className="text-xs text-[#525d6d] tabular-nums">
                  ≈ {formatFiat(netAmount, currency, fx.rates)}
                </p>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="px-6 pb-2">
              <p className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-xs text-[#991b1b]">
                {errorMsg}
              </p>
            </div>
          )}

          {/* Action or Receipt */}
          <div className="border-t border-[#f1f3f6] px-6 py-5">
            {!paidTx ? (
              address ? (
                <button
                  type="button"
                  disabled={paying}
                  onClick={() => void handleLockEscrow()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {paying ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  <span>
                    {paying
                      ? 'Locking in TekPayEscrow…'
                      : `Lock ${netAmount.toFixed(2)} ${token} in Escrow`}
                  </span>
                </button>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (inIframe) {
                        openTopLevelSignIn();
                      } else if (privyConfigured) {
                        connectWithPrivy();
                      } else {
                        void connectInjectedWallet();
                      }
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>Sign in to pay</span>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (inIframe) {
                          openTopLevelSignIn();
                        } else {
                          void connectInjectedWallet();
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                    >
                      <Wallet className="h-3.5 w-3.5 text-[#525d6d]" />
                      <span>MetaMask</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void enterGuestDemo()}
                      className="inline-flex items-center justify-center rounded-xl border border-[#e5e9f0] bg-white px-3 py-2 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                    >
                      Sandbox Demo
                    </button>
                  </div>
                </div>
              )
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl bg-[#f3f5f8] px-4 py-3 text-xs">
                  <p className="font-semibold text-[#0f4c81]">
                    Escrow receipt recorded
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[#334155] break-all">
                    {paidTx}
                  </p>
                </div>
                <div className="no-print flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copyHash()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] cursor-pointer"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-[#525d6d]" />
                    )}
                    <span>{copied ? 'Copied' : 'Copy Ref'}</span>
                  </button>
                  <a
                    href={explorerTxUrl(paidTx)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb]"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-[#525d6d]" />
                    <span>Explorer</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>PDF</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {!isEmbed && (
            <div className="no-print border-t border-[#f1f3f6] px-6 py-3.5 bg-[#fafbfc] text-center">
              <Link
                href="/app"
                className="text-xs font-medium text-[#525d6d] hover:text-[#0f172a] transition-colors"
              >
                ← Back to TekPay Workspace
              </Link>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
