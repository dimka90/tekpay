'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Code2,
  Copy,
  ExternalLink,
  X,
} from 'lucide-react';
import { HtmlCodeBlock } from '@/components/html-code-block';
import type { MerchantShop } from '@/lib/shops';

type EmbedCodeFormat = 'html' | 'react' | 'link';
type EmbedButtonStyle = 'dark' | 'light' | 'outline';
type EmbedRailGroup = 'fiat' | 'crosschain' | 'me';

interface ShopEmbedStudioProps {
  shop: MerchantShop;
  ngnRate: number;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function ShopEmbedStudio({ shop, ngnRate }: ShopEmbedStudioProps) {
  const hasProducts = shop.products.length > 0;
  const [sourceMode, setSourceMode] = useState<'product' | 'custom'>(
    hasProducts ? 'product' : 'custom'
  );
  const [selectedProductId, setSelectedProductId] = useState<string>(
    shop.products[0]?.id || ''
  );
  const [customItemName, setCustomItemName] = useState<string>(shop.name);
  const [customAmount, setCustomAmount] = useState<string>('15.00');

  const [railGroup, setRailGroup] = useState<EmbedRailGroup>('fiat');
  const [crossChainToken, setCrossChainToken] = useState<'BSC' | 'TRON'>('BSC');
  const [meWalletToken, setMeWalletToken] = useState<'tUSDT' | 'MEC'>(
    shop.defaultToken === 'MEC' ? 'MEC' : 'tUSDT'
  );
  const [buttonStyle, setButtonStyle] = useState<EmbedButtonStyle>('dark');
  const [customLabel, setCustomLabel] = useState<string>('');
  const [labelTouched, setLabelTouched] = useState(false);

  const [codeFormat, setCodeFormat] = useState<EmbedCodeFormat>('html');
  const [copied, setCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Sync when merchant switches between shops
  useEffect(() => {
    const first = shop.products[0];
    setSourceMode(first ? 'product' : 'custom');
    setSelectedProductId(first?.id || '');
    setCustomItemName(shop.name);
    setMeWalletToken(shop.defaultToken === 'MEC' ? 'MEC' : 'tUSDT');
    setLabelTouched(false);
    setCustomLabel('');
  }, [shop.id, shop.name, shop.defaultToken, shop.products]);

  useEffect(() => {
    if (!previewOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [previewOpen]);

  const activeProduct =
    shop.products.find((p) => p.id === selectedProductId) ||
    shop.products[0] ||
    null;

  const itemName =
    sourceMode === 'product' && activeProduct
      ? activeProduct.name
      : customItemName.trim() || shop.name;

  const amountNum = useMemo(() => {
    const raw =
      sourceMode === 'product' && activeProduct
        ? activeProduct.usdPrice
        : Number(customAmount);
    if (!Number.isFinite(raw) || raw < 1) return 1;
    return raw;
  }, [sourceMode, activeProduct, customAmount]);

  const amountStr = amountNum.toFixed(2);
  const ngnEst = Math.round(amountNum * (ngnRate > 0 ? ngnRate : 1380));

  const dataToken =
    railGroup === 'fiat'
      ? 'NGN'
      : railGroup === 'crosschain'
        ? crossChainToken
        : meWalletToken;

  const defaultButtonLabel = `Pay ${itemName} · $${amountStr}`;
  const buttonLabel =
    labelTouched && customLabel.trim().length > 0
      ? customLabel.trim()
      : defaultButtonLabel;

  const embedHost = 'https://tekpay.up.railway.app';
  const orderCode =
    sourceMode === 'product' && activeProduct
      ? `SHOP-${activeProduct.id.replace(/[^a-zA-Z0-9]/g, '').slice(-5).toUpperCase() || 'ITEM1'}`
      : `SHOP-${shop.slug.replace(/[^a-zA-Z0-9]/g, '').slice(0, 5).toUpperCase() || 'PAY01'}`;

  const directPayUrl = useMemo(() => {
    const q = new URLSearchParams({
      merchant: shop.ownerWallet,
      shopName: shop.name,
      amount: amountStr,
      token: dataToken,
      promo: 'none',
      item: itemName,
    });
    return `${embedHost}/pay/${orderCode}?${q.toString()}`;
  }, [shop.ownerWallet, shop.name, amountStr, dataToken, itemName, orderCode]);

  const previewIframeUrl = useMemo(() => {
    const q = new URLSearchParams({
      merchant: shop.ownerWallet,
      shopName: shop.name,
      amount: amountStr,
      token: dataToken,
      promo: 'none',
      item: itemName,
      embed: '1',
    });
    return `/pay/${orderCode}?${q.toString()}`;
  }, [shop.ownerWallet, shop.name, amountStr, dataToken, itemName, orderCode]);

  const htmlSnippet = useMemo(() => {
    return `<script src="${embedHost}/checkout.js" async></script>
<button
  data-tekpay-checkout
  data-merchant="${escapeAttr(shop.ownerWallet)}"
  data-shop-name="${escapeAttr(shop.name)}"
  data-amount="${amountStr}"
  data-token="${dataToken}"
  data-item="${escapeAttr(itemName)}"
  data-style="${buttonStyle}"
  data-promo="none"
>
  ${escapeHtmlText(buttonLabel)}
</button>`;
  }, [shop.ownerWallet, shop.name, amountStr, dataToken, itemName, buttonStyle, buttonLabel]);

  const reactSnippet = useMemo(() => {
    return `import Script from 'next/script';

export function TekPayCheckoutButton() {
  return (
    <>
      <Script src="${embedHost}/checkout.js" strategy="afterInteractive" />
      <button
        type="button"
        data-tekpay-checkout
        data-merchant="${escapeAttr(shop.ownerWallet)}"
        data-shop-name="${escapeAttr(shop.name)}"
        data-amount="${amountStr}"
        data-token="${dataToken}"
        data-item="${escapeAttr(itemName)}"
        data-style="${buttonStyle}"
        data-promo="none"
      >
        ${escapeHtmlText(buttonLabel)}
      </button>
    </>
  );
}`;
  }, [shop.ownerWallet, shop.name, amountStr, dataToken, itemName, buttonStyle, buttonLabel]);

  const activeCopyText =
    codeFormat === 'html'
      ? htmlSnippet
      : codeFormat === 'react'
        ? reactSnippet
        : directPayUrl;

  async function copyActiveOutput() {
    try {
      await navigator.clipboard.writeText(activeCopyText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  const previewBtnClass =
    buttonStyle === 'light'
      ? 'bg-white text-[#0f172a] border border-[#d7dfe9] shadow-[0_1px_3px_rgba(15,23,42,0.08)] hover:bg-[#f8fafc]'
      : buttonStyle === 'outline'
        ? 'bg-transparent text-[#0d1117] border-[1.5px] border-[#0d1117] hover:bg-[#0d1117]/[0.04]'
        : 'bg-[#0d1117] text-white border border-[#0d1117] shadow-[0_2px_10px_rgba(13,17,23,0.18)] hover:bg-[#1f2937]';

  const previewArrowClass =
    buttonStyle === 'dark' ? 'text-[#38bdf8]' : 'text-[#0f4c81]';

  return (
    <>
      <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-[#f1f3f6] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0f172a] flex items-center gap-1.5">
              <Code2 className="h-4 w-4 text-[#0f4c81]" />
              <span>Embed checkout on your website</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Customize your button, test checkout live, and drop it into any site.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Embed output format"
            className="inline-grid grid-cols-3 rounded-lg bg-[#eef1f5] p-0.5 text-xs"
          >
            {(
              [
                { id: 'html', label: 'HTML' },
                { id: 'react', label: 'React' },
                { id: 'link', label: 'Pay link' },
              ] as const
            ).map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                role="tab"
                aria-selected={codeFormat === fmt.id}
                onClick={() => {
                  setCodeFormat(fmt.id);
                  setCopied(false);
                }}
                className={`rounded-md px-3 py-1 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  codeFormat === fmt.id
                    ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                    : 'text-[#525d6d] hover:text-[#0f172a]'
                }`}
              >
                {fmt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Split Controls + Interactive Stage */}
        <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Controls Column */}
          <div className="lg:col-span-5 space-y-4">
            {/* Item / Price Source */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#525d6d]">
                  Checkout item
                </span>
                {hasProducts && (
                  <div
                    role="group"
                    aria-label="Checkout item source"
                    className="inline-grid grid-cols-2 rounded-md bg-[#eef1f5] p-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      aria-pressed={sourceMode === 'product'}
                      onClick={() => setSourceMode('product')}
                      className={`rounded px-2 py-0.5 font-semibold cursor-pointer transition-colors ${
                        sourceMode === 'product'
                          ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                          : 'text-[#525d6d]'
                      }`}
                    >
                      Catalog
                    </button>
                    <button
                      type="button"
                      aria-pressed={sourceMode === 'custom'}
                      onClick={() => setSourceMode('custom')}
                      className={`rounded px-2 py-0.5 font-semibold cursor-pointer transition-colors ${
                        sourceMode === 'custom'
                          ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                          : 'text-[#525d6d]'
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                )}
              </div>

              {sourceMode === 'product' && activeProduct ? (
                shop.products.length > 1 ? (
                  <select
                    aria-label="Select product"
                    value={activeProduct.id}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-[#dfe5ee] bg-[#f8f9fb] px-3 text-xs font-medium text-[#0f172a] focus:bg-white focus:border-[#0d1117] focus:outline-none cursor-pointer"
                  >
                    {shop.products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — ${p.usdPrice.toFixed(2)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="rounded-xl bg-[#f8f9fb] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#0f172a] truncate">
                      {activeProduct.name}
                    </span>
                    <span className="font-sans font-bold text-[#0f172a] tabular-nums shrink-0">
                      ${activeProduct.usdPrice.toFixed(2)}
                    </span>
                  </div>
                )
              ) : (
                <div className="grid grid-cols-12 gap-2">
                  <input
                    type="text"
                    aria-label="Custom item name"
                    value={customItemName}
                    onChange={(e) => setCustomItemName(e.target.value)}
                    placeholder="Item or service name"
                    className="col-span-7 h-10 rounded-xl border border-[#dfe5ee] bg-[#f8f9fb] px-3 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                  />
                  <div className="col-span-5 flex h-10 items-center rounded-xl border border-[#dfe5ee] bg-[#f8f9fb] px-2.5 focus-within:bg-white focus-within:border-[#0d1117]">
                    <span className="text-xs font-semibold text-[#64748b] mr-1">
                      $
                    </span>
                    <input
                      type="number"
                      aria-label="Custom amount in USD"
                      min="1"
                      step="0.5"
                      value={customAmount}
                      onChange={(e) => setCustomAmount(e.target.value)}
                      className="w-full min-w-0 border-0 bg-transparent text-xs font-sans font-bold text-[#0f172a] tabular-nums focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Default Payment Method */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#525d6d]">
                  Default payment tab
                </span>
                {railGroup === 'crosschain' && (
                  <div
                    role="group"
                    aria-label="Crypto chain"
                    className="inline-grid grid-cols-2 rounded-md bg-[#eef1f5] p-0.5 text-[11px]"
                  >
                    {(
                      [
                        { id: 'BSC', label: 'BNB' },
                        { id: 'TRON', label: 'TRON' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={crossChainToken === opt.id}
                        onClick={() => setCrossChainToken(opt.id)}
                        className={`rounded px-2 py-0.5 font-semibold cursor-pointer ${
                          crossChainToken === opt.id
                            ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                            : 'text-[#525d6d]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
                {railGroup === 'me' && (
                  <div
                    role="group"
                    aria-label="ME Wallet token"
                    className="inline-grid grid-cols-2 rounded-md bg-[#eef1f5] p-0.5 text-[11px]"
                  >
                    {(['tUSDT', 'MEC'] as const).map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        aria-pressed={meWalletToken === sym}
                        onClick={() => setMeWalletToken(sym)}
                        className={`rounded px-2 py-0.5 font-semibold cursor-pointer ${
                          meWalletToken === sym
                            ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                            : 'text-[#525d6d]'
                        }`}
                      >
                        {sym}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div
                role="group"
                aria-label="Default payment method"
                className="grid grid-cols-3 rounded-xl bg-[#f3f5f8] p-1 text-xs gap-0.5"
              >
                {(
                  [
                    { id: 'fiat', label: 'Bank & MoMo' },
                    { id: 'crosschain', label: 'BNB / TRON' },
                    { id: 'me', label: 'ME Wallet' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={railGroup === opt.id}
                    onClick={() => setRailGroup(opt.id)}
                    className={`rounded-lg py-1.5 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      railGroup === opt.id
                        ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                        : 'text-[#525d6d] hover:text-[#0f172a]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Button Style */}
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-[#525d6d]">
                Button style
              </span>
              <div
                role="group"
                aria-label="Button style"
                className="grid grid-cols-3 rounded-xl bg-[#f3f5f8] p-1 text-xs gap-0.5"
              >
                {(
                  [
                    { id: 'dark', label: 'Dark' },
                    { id: 'light', label: 'Light' },
                    { id: 'outline', label: 'Outline' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    aria-pressed={buttonStyle === st.id}
                    onClick={() => setButtonStyle(st.id)}
                    className={`rounded-lg py-1.5 font-semibold transition-colors cursor-pointer ${
                      buttonStyle === st.id
                        ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                        : 'text-[#525d6d] hover:text-[#0f172a]'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Button Label */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="embed-button-label"
                  className="text-xs font-semibold text-[#525d6d]"
                >
                  Button label
                </label>
                {labelTouched && (
                  <button
                    type="button"
                    onClick={() => {
                      setLabelTouched(false);
                      setCustomLabel('');
                    }}
                    className="text-[11px] font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
              <input
                id="embed-button-label"
                type="text"
                value={labelTouched ? customLabel : defaultButtonLabel}
                onChange={(e) => {
                  setLabelTouched(true);
                  setCustomLabel(e.target.value);
                }}
                placeholder={defaultButtonLabel}
                className="h-10 w-full rounded-xl border border-[#dfe5ee] bg-[#f8f9fb] px-3 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:outline-none"
              />
            </div>
          </div>

          {/* Interactive Live Preview Stage */}
          <div className="lg:col-span-7 flex flex-col">
            <div className="flex-1 rounded-2xl bg-[#f8f9fb] bg-[radial-gradient(#dbe2ec_1px,transparent_1px)] [background-size:16px_16px] p-5 sm:p-6 flex flex-col items-center justify-center gap-3.5 min-h-[268px]">
              <div className="w-full max-w-[320px] rounded-2xl bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,0.08)] text-center space-y-4">
                <div>
                  <p className="text-[11.5px] font-medium text-[#64748b] truncate">
                    {shop.name}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[#0f172a] truncate">
                    {itemName}
                  </p>
                  <p className="mt-1.5 text-2xl font-bold tracking-[-0.03em] text-[#0f172a] font-sans tabular-nums">
                    ${amountStr}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[#64748b] tabular-nums">
                    ≈ ₦{ngnEst.toLocaleString('en-US')}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${previewBtnClass}`}
                >
                  <span className="truncate">{buttonLabel}</span>
                  <ArrowRight className={`h-3.5 w-3.5 shrink-0 ${previewArrowClass}`} />
                </button>

                <p className="text-[11px] text-[#64748b]">
                  Bank &amp; MoMo · BNB · TRON · ME Network
                </p>
              </div>

              <p className="text-[11.5px] font-medium text-[#64748b] text-center">
                Click the button above to test the live checkout modal
              </p>
            </div>
          </div>
        </div>

        {/* Synchronized Output Block */}
        <div className="px-5 sm:px-6 pb-6">
          {codeFormat === 'html' ? (
            <HtmlCodeBlock
              code={htmlSnippet}
              filename={`${shop.slug || 'shop'}-checkout.html`}
              langLabel="HTML"
              onCopy={() => void copyActiveOutput()}
              copied={copied}
            />
          ) : codeFormat === 'react' ? (
            <HtmlCodeBlock
              code={reactSnippet}
              filename="TekPayCheckoutButton.tsx"
              langLabel="TSX"
              onCopy={() => void copyActiveOutput()}
              copied={copied}
            />
          ) : (
            <div className="rounded-xl bg-[#f8f9fb] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0f172a]">
                  Hosted checkout link
                </span>
                <span className="text-[11.5px] text-[#64748b]">
                  Share on WhatsApp, Instagram bio, or X — no code required
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="flex-1 min-w-0 rounded-xl bg-white px-3.5 py-2.5 font-mono text-xs text-[#0f172a] truncate shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  {directPayUrl}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void copyActiveOutput()}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copied ? 'Copied' : 'Copy link'}</span>
                  </button>
                  <a
                    href={previewIframeUrl.replace('&embed=1', '')}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc] transition-colors"
                  >
                    <span>Open</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Live Test Checkout Modal (exact match to checkout.js modal experience) */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d1117]/55 backdrop-blur-[3px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Live checkout preview"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewOpen(false);
          }}
        >
          <div className="w-full max-w-[460px] h-[min(680px,92dvh)] rounded-2xl border border-[#e5e7eb] bg-white shadow-[0_24px_60px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#f1f5f9]">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[#0f172a]">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-[#38bdf8]"
                />
                <span>TekPay Checkout · Live preview</span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                aria-label="Close checkout preview"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white text-[#475569] hover:text-[#0f172a] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <iframe
              src={previewIframeUrl}
              title="TekPay Checkout Preview"
              className="w-full flex-1 border-0 bg-[#f8f9fb]"
            />
          </div>
        </div>
      )}
    </>
  );
}
