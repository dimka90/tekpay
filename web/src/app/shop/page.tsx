'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Loader2,
  Plus,
  Store,
  Trash2,
  Wallet,
} from 'lucide-react';
import { WorkspaceShell } from '@/components/workspace-shell';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat } from '@/lib/fx';
import type { MerchantShop, ShopProductItem } from '@/lib/shops';

interface DraftProduct {
  id: string;
  name: string;
  description: string;
  usdPrice: string;
  category: string;
  imageUrl: string;
}

function slugify(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
}

const STARTER_PRODUCTS: DraftProduct[] = [
  {
    id: 'starter-1',
    name: 'Signature Service / Item',
    description: 'Fast ME Network escrow checkout with instant on-chain receipt.',
    usdPrice: '15',
    category: 'Featured',
    imageUrl: '',
  },
  {
    id: 'starter-2',
    name: 'Premium Bundle',
    description: 'Pay in tUSDT or MEC with zero chargebacks.',
    usdPrice: '35',
    category: 'Bundles',
    imageUrl: '',
  },
];

export default function MyShopPage() {
  const {
    address,
    email,
    authMode,
    currency,
    fx,
    connectWithPrivy,
  } = useTekPayWallet();

  const [loading, setLoading] = useState(true);
  const [savedShop, setSavedShop] = useState<MerchantShop | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [tagline, setTagline] = useState('');
  const [category, setCategory] = useState('Retail & Goods');
  const [defaultToken, setDefaultToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [products, setProducts] = useState<DraftProduct[]>(STARTER_PRODUCTS);

  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [showEmbed, setShowEmbed] = useState(false);

  // Load merchant's existing shop if signed in
  useEffect(() => {
    if (!address || authMode === 'guest') {
      setLoading(false);
      setSavedShop(null);
      return;
    }
    let alive = true;
    setLoading(true);
    fetch('/api/shops?mine=1', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        if (data?.ok && data.shop) {
          const s = data.shop as MerchantShop;
          setSavedShop(s);
          setName(s.name);
          setSlug(s.slug);
          setSlugTouched(true);
          setTagline(s.tagline);
          setCategory(s.category);
          setDefaultToken(s.defaultToken);
          setProducts(
            s.products.map((p: ShopProductItem) => ({
              id: p.id,
              name: p.name,
              description: p.description || '',
              usdPrice: String(p.usdPrice),
              category: p.category || 'General',
              imageUrl: p.imageUrl || '',
            }))
          );
        } else {
          // Pre-fill a sensible default name from email/address without publishing yet
          const base = email ? `${email.split('@')[0]}'s Shop` : 'My TekPay Shop';
          setName((prev) => prev || base);
          setSlug((prev) => prev || slugify(base));
          setTagline((prev) => prev || 'Pay with ME Network — instant on-chain receipts.');
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [address, authMode, email]);

  function addProductRow() {
    setProducts((prev) => [
      ...prev,
      {
        id: `draft_${Date.now().toString(36)}`,
        name: '',
        description: '',
        usdPrice: '10',
        category: 'General',
        imageUrl: '',
      },
    ]);
  }

  function updateProduct(id: string, patch: Partial<DraftProduct>) {
    setProducts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
    );
  }

  function removeProduct(id: string) {
    setProducts((prev) => (prev.length > 1 ? prev.filter((p) => p.id !== id) : prev));
  }

  async function publishShop(e: FormEvent) {
    e.preventDefault();
    setSaveError(null);
    setSaveNotice(null);

    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }

    const validProducts = products.map((p) => ({
      id: p.id,
      name: p.name.trim(),
      description: p.description.trim(),
      usdPrice: Number(p.usdPrice),
      category: p.category.trim() || 'General',
      imageUrl: p.imageUrl.trim() || null,
    }));

    setSaving(true);
    try {
      const res = await fetch('/api/shops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim() || slugify(name),
          tagline: tagline.trim(),
          category: category.trim() || 'Commerce',
          defaultToken,
          products: validProducts,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setSaveError(data.error || 'Could not publish your shop.');
        return;
      }
      const published = data.shop as MerchantShop;
      setSavedShop(published);
      setSlug(published.slug);
      setSaveNotice(`Shop published! Share /shop/${published.slug} to accept payments straight to your wallet.`);
    } catch {
      setSaveError('Network error while saving your shop. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  const publicUrl =
    savedShop && typeof window !== 'undefined'
      ? `${window.location.origin}/shop/${savedShop.slug}`
      : savedShop
        ? `https://tekpay.up.railway.app/shop/${savedShop.slug}`
        : '';

  const embedSnippet = savedShop
    ? `<script src="https://tekpay.up.railway.app/checkout.js" async></script>
<button
  data-tekpay-checkout
  data-merchant="${savedShop.ownerWallet}"
  data-amount="${savedShop.products[0]?.usdPrice.toFixed(2) || '15.00'}"
  data-token="${savedShop.defaultToken}"
  data-promo="none"
  data-item="${savedShop.products[0]?.name || savedShop.name}"
>
  Pay ${savedShop.name} with TekPay
</button>`
    : '';

  async function copyPublicLink() {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  }

  async function copyEmbedSnippet() {
    if (!embedSnippet) return;
    try {
      await navigator.clipboard.writeText(embedSnippet);
      setCopiedEmbed(true);
      setTimeout(() => setCopiedEmbed(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <WorkspaceShell activeNav="shop" maxWidthClass="max-w-[920px]">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
              My Shop
            </h1>
            <p className="mt-1 text-sm text-[#525d6d]">
              Create your own storefront, list products, and accept ME Network payments directly into your wallet.
            </p>
          </div>
          <Link
            href="/demo-shop"
            className="text-xs font-semibold text-[#0f4c81] hover:underline shrink-0"
          >
            View public Demo Store ↗
          </Link>
        </div>

        {/* Live Published Storefront Share Strip */}
        {savedShop && (
          <div className="rounded-2xl border border-[#e8ecf2] bg-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Your storefront is live</span>
              </p>
              <p className="mt-0.5 text-xs font-mono text-[#0f172a] truncate">
                {publicUrl}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void copyPublicLink()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
              >
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-[#64748b]" />
                )}
                <span>{copiedLink ? 'Link copied' : 'Copy link'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowEmbed((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
              >
                <Code2 className="h-3.5 w-3.5 text-[#0f4c81]" />
                <span>{showEmbed ? 'Hide embed' : 'Embed button'}</span>
              </button>
              <Link
                href={`/shop/${savedShop.slug}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors"
              >
                <span>Open shop</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>

            {showEmbed && (
              <div className="w-full pt-3 mt-1 border-t border-[#f1f3f6] space-y-2">
                <div className="flex items-center justify-between text-xs text-[#525d6d]">
                  <span>Paste this into any website to accept payments directly into your wallet:</span>
                  <button
                    type="button"
                    onClick={() => void copyEmbedSnippet()}
                    className="font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                  >
                    {copiedEmbed ? 'Copied' : 'Copy snippet'}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-xl bg-[#0d1117] p-3.5 text-[11.5px] font-mono text-slate-200 leading-relaxed">
                  {embedSnippet}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Auth Gate for Guests / Signed-Out Visitors */}
        {!address || authMode === 'guest' ? (
          <section className="rounded-2xl border border-[#e8ecf2] bg-white p-8 text-center space-y-4">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#f3f5f8] text-[#0f4c81] mx-auto">
              <Store className="h-5 w-5" />
            </span>
            <div className="space-y-1 max-w-[44ch] mx-auto">
              <h2 className="text-base font-bold text-[#0f172a]">
                Sign in to launch your TekPay shop
              </h2>
              <p className="text-xs text-[#525d6d] leading-relaxed">
                Sign in with Email, Google, or MetaMask so customer checkout payments settle straight into your own ME Network wallet.
              </p>
            </div>
            <button
              type="button"
              onClick={connectWithPrivy}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
            >
              <Wallet className="h-4 w-4" />
              <span>Sign in to create my shop</span>
            </button>
          </section>
        ) : loading ? (
          <div className="rounded-2xl border border-[#e8ecf2] bg-white p-8 flex items-center justify-center gap-2 text-xs text-[#64748b]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading your storefront…</span>
          </div>
        ) : (
          <form
            onSubmit={(e) => void publishShop(e)}
            className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden"
          >
            {/* Shop Identity Fields */}
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#0f172a]">
                  Storefront details
                </h2>
                <span className="text-[11.5px] font-mono text-[#64748b]">
                  Payouts → {address.slice(0, 6)}…{address.slice(-4)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="shop-name-input"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Shop name
                  </label>
                  <input
                    id="shop-name-input"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (!slugTouched) setSlug(slugify(e.target.value));
                    }}
                    placeholder="Dimka Coffee & Gadgets"
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm sm:text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                  />
                </div>

                <div>
                  <label
                    htmlFor="shop-slug-input"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Storefront URL
                  </label>
                  <div className="mt-1.5 flex items-center rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] focus-within:bg-white focus-within:border-[#0d1117] focus-within:ring-[3px] focus-within:ring-[#0d1117]/[0.07] transition-[border-color,box-shadow,background-color] duration-150">
                    <span className="pl-3.5 pr-1 text-xs font-mono text-[#64748b] select-none">
                      /shop/
                    </span>
                    <input
                      id="shop-slug-input"
                      type="text"
                      required
                      value={slug}
                      onChange={(e) => {
                        setSlugTouched(true);
                        setSlug(slugify(e.target.value));
                      }}
                      placeholder="dimka-store"
                      className="flex-1 min-w-0 border-0 bg-transparent py-2.5 pr-3 text-sm sm:text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="shop-tagline-input"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Short tagline
                  </label>
                  <input
                    id="shop-tagline-input"
                    type="text"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder="Everyday goods settled instantly on ME Network."
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm sm:text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-[#525d6d]">
                    Default asset
                  </span>
                  <div
                    role="group"
                    aria-label="Default settlement token"
                    className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f3f5f8] p-1"
                  >
                    {(['tUSDT', 'MEC'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={defaultToken === t}
                        onClick={() => setDefaultToken(t)}
                        className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                          defaultToken === t
                            ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                            : 'text-[#525d6d] hover:text-[#0f172a]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Product Catalog Section */}
            <div className="border-t border-[#f1f3f6] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#0f172a]">
                    Products ({products.length})
                  </h2>
                  <p className="text-xs text-[#64748b]">
                    Customers pick quantities and pay straight into your wallet.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addProductRow}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add product</span>
                </button>
              </div>

              <div className="divide-y divide-[#f1f3f6]">
                {products.map((prod, idx) => {
                  const numPrice = Math.max(0, Number(prod.usdPrice) || 0);
                  return (
                    <div key={prod.id} className="py-4 first:pt-1 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                        <div className="sm:col-span-5">
                          <label
                            htmlFor={`prod-name-${prod.id}`}
                            className="block text-[11.5px] font-semibold text-[#525d6d]"
                          >
                            Product #{idx + 1} name
                          </label>
                          <input
                            id={`prod-name-${prod.id}`}
                            type="text"
                            required
                            value={prod.name}
                            onChange={(e) =>
                              updateProduct(prod.id, { name: e.target.value })
                            }
                            placeholder="e.g. Lagos Roast Coffee"
                            className="mt-1 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs text-[#0f172a] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label
                            htmlFor={`prod-price-${prod.id}`}
                            className="block text-[11.5px] font-semibold text-[#525d6d]"
                          >
                            Price (USD)
                          </label>
                          <input
                            id={`prod-price-${prod.id}`}
                            type="number"
                            min="0.5"
                            step="any"
                            required
                            value={prod.usdPrice}
                            onChange={(e) =>
                              updateProduct(prod.id, { usdPrice: e.target.value })
                            }
                            className="mt-1 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs font-mono font-semibold text-[#0f172a] tabular-nums focus:bg-white focus:border-[#0d1117] focus:outline-none"
                          />
                          {numPrice > 0 && (
                            <p className="mt-0.5 text-[10.5px] text-[#64748b] tabular-nums">
                              ≈ {formatFiat(numPrice, currency, fx.rates)}
                            </p>
                          )}
                        </div>

                        <div className="sm:col-span-3">
                          <label
                            htmlFor={`prod-cat-${prod.id}`}
                            className="block text-[11.5px] font-semibold text-[#525d6d]"
                          >
                            Category
                          </label>
                          <input
                            id={`prod-cat-${prod.id}`}
                            type="text"
                            value={prod.category}
                            onChange={(e) =>
                              updateProduct(prod.id, { category: e.target.value })
                            }
                            placeholder="Goods / Digital"
                            className="mt-1 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs text-[#0f172a] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                          />
                        </div>

                        <div className="sm:col-span-1 sm:pt-6 flex justify-end">
                          <button
                            type="button"
                            disabled={products.length <= 1}
                            onClick={() => removeProduct(prod.id)}
                            aria-label={`Remove product ${idx + 1}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#fef2f2] hover:text-[#991b1b] disabled:opacity-30 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          aria-label={`Product ${idx + 1} description`}
                          value={prod.description}
                          onChange={(e) =>
                            updateProduct(prod.id, { description: e.target.value })
                          }
                          placeholder="Short description (optional)"
                          className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                        />
                        <input
                          type="url"
                          aria-label={`Product ${idx + 1} image URL`}
                          value={prod.imageUrl}
                          onChange={(e) =>
                            updateProduct(prod.id, { imageUrl: e.target.value })
                          }
                          placeholder="https://… product image URL (optional)"
                          className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {saveError && (
              <div
                role="alert"
                className="border-t border-[#fecaca] bg-[#fef2f2] px-5 sm:px-6 py-3 text-xs text-[#991b1b]"
              >
                {saveError}
              </div>
            )}

            {saveNotice && (
              <div
                role="status"
                className="border-t border-emerald-200 bg-emerald-50/70 px-5 sm:px-6 py-3 text-xs font-medium text-emerald-900"
              >
                {saveNotice}
              </div>
            )}

            <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#64748b]">
                Zero monthly fees · 0.25% on-chain escrow settlement fee only when paid.
              </p>
              <button
                type="submit"
                disabled={saving}
                aria-busy={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  {saving
                    ? 'Publishing…'
                    : savedShop
                      ? 'Save & update shop'
                      : 'Publish my shop'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </WorkspaceShell>
  );
}
