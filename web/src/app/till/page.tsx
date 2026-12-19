'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Maximize2,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Store,
  Wallet,
  X,
} from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { TekPayMark } from '@/components/tekpay-logo';
import { WorkspaceShell } from '@/components/workspace-shell';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat, type DisplayCurrency } from '@/lib/fx';
import { VERIFIED_MERCHANTS } from '@/lib/me-network';
import type { MerchantShop } from '@/lib/shops';
import { fetchAndSyncMyShops } from '@/lib/local-shops-cache';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];

const CANONICAL_ORIGIN = 'https://tekpay.up.railway.app';
const PRESET_AMOUNTS = ['5', '10', '25', '50', '100'] as const;

/**
 * Genuine ISO/IEC 18004 scannable QR code rendered as a crisp vector SVG
 * directly from the live /pay/[orderId] checkout URL.
 */
function ScannableQrCode({
  value,
  sizeClass = 'h-52 w-52',
}: {
  value: string;
  sizeClass?: string;
}) {
  const matrix = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    const cells: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (qr.modules.get(y, x)) {
          cells.push({ x, y });
        }
      }
    }
    return { size, cells };
  }, [value]);

  const quietZone = 2;
  const viewSize = matrix.size + quietZone * 2;

  return (
    <div className="inline-block rounded-2xl bg-[#f8f9fb] p-3">
      <div className="rounded-xl bg-white p-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.06)]">
        <svg
          viewBox={`0 0 ${viewSize} ${viewSize}`}
          className={`${sizeClass} block`}
          shapeRendering="crispEdges"
          role="img"
          aria-label={`Scannable TekPay checkout QR code for ${value}`}
        >
          <rect width={viewSize} height={viewSize} fill="#ffffff" />
          {matrix.cells.map((cell) => (
            <rect
              key={`${cell.x}-${cell.y}`}
              x={cell.x + quietZone}
              y={cell.y + quietZone}
              width={1}
              height={1}
              fill="#0d1117"
            />
          ))}
        </svg>
      </div>
    </div>
  );
}

