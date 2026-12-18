'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  QrCode,
  RefreshCw,
  Store,
  Wallet,
} from 'lucide-react';
import { SiteNav } from '@/components/site-nav';
import { WorkspaceShell } from '@/components/workspace-shell';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat, type DisplayCurrency } from '@/lib/fx';
import { VERIFIED_MERCHANTS } from '@/lib/me-network';
import type { MerchantShop } from '@/lib/shops';

const CURRENCIES: DisplayCurrency[] = ['USD', 'EUR', 'NGN'];

const CANONICAL_ORIGIN = 'https://tekpay.up.railway.app';
const PRESET_AMOUNTS = ['5', '15', '25', '50'] as const;

type ReceiverSelection =
  | { kind: 'personal' }
  | { kind: 'shop'; shopId: string }
  | { kind: 'custom' };

/**
 * Genuine ISO/IEC 18004 scannable QR code rendered as a crisp vector SVG
 * directly from the live /pay/[orderId] checkout URL.
 */
function ScannableQrCode({ value }: { value: string }) {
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
    <div className="rounded-2xl border border-[#e8ecf2] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <svg
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        className="h-52 w-52 block"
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

  // Signed-in user's shops (multi-shop!), @tag, and live ME ID verification
  const [myShops, setMyShops] = useState<MerchantShop[]>([]);
  const [myHandle, setMyHandle] = useState<string | null>(null);
  const [myMeId, setMyMeId] = useState<string | null>(null);
  const [myVerified, setMyVerified] = useState(false);

  // Flexible receiver mode: any of user's shops, personal wallet, or custom label/wallet
  const [selection, setSelection] = useState<ReceiverSelection>({ kind: 'personal' });
  const [customLabel, setCustomLabel] = useState('');
  const [customWallet, setCustomWallet] = useState('');

  const [origin, setOrigin] = useState(CANONICAL_ORIGIN);
  const [item, setItem] = useState('In-Store Counter Purchase');
  const [amountInput, setAmountInput] = useState('25');
  const [token, setToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [includePromo, setIncludePromo] = useState(true);
  const [orderSeq, setOrderSeq] = useState(101);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!isSignedInUser || !address) {
      setMyShops([]);
      setMyHandle(null);
      setMyMeId(null);
      setMyVerified(false);
      setSelection({ kind: 'personal' });
      return;
    }

    let alive = true;

    Promise.all([
      fetch('/api/shops?mine=1', { cache: 'no-store' })
        .then((r) => r.json())
        .catch(() => null),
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
    ]).then(([shopData, handleData, didData]) => {
      if (!alive) return;
      const list: MerchantShop[] = Array.isArray(shopData?.shops)
        ? shopData.shops
        : shopData?.shop
          ? [shopData.shop]
          : [];
      setMyShops(list);
      if (list.length > 0) {
        setSelection({ kind: 'shop', shopId: list[0].id });
        setToken(list[0].defaultToken);
      } else {
        setSelection({ kind: 'personal' });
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
    selection.kind === 'shop'
      ? myShops.find((s) => s.id === selection.shopId) || null
      : null;

  const customWalletValid = /^0x[a-fA-F0-9]{40}$/.test(customWallet.trim());
  const customWalletError =
    selection.kind === 'custom' &&
    customWallet.trim().length > 0 &&
    !customWalletValid;

  const personalLabel = myHandle
    ? `@${myHandle}`
    : email
      ? email.split('@')[0]
      : 'My TekPay Wallet';

  const receiverWallet = isSignedInUser && address
    ? selection.kind === 'custom' && customWalletValid
      ? customWallet.trim()
      : address
    : demoMerchant.wallet;

  const isKolaWallet =
    receiverWallet.toLowerCase() === demoMerchant.wallet.toLowerCase();

  const receiverName = isSignedInUser
    ? selection.kind === 'shop' && activeShop
      ? activeShop.name
      : selection.kind === 'custom'
        ? customLabel.trim() || 'Custom Counter Till'
        : personalLabel
    : demoMerchant.name;

  const usingOwnWallet =
    isSignedInUser &&
    address &&
    receiverWallet.toLowerCase() === address.toLowerCase();

  const receiverMeId = isSignedInUser
    ? usingOwnWallet
      ? myMeId
      : null
    : demoMerchant.meId;
  const receiverVerified = isSignedInUser
    ? Boolean(usingOwnWallet && myVerified)
    : true;

  const numericAmount = Math.max(0.5, Number(amountInput) || 0);
  const orderId = `TILL-${orderSeq}`;

  const queryParams = new URLSearchParams({
    merchant: receiverWallet,
    shopName: receiverName,
    amount: numericAmount.toFixed(2),
    token,
    item: item.trim() || 'In-Person Payment',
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

  function handleSelectShop(shop: MerchantShop) {
    setSelection({ kind: 'shop', shopId: shop.id });
    setToken(shop.defaultToken);
  }

  const content = (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#0f172a]">
            QR Till
          </h1>
          <p className="mt-1 text-sm text-[#525d6d]">
            {isSignedInUser
              ? 'Switch between your shops, personal wallet, or a custom counter label to collect by QR.'
              : 'Try a live scannable ME Network counter QR code — sign in to receive into your own wallet or shops.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {isSignedInUser && (
            <Link
              href="/shop"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f4c81] hover:underline"
            >
              <Store className="h-3.5 w-3.5" />
              <span>{myShops.length > 0 ? 'Manage My Shops' : 'Create My Shop'}</span>
            </Link>
          )}
          {address && (
            <div
              className="hidden sm:flex items-center rounded-lg bg-[#f3f5f8] p-0.5"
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
        <div className="mb-5 rounded-2xl border border-[#e8ecf2] bg-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#0f172a]">
              Viewing live demo till ({demoMerchant.name})
            </p>
            <p className="text-xs text-[#64748b]">
              Sign in to generate QR codes for your personal wallet, any of your shops, or a custom branch label.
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

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
        {/* Counter Controls */}
        <section className="md:col-span-7 rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] flex flex-col justify-between overflow-hidden">
          <div className="p-5 sm:p-6 space-y-5">
            {/* Flexible Receiver Switcher (Multi-shop + Personal + Custom) */}
            {isSignedInUser && (
              <div className="space-y-3 pb-4 border-b border-[#f1f3f6]">
                <span className="block text-xs font-semibold text-[#525d6d]">
                  Receive payment as
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {myShops.map((shop) => {
                    const active =
                      selection.kind === 'shop' && selection.shopId === shop.id;
                    return (
                      <button
                        key={shop.id}
                        type="button"
                        onClick={() => handleSelectShop(shop)}
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0d1117] text-white'
                            : 'bg-[#f3f5f8] text-[#525d6d] hover:text-[#0f172a]'
                        }`}
                      >
                        {shop.name}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setSelection({ kind: 'personal' })}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      selection.kind === 'personal'
                        ? 'bg-[#0d1117] text-white'
                        : 'bg-[#f3f5f8] text-[#525d6d] hover:text-[#0f172a]'
                    }`}
                  >
                    Personal ({personalLabel})
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelection({ kind: 'custom' })}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      selection.kind === 'custom'
                        ? 'bg-[#0d1117] text-white'
                        : 'bg-[#f3f5f8] text-[#525d6d] hover:text-[#0f172a]'
                    }`}
                  >
                    Custom label
                  </button>
                </div>

                {/* Quick-fill product chips when a shop is active */}
                {activeShop && activeShop.products.length > 0 && (
                  <div className="pt-1 space-y-1.5">
                    <span className="block text-[11px] font-medium text-[#64748b]">
                      Quick fill from {activeShop.name}:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {activeShop.products.slice(0, 6).map((prod) => (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => {
                            setItem(prod.name);
                            setAmountInput(String(prod.usdPrice));
                          }}
                          className="rounded-lg border border-[#e5e9f0] bg-[#fafbfc] px-2.5 py-1 text-[11.5px] font-medium text-[#0f172a] hover:bg-[#f3f5f8] transition-colors cursor-pointer"
                        >
                          {prod.name} ·{' '}
                          <span className="font-mono font-semibold">
                            ${prod.usdPrice.toFixed(2)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Custom label & optional alternate payout wallet */}
                {selection.kind === 'custom' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label
                        htmlFor="till-custom-label"
                        className="block text-[11.5px] font-semibold text-[#525d6d]"
                      >
                        Branch or counter name
                      </label>
                      <input
                        id="till-custom-label"
                        type="text"
                        value={customLabel}
                        onChange={(e) => setCustomLabel(e.target.value)}
                        placeholder="e.g. Lekki Pop-Up Stall"
                        className="mt-1 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="till-custom-wallet"
                        className="block text-[11.5px] font-semibold text-[#525d6d]"
                      >
                        Payout wallet{' '}
                        <span className="font-normal text-[#94a3b8]">(optional)</span>
                      </label>
                      <input
                        id="till-custom-wallet"
                        type="text"
                        value={customWallet}
                        onChange={(e) => setCustomWallet(e.target.value)}
                        placeholder="Defaults to your wallet"
                        className="mt-1 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                      />
                      {customWalletError && (
                        <p className="mt-1 text-[11px] text-[#991b1b]">
                          Enter a valid 0x wallet or leave blank to use yours.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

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
                onChange={(e) => setItem(e.target.value)}
                placeholder="e.g. Coffee & Pastry Counter Order"
                className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="till-amount-input"
                  className="block text-xs font-semibold text-[#525d6d]"
                >
                  Amount ({token})
                </label>
                <input
                  id="till-amount-input"
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
                <div className="mt-2 flex items-center gap-1.5">
                  {PRESET_AMOUNTS.map((preset) => {
                    const active = amountInput === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAmountInput(preset)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold font-mono tabular-nums transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0d1117] text-white'
                            : 'bg-[#f3f5f8] text-[#525d6d] hover:text-[#0f172a]'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-semibold text-[#525d6d]">
                  Settlement asset
                </span>
                <div
                  role="group"
                  aria-label="Settlement asset"
                  className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f3f5f8] p-1"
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
                <p className="mt-2 text-xs text-[#525d6d]">
                  Settled via <code className="font-mono text-[11px]">TekPayEscrow</code>
                </p>
              </div>
            </div>

            {/* Counter Settlement Rules */}
            <div className="pt-4 border-t border-[#f1f3f6] space-y-3 text-xs">
              {isKolaWallet && (
                <label className="flex items-center justify-between gap-3 cursor-pointer">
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

              <div
                className={`${
                  isKolaWallet ? 'pt-3 border-t border-[#f1f3f6]' : ''
                } grid grid-cols-2 gap-3`}
              >
                <div>
                  <p className="text-[#525d6d]">
                    {isSignedInUser
                      ? usingOwnWallet
                        ? 'Receiving wallet (yours)'
                        : 'Custom receiving wallet'
                      : 'Demo merchant wallet'}
                  </p>
                  <p className="mt-0.5 font-mono font-semibold text-[#0f172a]">
                    {receiverWallet.slice(0, 6)}…{receiverWallet.slice(-4)}
                  </p>
                </div>
                <div>
                  <p className="text-[#525d6d]">Escrow protection</p>
                  <p className="mt-0.5 font-semibold text-[#0f172a]">
                    60-min auto-refund
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Quiet Hairline Summary Footer */}
          <div className="border-t border-[#f1f3f6] px-5 sm:px-6 py-4 bg-[#fafbfc] flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#525d6d]">
                Payer sees ({currency})
              </p>
              <p className="mt-0.5 text-lg font-bold text-[#0f172a] tabular-nums">
                {formatFiat(numericAmount, currency, fx.rates)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOrderSeq((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f3f5f8] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#525d6d]" />
              <span>New Order ({orderId})</span>
            </button>
          </div>
        </section>

        {/* Live Scannable QR Sheet */}
        <section className="md:col-span-5 rounded-2xl border border-[#e8ecf2] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] flex flex-col items-center justify-between text-center">
          <div className="w-full flex flex-col items-center">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f4c81]">
              {receiverVerified && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
              <span>{receiverName}</span>
            </div>
            <p className="mt-0.5 font-mono text-[11px] text-[#525d6d]">
              {receiverMeId
                ? `ME ID #${receiverMeId}`
                : `${receiverWallet.slice(0, 6)}…${receiverWallet.slice(-4)} · ME Network`}
            </p>

            <div className="mt-4">
              <ScannableQrCode value={fullPayUrl} />
            </div>

            <p className="mt-4 text-xl font-bold text-[#0f172a] font-mono tabular-nums">
              {numericAmount.toFixed(2)} {token}
            </p>
            <p className="mt-0.5 text-xs text-[#525d6d] tabular-nums">
              ≈ {formatFiat(numericAmount, currency, fx.rates)} · {orderId}
            </p>
          </div>

          <div className="mt-5 w-full flex flex-col gap-2">
            <Link
              href={payPath}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>Open Payer Checkout</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => void copyShareLink()}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-4 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                  <span>Payment Link Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#525d6d]" />
                  <span>Copy Shareable Link</span>
                </>
              )}
            </button>
          </div>
        </section>
      </div>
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
