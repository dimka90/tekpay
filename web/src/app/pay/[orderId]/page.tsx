'use client';

import { use, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  Printer,
  ShieldCheck,
  Sparkles,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import { keccak256, stringToHex, type Address } from 'viem';
import { SiteNav } from '@/components/site-nav';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat } from '@/lib/fx';
import {
  explorerTxUrl,
  isContractsDeployed,
  VERIFIED_MERCHANTS,
} from '@/lib/me-network';
import { sendP2POnChain } from '@/lib/onchain-p2p';
import { openPaystackInApp } from '@/lib/paystack-inline';
import { formatWalletError } from '@/lib/wallet-errors';

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

type CheckoutMethod = 'NGN' | 'tUSDT' | 'MEC';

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
  const rawShopNameParam = (search.get('shopName') || '').trim();
  const rawMeIdParam = (search.get('meid') || '').trim();
  const itemName = search.get('item') || 'Storefront Order';
  const rawAmount = Math.max(0.5, Number(search.get('amount') || '25') || 25);
  const initialMethod: CheckoutMethod =
    search.get('token') === 'MEC'
      ? 'MEC'
      : search.get('token') === 'NGN'
        ? 'NGN'
        : 'tUSDT';
  const rawPromoParam = search.get('promo');
  const isKolaMerchant =
    !rawMerchantParam ||
    rawMerchantParam.toLowerCase() === VERIFIED_MERCHANTS[0].wallet.toLowerCase();
  const initialPromo =
    rawPromoParam === 'none'
      ? ''
      : rawPromoParam || (isKolaMerchant ? 'HARBOR-WELCOME-15' : '');

  const {
    address,
    authMode,
    email: userEmail,
    currency,
    fx,
    meIdLabel,
    sessionLoading,
    privyConfigured,
    connectWithPrivy,
    connectInjectedWallet,
    ensureMeNetwork,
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

  const [method, setMethod] = useState<CheckoutMethod>(initialMethod);
  const [guestEmail, setGuestEmail] = useState('');
  const [applyPromo, setApplyPromo] = useState(Boolean(initialPromo));
  const [promoClaimedLocal, setPromoClaimedLocal] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payingLabel, setPayingLabel] = useState<string | null>(null);
  const [paidTx, setPaidTx] = useState<string | null>(null);
  const [paidChannel, setPaidChannel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const matchedMerchant = useMemo(() => {
    const q = rawMerchantParam.toLowerCase();
    const found = VERIFIED_MERCHANTS.find(
      (m) =>
        (q && m.wallet.toLowerCase() === q) ||
        (q && m.name.toLowerCase() === q) ||
        (rawMeIdParam && m.meId === rawMeIdParam)
    );
    if (found) return found;
    if (EVM_ADDRESS_RE.test(rawMerchantParam)) {
      return {
        ...VERIFIED_MERCHANTS[0],
        id: 'custom-merchant',
        handle: '',
        name: rawShopNameParam || 'TekPay Merchant',
        wallet: rawMerchantParam as Address,
        meId: rawMeIdParam || '',
        verified: false,
      };
    }
    return VERIFIED_MERCHANTS[0];
  }, [rawMerchantParam, rawShopNameParam, rawMeIdParam]);

  const merchantWallet: Address = EVM_ADDRESS_RE.test(rawMerchantParam)
    ? (rawMerchantParam as Address)
    : matchedMerchant.wallet;
  const shortMerchantWallet = `${merchantWallet.slice(0, 6)}…${merchantWallet.slice(-4)}`;

  // Live ME ID verification check for custom merchant storefronts
  const [liveVerified, setLiveVerified] = useState<boolean>(
    Boolean(matchedMerchant.verified)
  );
  const [liveMeId, setLiveMeId] = useState<string | null>(
    matchedMerchant.verified && matchedMerchant.meId ? matchedMerchant.meId : null
  );

  useEffect(() => {
    if (matchedMerchant.verified && matchedMerchant.meId) {
      setLiveVerified(true);
      setLiveMeId(matchedMerchant.meId);
      return;
    }
    let alive = true;
    fetch(`/api/me/did?query=${encodeURIComponent(merchantWallet)}`, {
      cache: 'no-store',
    })
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        if (data?.verified && data.profile?.meId) {
          setLiveVerified(true);
          setLiveMeId(String(data.profile.meId));
        } else {
          setLiveVerified(false);
          setLiveMeId(null);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [merchantWallet, matchedMerchant.verified, matchedMerchant.meId]);

  const discountPct =
    method !== 'NGN' && applyPromo && Boolean(initialPromo) && !promoClaimedLocal
      ? 15
      : 0;
  const netAmount = Number((rawAmount * (1 - discountPct / 100)).toFixed(2));
  const ngnPerUsd = Number((fx.rates.NGN || 1380).toFixed(2));
  const amountNgn = Math.max(100, Math.round(rawAmount * ngnPerUsd));

  // 1. Guest-friendly Naira checkout (Card / Bank Transfer / USSD / OPay via Paystack)
  async function handlePayWithNaira() {
    setErrorMsg(null);
    setPaying(true);
    setPayingLabel('Opening Paystack checkout…');
    try {
      const receiptEmail =
        guestEmail.trim() || userEmail || 'customer@tekpay.app';
      const initRes = await fetch('/api/paystack/deposit/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountNgn,
          token: 'tUSDT',
          walletAddress: merchantWallet,
          email: receiptEmail,
          returnPath: `/pay/${encodeURIComponent(orderId)}`,
        }),
      });
      const initData = await initRes.json();
      if (!initRes.ok || !initData.ok || !initData.accessCode) {
        throw new Error(
          initData.error || 'Could not start Naira checkout right now.'
        );
      }

      setPayingLabel('Complete payment in Paystack…');

      await new Promise<void>((resolve, reject) => {
        void openPaystackInApp({
          accessCode: initData.accessCode,
          fallbackUrl: initData.authorizationUrl,
          onSuccess: async (reference) => {
            try {
              setPayingLabel('Settling on ME Network…');
              const verifyRes = await fetch('/api/paystack/deposit/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  reference,
                  walletAddress: merchantWallet,
                  token: 'tUSDT',
                }),
              });
              const verifyData = await verifyRes.json();
              if (!verifyRes.ok || !verifyData.ok) {
                reject(
                  new Error(
                    verifyData.error ||
                      'Payment received, but settlement confirmation timed out.'
                  )
                );
                return;
              }
              const txRef =
                verifyData.mintTxHash ||
                keccak256(stringToHex(`PAYSTACK-${reference}`));
              setPaidTx(txRef);
              setPaidChannel(
                `Naira (${verifyData.channel || 'Paystack'}) → ME Network`
              );
              addActivity({
                title: matchedMerchant.name,
                subtitle: `${itemName} · Paid ₦${amountNgn.toLocaleString('en-US')}`,
                amountLabel: `₦${amountNgn.toLocaleString('en-US')}`,
                direction: 'out',
                status: 'Settled',
                txHash: verifyData.mintTxHash,
              });
              resolve();
            } catch (err) {
              reject(err);
            }
          },
          onCancel: () => {
            reject(new Error('Payment cancelled. Nothing was charged.'));
          },
          onError: (msg) => {
            reject(new Error(msg || 'Paystack checkout could not be completed.'));
          },
        }).catch(reject);
      });
    } catch (err) {
      setErrorMsg(
        formatWalletError(err, 'Naira payment could not be completed.')
      );
    } finally {
      setPaying(false);
      setPayingLabel(null);
    }
  }

  // 2. Direct ME Network wallet checkout (tUSDT or MEC)
  async function handlePayWithWallet() {
    setErrorMsg(null);
    setPaying(true);
    const activeToken: 'tUSDT' | 'MEC' = method === 'MEC' ? 'MEC' : 'tUSDT';
    setPayingLabel(`Confirm ${netAmount.toFixed(2)} ${activeToken} in wallet…`);
    try {
      const canSignOnChain = Boolean(
        address && (authMode === 'wallet' || authMode === 'privy') && isContractsDeployed()
      );
      if (canSignOnChain) {
        const onMe = await ensureMeNetwork();
        if (!onMe) {
          throw new Error(
            'Please switch your wallet to ME Network to complete this payment.'
          );
        }
      }
      const walletClient = await getWalletClient();
      if (walletClient && isContractsDeployed() && address) {
        const res = await sendP2POnChain({
          walletClient,
          account: address,
          recipient: merchantWallet,
          token: activeToken,
          amount: rawAmount,
          netAmount,
          mode: 'escrow',
          promoCode: discountPct > 0 ? initialPromo : undefined,
          payerMeId: meIdLabel,
          memo: `${orderId}:${itemName}`,
        });
        setPaidTx(res.txHash);
        setPaidChannel(`${activeToken} on ME Network (Buyer Protected)`);
        if (discountPct > 0) setPromoClaimedLocal(true);
        addActivity({
          title: matchedMerchant.name,
          subtitle: `${itemName} · Order ${orderId}`,
          amountLabel: `-${netAmount} ${activeToken}`,
          direction: 'out',
          status: 'Settled',
          txHash: res.txHash,
        });
      } else {
        const simHash = keccak256(
          stringToHex(`TEKPAY-PAY-${orderId}-${netAmount}-${Date.now()}`)
        );
        await new Promise((r) => setTimeout(r, 450));
        setPaidTx(simHash);
        setPaidChannel(`${activeToken} Sandbox Settlement`);
        if (discountPct > 0) setPromoClaimedLocal(true);
        addActivity({
          title: matchedMerchant.name,
          subtitle: `${itemName} · Order ${orderId}`,
          amountLabel: `-${netAmount} ${activeToken}`,
          direction: 'out',
          status: 'Sandbox Settled',
          txHash: simHash,
        });
      }
    } catch (err) {
      setErrorMsg(
        formatWalletError(err, 'Payment could not be completed.')
      );
    } finally {
      setPaying(false);
      setPayingLabel(null);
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
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-[#f3f5f8] text-[#525d6d]'
              }`}
            >
              {paidTx ? 'Paid' : 'Awaiting payment'}
            </span>
          </div>

          {/* Merchant Payee Summary */}
          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-6 py-4">
            <div className="flex items-center justify-between gap-2">
              {liveVerified ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>ME ID Verified Merchant</span>
                </span>
              ) : (
                <span className="text-xs font-semibold text-[#525d6d]">
                  Paying merchant
                </span>
              )}
              {liveVerified && liveMeId && (
                <span className="font-mono text-[11px] text-[#525d6d]">
                  ME ID #{liveMeId}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-sm font-semibold text-[#0f172a]">
              {matchedMerchant.name}
            </p>
            <p className="mt-0.5 font-mono text-xs text-[#525d6d]">
              {shortMerchantWallet} · ME Network
            </p>
          </div>

          {/* Payment Method Switcher */}
          {!paidTx && (
            <div className="border-t border-[#f1f3f6] px-6 py-4 space-y-4">
              <div>
                <span className="block text-xs font-semibold text-[#525d6d]">
                  Pay with
                </span>
                <div
                  role="group"
                  aria-label="Payment method"
                  className="mt-2 grid grid-cols-3 rounded-xl bg-[#f3f5f8] p-1"
                >
                  {(
                    [
                      { id: 'NGN', label: 'Naira (₦)' },
                      { id: 'tUSDT', label: 'tUSDT' },
                      { id: 'MEC', label: 'MEC' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={method === opt.id}
                      onClick={() => {
                        setMethod(opt.id);
                        setErrorMsg(null);
                      }}
                      className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        method === opt.id
                          ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                          : 'text-[#525d6d] hover:text-[#0f172a]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {method === 'NGN' && (
                <div>
                  <label
                    htmlFor="guest-receipt-email"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Receipt email{' '}
                    <span className="font-normal text-[#94a3b8]">
                      (optional — no account needed)
                    </span>
                  </label>
                  <input
                    id="guest-receipt-email"
                    type="email"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    placeholder={userEmail || 'you@example.com'}
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                  />
                </div>
              )}

              {method !== 'NGN' && initialPromo && (
                <label className="flex items-center justify-between gap-3 pt-3 border-t border-[#f1f3f6] cursor-pointer">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Tag className="h-4 w-4 text-[#0f4c81] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0f172a] truncate">
                        {initialPromo} (-15%)
                      </p>
                      <p className="text-[11px] text-[#525d6d]">
                        1-per-ME-ID welcome discount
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
                {method === 'NGN'
                  ? `₦${amountNgn.toLocaleString('en-US')}`
                  : `${rawAmount.toFixed(2)} ${method}`}
              </span>
            </div>
            {discountPct > 0 && (
              <div className="flex items-center justify-between text-[#0f4c81]">
                <span>ME ID promo ({initialPromo})</span>
                <span className="font-mono tabular-nums">
                  -{(rawAmount - netAmount).toFixed(2)} {method}
                </span>
              </div>
            )}
            <div className="flex items-baseline justify-between pt-2.5 border-t border-[#f1f3f6]">
              <span className="text-sm font-semibold text-[#0f172a]">
                Total to pay
              </span>
              <div className="text-right">
                {method === 'NGN' ? (
                  <>
                    <p className="text-base font-bold font-mono text-[#0f172a] tabular-nums">
                      ₦{amountNgn.toLocaleString('en-US')}
                    </p>
                    <p className="text-xs text-[#525d6d] tabular-nums">
                      ≈ ${rawAmount.toFixed(2)} · Settles in tUSDT
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-base font-bold font-mono text-[#0f172a] tabular-nums">
                      {netAmount.toFixed(2)} {method}
                    </p>
                    <p className="text-xs text-[#525d6d] tabular-nums">
                      ≈ {formatFiat(netAmount, currency, fx.rates)}
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="px-6 pb-2">
              <div
                role="alert"
                className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-xs text-[#991b1b] flex items-center justify-between gap-2"
              >
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  aria-label="Dismiss error"
                  className="shrink-0 inline-flex h-5 w-5 items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Action or Receipt */}
          <div className="border-t border-[#f1f3f6] px-6 py-5">
            {!paidTx ? (
              method === 'NGN' ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={paying}
                    onClick={() => void handlePayWithNaira()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {paying ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CreditCard className="h-4 w-4" />
                    )}
                    <span>
                      {paying
                        ? payingLabel || 'Processing…'
                        : `Pay ₦${amountNgn.toLocaleString('en-US')}`}
                    </span>
                  </button>
                  <p className="text-center text-[11.5px] text-[#64748b]">
                    Pay by Card, Bank Transfer, USSD, or OPay · No TekPay login required.
                  </p>
                </div>
              ) : address ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={paying}
                    onClick={() => void handlePayWithWallet()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {paying ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" />
                    )}
                    <span>
                      {paying
                        ? payingLabel || 'Processing payment…'
                        : `Pay ${netAmount.toFixed(2)} ${method}`}
                    </span>
                  </button>
                  <p className="text-center text-[11.5px] text-[#64748b]">
                    Includes TekPay buyer protection (60-min auto-refund).
                  </p>
                </div>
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
                    <span>Connect wallet to pay with {method}</span>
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
                      onClick={() => setMethod('NGN')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3 py-2 text-xs font-semibold text-[#0f4c81] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      <span>Pay with Naira</span>
                    </button>
                  </div>
                  <p className="text-center text-[11px] text-[#64748b]">
                    No crypto wallet? Tap <button type="button" onClick={() => setMethod('NGN')} className="font-semibold text-[#0f4c81] hover:underline cursor-pointer">Pay with Naira</button> to check out as a guest.
                  </p>
                </div>
              )
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-4 py-3 text-xs">
                  <p className="font-semibold text-emerald-800 flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Payment confirmed on ME Network</span>
                  </p>
                  {paidChannel && (
                    <p className="mt-0.5 text-[11px] text-emerald-700">
                      {paidChannel}
                    </p>
                  )}
                  <p className="mt-1.5 font-mono text-[11px] text-[#334155] break-all">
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
                ← Back to TekPay
              </Link>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