export default function MerchantTillPage() {
  const {
    address,
    email,
    authMode,
    currency,
    setCurrency,
    fx,
    connectWithPrivy,
  } = useTekPayWallet();

  const demoMerchant = VERIFIED_MERCHANTS[0];
  const isSignedInUser = Boolean(address && authMode !== 'guest');

  // Signed-in user's created shops, @tag, and live ME ID verification
  const [myShops, setMyShops] = useState<MerchantShop[]>([]);
  const [myHandle, setMyHandle] = useState<string | null>(null);
  const [myMeId, setMyMeId] = useState<string | null>(null);
  const [myVerified, setMyVerified] = useState(false);

  // Selected target: either a created shop's `id` or `'personal'`
  const [selectedTarget, setSelectedTarget] = useState<string>('personal');
  const [selectedProdId, setSelectedProdId] = useState<string | null>(null);

  const [origin, setOrigin] = useState(CANONICAL_ORIGIN);
  const [item, setItem] = useState('In-Store Counter Purchase');
  const [amountInput, setAmountInput] = useState('25');
  const [token, setToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [includePromo, setIncludePromo] = useState(true);
  const [orderSeq, setOrderSeq] = useState(101);
  const [copied, setCopied] = useState(false);
  const [customerViewOpen, setCustomerViewOpen] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!customerViewOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setCustomerViewOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [customerViewOpen]);

  useEffect(() => {
    if (!isSignedInUser || !address) {
      setMyShops([]);
      setMyHandle(null);
      setMyMeId(null);
      setMyVerified(false);
      setSelectedTarget('personal');
      return;
    }

    let alive = true;

    Promise.all([
      fetchAndSyncMyShops(address),
      fetch(`/api/handles?wallet=${encodeURIComponent(address)}`, {
        cache: 'no-store',
      })
        .then((r) => r.json())
        .catch(() => null),
      fetch(`/api/me/did?query=${encodeURIComponent(address)}`, {
        cache: 'no-store',
      })
        .then((r) => r.json())
        .catch(() => null),
    ]).then(([shopsList, handleData, didData]) => {
      if (!alive) return;
      setMyShops(shopsList);
      if (shopsList.length > 0) {
        setSelectedTarget(shopsList[0].id);
        setToken(shopsList[0].defaultToken);
      } else {
        setSelectedTarget('personal');
      }

      if (handleData?.found && handleData.record?.handle) {
        setMyHandle(handleData.record.handle);
      } else {
        setMyHandle(null);
      }
      if (didData?.verified && didData.profile?.meId) {
        setMyVerified(true);
        setMyMeId(String(didData.profile.meId));
      } else {
        setMyVerified(false);
        setMyMeId(null);
      }
    });

    return () => {
      alive = false;
    };
  }, [isSignedInUser, address]);

  const activeShop =
    selectedTarget !== 'personal'
      ? myShops.find((s) => s.id === selectedTarget) || null
      : null;

  const personalLabel = myHandle
    ? `@${myHandle}`
    : email
      ? email.split('@')[0]
      : 'My TekPay Wallet';

  const receiverWallet = isSignedInUser && address ? address : demoMerchant.wallet;
  const isKolaWallet =
    receiverWallet.toLowerCase() === demoMerchant.wallet.toLowerCase();

  const receiverName = isSignedInUser
    ? activeShop
      ? activeShop.name
      : personalLabel
    : demoMerchant.name;

  const receiverMeId = isSignedInUser ? myMeId : demoMerchant.meId;
  const receiverVerified = isSignedInUser ? myVerified : true;

  const numericAmount = Math.max(0.5, Number(amountInput) || 0);
  const ngnRate = fx.switchOnrampRate || fx.rates.NGN || 0;
  const ngnEstimate = ngnRate > 0 ? Math.round(numericAmount * ngnRate) : 0;
  const orderId = `TILL-${orderSeq}`;
  const cleanItemNote = item.trim() || 'In-Person Payment';

  const queryParams = new URLSearchParams({
    merchant: receiverWallet,
    shopName: receiverName,
    amount: numericAmount.toFixed(2),
    token,
    item: cleanItemNote,
    promo: isKolaWallet && includePromo ? 'HARBOR-WELCOME-15' : 'none',
  });
  if (receiverMeId) {
    queryParams.set('meid', receiverMeId);
  }

  const payPath = `/pay/${orderId}?${queryParams.toString()}`;
  const fullPayUrl = `${origin}${payPath}`;

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(fullPayUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  function handleTargetChange(nextId: string) {
    setSelectedTarget(nextId);
    setSelectedProdId(null);
    const chosen = myShops.find((s) => s.id === nextId);
    if (chosen) {
      setToken(chosen.defaultToken);
    }
  }

  const content = (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#0f172a]">
            QR Till
          </h1>
          <p className="mt-1 text-sm text-[#525d6d]">
            {isSignedInUser
              ? 'Generate an instant counter QR — customers pay via Bank, MoMo, BNB, TRON, or ME Wallet.'
              : 'Try a live scannable counter QR code — sign in to receive payments straight into your wallet.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {isSignedInUser && (
            <Link
              href="/shop"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc] transition-colors"
            >
              <Store className="h-3.5 w-3.5 text-[#0f4c81]" />
              <span>{myShops.length > 0 ? 'My Shops' : 'Create Shop'}</span>
            </Link>
          )}
          {address && (
            <div
              className="hidden sm:flex items-center rounded-lg bg-[#eef1f5] p-0.5"
              role="group"
              aria-label="Display currency"
            >
              {CURRENCIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={currency === c}
                  onClick={() => setCurrency(c)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                    currency === c
                      ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                      : 'text-[#64748b] hover:text-[#0f172a]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Signed-out / Guest clarity banner */}
      {!isSignedInUser && (
        <div className="mb-5 rounded-2xl border border-[#e8ecf2] bg-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#0f172a]">
              Viewing live demo till ({demoMerchant.name})
            </p>
            <p className="text-xs text-[#64748b]">
              Sign in so QR codes pay directly into your own shops or personal wallet.
            </p>
          </div>
          <button
            type="button"
            onClick={connectWithPrivy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer shrink-0"
          >
            <Wallet className="h-3.5 w-3.5" />
            <span>Sign in to use my wallet</span>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch no-print">
        {/* Left: POS Counter Controls */}
        <section className="md:col-span-7 rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] flex flex-col justify-between overflow-hidden">
          <div className="p-5 sm:p-6 space-y-5">
            {/* Shop / Personal Wallet Pill Switcher */}
            {isSignedInUser && (
              <div className="space-y-2.5 pb-5 border-b border-[#eef1f5]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#525d6d]">
                    Receive payment for
                  </span>
                  <Link
                    href="/shop"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0f4c81] hover:underline"
                  >
                    <Plus className="h-3 w-3" />
                    <span>{myShops.length > 0 ? 'Add shop' : 'Create shop'}</span>
                  </Link>
                </div>

                <div
                  role="radiogroup"
                  aria-label="Receiving destination"
                  className="flex flex-wrap gap-2"
                >
                  {myShops.map((shop) => {
                    const active = selectedTarget === shop.id;
                    return (
                      <button
                        key={shop.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => handleTargetChange(shop.id)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0d1117] text-white shadow-[0_1px_2px_rgba(13,17,23,0.16)]'
                            : 'border border-[#dfe5ee] bg-white text-[#525d6d] hover:border-[#c7d1df] hover:text-[#0f172a]'
                        }`}
                      >
                        <Store className="h-3.5 w-3.5 shrink-0" />
                        <span>{shop.name}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedTarget === 'personal'}
                    onClick={() => handleTargetChange('personal')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      selectedTarget === 'personal'
                        ? 'bg-[#0d1117] text-white shadow-[0_1px_2px_rgba(13,17,23,0.16)]'
                        : 'border border-[#dfe5ee] bg-white text-[#525d6d] hover:border-[#c7d1df] hover:text-[#0f172a]'
                    }`}
                  >
                    <Wallet className="h-3.5 w-3.5 shrink-0" />
                    <span>Personal ({personalLabel})</span>
                  </button>
                </div>

                {/* Quick-fill product chips when a created shop is selected */}
                {activeShop && activeShop.products.length > 0 && (
                  <div className="pt-1.5 space-y-1.5">
                    <span className="block text-[11px] font-medium text-[#64748b]">
                      Quick-fill from {activeShop.name}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {activeShop.products.slice(0, 6).map((prod) => {
                        const chosen = selectedProdId === prod.id;
                        return (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() => {
                              setSelectedProdId(prod.id);
                              setItem(prod.name);
                              setAmountInput(String(prod.usdPrice));
                            }}
                            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                              chosen
                                ? 'bg-[#0f4c81] text-white'
                                : 'border border-[#e2e8f0] bg-[#f8f9fb] text-[#0f172a] hover:bg-white hover:border-[#cbd5e1]'
                            }`}
                          >
                            <span>{prod.name}</span>
                            <span className="mx-1 opacity-50">·</span>
                            <span className="font-semibold">
                              ${prod.usdPrice.toFixed(2)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Amount & Settlement Asset */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="till-amount-input"
                  className="text-xs font-semibold text-[#525d6d]"
                >
                  Amount to charge
                </label>
                <div
                  role="group"
                  aria-label="Settlement asset"
                  className="inline-grid grid-cols-2 rounded-lg bg-[#eef1f5] p-0.5"
                >
                  {(['tUSDT', 'MEC'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={token === t}
                      onClick={() => setToken(t)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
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

              <div className="flex items-center rounded-xl border border-[#dfe5ee] bg-white px-3.5 py-2.5 hover:border-[#c7d1df] focus-within:border-[#0d1117] focus-within:ring-[3px] focus-within:ring-[#0d1117]/[0.06] transition-[border-color,box-shadow] duration-150">
                <input
                  id="till-amount-input"
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={amountInput}
                  onChange={(e) => {
                    setSelectedProdId(null);
                    setAmountInput(e.target.value);
                  }}
                  placeholder="0.00"
                  className="w-full min-w-0 border-0 bg-transparent font-sans text-2xl font-bold tracking-[-0.02em] text-[#0f172a] placeholder:text-[#cbd5e1] tabular-nums focus:outline-none"
                />
                <span className="ml-2 shrink-0 rounded-lg bg-[#f3f5f8] px-2.5 py-1 text-xs font-semibold text-[#0f172a]">
                  {token}
                </span>
              </div>

              {/* Balanced One-Tap Presets */}
              <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                {PRESET_AMOUNTS.map((preset) => {
                  const active = amountInput === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setSelectedProdId(null);
                        setAmountInput(preset);
                      }}
                      className={`rounded-lg py-1.5 text-xs font-sans font-semibold tabular-nums transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0d1117] text-white'
                          : 'border border-[#e5e9f0] bg-white text-[#525d6d] hover:border-[#cbd5e1] hover:text-[#0f172a]'
                      }`}
                    >
                      ${preset}
                    </button>
                  );
                })}
              </div>

              {ngnEstimate > 0 && (
                <p className="mt-2 text-xs text-[#64748b] tabular-nums">
                  Customer sees{' '}
                  <span className="font-semibold text-[#0f172a]">
                    {formatFiat(numericAmount, currency, fx.rates)}
                  </span>
                  {currency !== 'NGN' && (
                    <span> · ≈ ₦{ngnEstimate.toLocaleString()}</span>
                  )}
                </p>
              )}
            </div>

            {/* Item / Payment Note */}
            <div>
              <label
                htmlFor="till-item-input"
                className="block text-xs font-semibold text-[#525d6d]"
              >
                Item or payment note
              </label>
              <input
                id="till-item-input"
                type="text"
                value={item}
                onChange={(e) => {
                  setSelectedProdId(null);
                  setItem(e.target.value);
                }}
                placeholder="e.g. Coffee & Pastry Counter Order"
                className="mt-1.5 h-11 w-full rounded-xl border border-[#dfe5ee] bg-white px-3.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#c7d1df] focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.06] focus:outline-none transition-[border-color,box-shadow] duration-150"
              />
            </div>

            {isKolaWallet && (
              <label className="pt-4 border-t border-[#eef1f5] flex items-center justify-between gap-3 text-xs cursor-pointer">
                <div>
                  <p className="font-semibold text-[#0f172a]">
                    Allow 1-per-ME-ID welcome discount (-15%)
                  </p>
                  <p className="text-[#525d6d] mt-0.5">
                    Code <code className="font-mono text-[#0f172a]">HARBOR-WELCOME-15</code> · Sybil-proof on ME Hub
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={includePromo}
                  onChange={(e) => setIncludePromo(e.target.checked)}
                  className="h-4 w-4 accent-[#0d1117] cursor-pointer shrink-0"
                />
              </label>
            )}
          </div>

          {/* Clean Settlement Footer */}
          <div className="border-t border-[#eef1f5] px-5 sm:px-6 py-4 bg-[#fafbfc] flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <span className="text-[#64748b]">
                {isSignedInUser ? 'Payouts → ' : 'Demo merchant → '}
              </span>
              <span className="font-mono font-semibold text-[#0f172a]">
                {receiverWallet.slice(0, 6)}…{receiverWallet.slice(-4)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOrderSeq((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f3f5f8] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#525d6d]" />
              <span>New Order ({orderId})</span>
            </button>
          </div>
        </section>

        {/* Right: Counter QR Standee Card */}
        <section className="md:col-span-5 rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] flex flex-col justify-between overflow-hidden">
          {/* Standee Brand Header */}
          <div className="border-b border-[#eef1f5] bg-[#fafbfc] px-5 py-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <TekPayMark className="h-6 w-6 rounded-md shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0f172a] truncate flex items-center gap-1">
                  <span className="truncate">{receiverName}</span>
                  {receiverVerified && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  )}
                </p>
                <p className="font-mono text-[10.5px] text-[#64748b] truncate">
                  {receiverMeId
                    ? `ME ID #${receiverMeId}`
                    : activeShop
                      ? `/shop/${activeShop.slug}`
                      : `${receiverWallet.slice(0, 6)}…${receiverWallet.slice(-4)}`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/80 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span>Ready</span>
              </span>
              <button
                type="button"
                onClick={() => setCustomerViewOpen(true)}
                aria-label="Open full-screen customer QR display"
                title="Customer display"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white text-[#525d6d] hover:text-[#0f172a] hover:bg-[#f3f5f8] transition-colors cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Center Amount + Live QR */}
          <div className="px-5 py-5 flex flex-col items-center text-center">
            <p className="font-sans text-[28px] leading-tight font-bold tracking-[-0.03em] text-[#0f172a] tabular-nums">
              {formatFiat(numericAmount, currency, fx.rates)}
            </p>
            <p className="mt-0.5 text-xs text-[#525d6d] tabular-nums max-w-[260px] truncate">
              {numericAmount.toFixed(2)} {token} · {cleanItemNote}
            </p>

            <div className="mt-4">
              <ScannableQrCode value={fullPayUrl} />
            </div>

            <p className="mt-3.5 text-[11px] font-medium text-[#64748b]">
              Scan with phone camera ·{' '}
              <span className="font-mono text-[#0f172a]">{orderId}</span>
            </p>
            <p className="mt-1 text-[11px] text-[#94a3b8]">
              Bank &amp; MoMo (10 countries) · BNB · TRON · ME Wallet
            </p>
          </div>

          {/* Standee Action Buttons */}
          <div className="px-5 pb-5 space-y-2">
            <Link
              href={payPath}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>Open Payer Checkout</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void copyShareLink()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc] transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[#64748b]" />
                    <span>Copy link</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setCustomerViewOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc] transition-colors cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5 text-[#0f4c81]" />
                <span>Customer view</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Full-Screen Customer Counter Display & Printable Standee */}
      {customerViewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Customer QR payment display"
          className="fixed inset-0 z-50 grid place-items-center bg-[#0d1117]/60 backdrop-blur-xs p-4"
          onClick={() => setCustomerViewOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-[#e8ecf2] bg-white p-6 sm:p-7 text-center shadow-[0_24px_60px_rgba(15,23,42,0.28)] space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <TekPayMark className="h-7 w-7 rounded-lg shrink-0" />
                <span className="text-sm font-bold text-[#0f172a] truncate">
                  {receiverName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCustomerViewOpen(false)}
                aria-label="Close customer display"
                className="no-print inline-flex h-8 w-8 items-center justify-center rounded-xl text-[#64748b] hover:bg-[#f3f5f8] hover:text-[#0f172a] transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <p className="font-sans text-3xl font-bold tracking-[-0.03em] text-[#0f172a] tabular-nums">
                {formatFiat(numericAmount, currency, fx.rates)}
              </p>
              <p className="mt-1 text-xs text-[#525d6d] tabular-nums">
                {numericAmount.toFixed(2)} {token}
                {currency !== 'NGN' && ngnEstimate > 0
                  ? ` · ≈ ₦${ngnEstimate.toLocaleString()}`
                  : ''}
              </p>
              <p className="mt-1 text-xs font-medium text-[#0f172a]">
                {cleanItemNote}
              </p>
            </div>

            <div className="flex justify-center">
              <ScannableQrCode value={fullPayUrl} sizeClass="h-60 w-60" />
            </div>

            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#0f172a]">
                Scan to pay with TekPay
              </p>
              <p className="text-[11px] text-[#64748b]">
                Bank &amp; MoMo (10 countries) · BNB · TRON · ME Wallet
              </p>
              <p className="font-mono text-[11px] text-[#94a3b8]">{orderId}</p>
            </div>

            <div className="no-print grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc] transition-colors cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-[#525d6d]" />
                <span>Print QR</span>
              </button>
              <button
                type="button"
                onClick={() => void copyShareLink()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Link copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy link</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (address) {
    return (
      <WorkspaceShell activeNav="till" maxWidthClass="max-w-4xl">
        {content}
      </WorkspaceShell>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f9fb] flex flex-col">
      <SiteNav />
      <main
        id="main-content"
        className="mx-auto w-full max-w-4xl px-4 sm:px-6 py-8 sm:py-12 flex-1"
      >
        {content}
      </main>
    </div>
  );
}
