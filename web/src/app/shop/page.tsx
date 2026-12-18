'use client';

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Code2,
  Copy,
  ExternalLink,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Store,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { WorkspaceShell } from '@/components/workspace-shell';
import { HtmlCodeBlock } from '@/components/html-code-block';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat } from '@/lib/fx';
import type { MerchantShop, ShopProductItem } from '@/lib/shops';
import {
  fetchAndSyncMyShops,
  saveCachedShops,
} from '@/lib/local-shops-cache';
import {
  mergeMerchantOrders,
  readLocalMerchantOrders,
} from '@/lib/local-orders-cache';
import type { ShopOrderRecord } from '@/lib/orders';

interface DraftProduct {
  id: string;
  name: string;
  description: string;
  usdPrice: string;
  category: string;
  imageUrl: string;
}

type SetupStep = 1 | 2 | 3;
type DashboardTab = 'products' | 'orders' | 'settings' | 'embed';

function slugify(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
}

function emptyDraft(): DraftProduct {
  return {
    id: `item_${Date.now().toString(36)}`,
    name: '',
    description: '',
    usdPrice: '',
    category: 'Featured',
    imageUrl: '',
  };
}

/**
 * Compresses an uploaded product photo client-side into a crisp JPEG/WebP
 * data URI (max 800x600, under ~120 KB) so storefronts load fast everywhere.
 */
function compressProductPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      reject(new Error('Upload a JPG, PNG, or WebP image.'));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      reject(new Error('Image is too large (max 8 MB).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxW = 800;
        const maxH = 600;
        const scale = Math.min(1, maxW / img.width, maxH / img.height);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Browser image processing unavailable.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        if (dataUrl.length > 220_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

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
  const [myShops, setMyShops] = useState<MerchantShop[]>([]);
  const [savedShop, setSavedShop] = useState<MerchantShop | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Guided first-time setup step (1 -> 2 -> 3)
  const [step, setStep] = useState<SetupStep>(1);
  // Post-publish clean dashboard tabs
  const [dashTab, setDashTab] = useState<DashboardTab>('products');

  // Shop identity fields
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [editingSlug, setEditingSlug] = useState(false);
  const [tagline, setTagline] = useState('');
  const [category, setCategory] = useState('Retail & Goods');
  const [defaultToken, setDefaultToken] = useState<'tUSDT' | 'MEC'>('tUSDT');

  // Product catalog + one-at-a-time single item editor
  const [products, setProducts] = useState<DraftProduct[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [itemDraft, setItemDraft] = useState<DraftProduct>(emptyDraft());
  const [showItemExtras, setShowItemExtras] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [itemErr, setItemErr] = useState<string | null>(null);

  async function handlePhotoFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setItemErr(null);
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressProductPhoto(file);
      setItemDraft((d) => ({ ...d, imageUrl: dataUrl }));
    } catch (err) {
      setItemErr(
        err instanceof Error ? err.message : 'Could not process that photo.'
      );
    } finally {
      setUploadingPhoto(false);
    }
  }

  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [orders, setOrders] = useState<ShopOrderRecord[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const loadOrders = useCallback(async () => {
    if (!address || authMode === 'guest') {
      setOrders([]);
      return;
    }
    setLoadingOrders(true);
    const local = readLocalMerchantOrders(address);
    try {
      const res = await fetch(
        `/api/orders?wallet=${encodeURIComponent(address)}`,
        { cache: 'no-store' }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        orders?: ShopOrderRecord[];
      };
      const server = data?.ok && Array.isArray(data.orders) ? data.orders : [];
      setOrders(mergeMerchantOrders(server, local));
    } catch {
      setOrders(local);
    } finally {
      setLoadingOrders(false);
    }
  }, [address, authMode]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const totalRevenueUsd = orders.reduce(
    (sum, o) => sum + (Number.isFinite(o.amountUsd) ? o.amountUsd : 0),
    0
  );

  // Auto-dismiss transient success notice after 6s
  useEffect(() => {
    if (!saveNotice) return;
    const t = setTimeout(() => setSaveNotice(null), 6000);
    return () => clearTimeout(t);
  }, [saveNotice]);

  function selectShop(s: MerchantShop) {
    setSavedShop(s);
    setCreatingNew(false);
    setName(s.name);
    setSlug(s.slug);
    setSlugTouched(true);
    setEditingSlug(false);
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
    setEditorOpen(false);
    setSaveError(null);
  }

  function startNewShopWizard() {
    setCreatingNew(true);
    setSavedShop(null);
    setStep(1);
    setName('');
    setSlug('');
    setSlugTouched(false);
    setEditingSlug(false);
    setTagline('');
    setCategory('Retail & Goods');
    setDefaultToken('tUSDT');
    setProducts([]);
    setEditorOpen(false);
    setSaveError(null);
  }

  // Load merchant's existing shops if signed in
  useEffect(() => {
    if (!address || authMode === 'guest') {
      setLoading(false);
      setMyShops([]);
      setSavedShop(null);
      return;
    }
    let alive = true;
    setLoading(true);
    fetchAndSyncMyShops(address)
      .then((list) => {
        if (!alive) return;
        setMyShops(list);
        if (list.length > 0) {
          selectShop(list[0]);
        } else {
          setSavedShop(null);
          const base = email ? `${email.split('@')[0]}'s Shop` : '';
          if (base) {
            setName((prev) => prev || base);
            setSlug((prev) => prev || slugify(base));
          }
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

  async function persistShop(
    nextProducts: DraftProduct[],
    successMsg: string
  ): Promise<boolean> {
    setSaveError(null);
    setSaveNotice(null);

    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return false;
    }

    const cleanName = name.trim();
    const cleanSlug = slugify(slug || cleanName);
    if (cleanName.length < 2) {
      setSaveError('Give your shop a name (at least 2 characters).');
      return false;
    }
    if (cleanSlug.length < 3) {
      setSaveError('Storefront URL must be at least 3 characters.');
      return false;
    }
    if (nextProducts.length === 0) {
      setSaveError('Add at least one product before publishing.');
      return false;
    }

    const validProducts = nextProducts.map((p) => ({
      id: p.id,
      name: p.name.trim(),
      description: p.description.trim(),
      usdPrice: Number(p.usdPrice),
      category: p.category.trim() || 'Featured',
      imageUrl: p.imageUrl.trim() || null,
    }));

    setSaving(true);
    try {
      const res = await fetch('/api/shops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopId: savedShop?.id,
          name: cleanName,
          slug: cleanSlug,
          tagline: tagline.trim() || 'Pay with ME Network — instant on-chain receipts.',
          category: category.trim() || 'Retail & Goods',
          defaultToken,
          products: validProducts,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setSaveError(data.error || 'Could not save your shop.');
        return false;
      }
      const published = data.shop as MerchantShop;
      const updatedList: MerchantShop[] = Array.isArray(data.shops)
        ? data.shops
        : [published];
      setMyShops(updatedList);
      saveCachedShops(address, updatedList);
      selectShop(published);
      setSaveNotice(successMsg);
      return true;
    } catch {
      setSaveError('Network issue while saving your shop. Please try again.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  function openNewItemEditor() {
    setItemErr(null);
    setEditingProductId(null);
    setItemDraft(emptyDraft());
    setShowItemExtras(false);
    setEditorOpen(true);
  }

  function openEditItemEditor(item: DraftProduct) {
    setItemErr(null);
    setEditingProductId(item.id);
    setItemDraft({ ...item });
    setShowItemExtras(Boolean(item.imageUrl || (item.category && item.category !== 'Featured')));
    setEditorOpen(true);
  }

  function closeItemEditor() {
    setItemErr(null);
    setEditingProductId(null);
    setEditorOpen(false);
  }

  async function submitSingleItem(e: FormEvent) {
    e.preventDefault();
    setItemErr(null);

    const trimmedName = itemDraft.name.trim();
    const numPrice = Number(itemDraft.usdPrice);
    if (trimmedName.length < 2) {
      setItemErr('Enter a product name (at least 2 characters).');
      return;
    }
    if (!Number.isFinite(numPrice) || numPrice <= 0) {
      setItemErr('Enter a valid price greater than zero.');
      return;
    }

    const cleaned: DraftProduct = {
      ...itemDraft,
      name: trimmedName,
      description: itemDraft.description.trim(),
      usdPrice: String(Number(numPrice.toFixed(2))),
      category: itemDraft.category.trim() || 'Featured',
      imageUrl: itemDraft.imageUrl.trim(),
    };

    const nextList = editingProductId
      ? products.map((p) => (p.id === editingProductId ? cleaned : p))
      : [...products, cleaned];

    if (savedShop) {
      const ok = await persistShop(
        nextList,
        editingProductId ? `Updated "${trimmedName}".` : `Added "${trimmedName}" to your shop.`
      );
      if (ok) {
        setEditorOpen(false);
        setEditingProductId(null);
      }
    } else {
      setProducts(nextList);
      setEditorOpen(false);
      setEditingProductId(null);
    }
  }

  async function removeSingleItem(id: string) {
    if (savedShop && products.length <= 1) {
      setSaveError('Your live shop must have at least one product.');
      return;
    }
    const nextList = products.filter((p) => p.id !== id);
    if (savedShop) {
      await persistShop(nextList, 'Product removed from your shop.');
    } else {
      setProducts(nextList);
    }
  }

  function addSampleItem() {
    const sample: DraftProduct = {
      id: `item_${Date.now().toString(36)}`,
      name: 'Signature Item',
      description: 'Fast ME Network checkout with instant on-chain receipt.',
      usdPrice: '15',
      category: 'Featured',
      imageUrl: '',
    };
    setProducts((prev) => [...prev, sample]);
    setEditorOpen(false);
    setItemErr(null);
  }

  function handleStep1Next(e: FormEvent) {
    e.preventDefault();
    setSaveError(null);
    const cleanName = name.trim();
    const cleanSlug = slugify(slug || cleanName);
    if (cleanName.length < 2) {
      setSaveError('Give your shop a name (at least 2 characters).');
      return;
    }
    if (cleanSlug.length < 3) {
      setSaveError('Storefront URL must be at least 3 letters or numbers.');
      return;
    }
    setSlug(cleanSlug);
    setStep(2);
    if (products.length === 0) {
      openNewItemEditor();
    }
  }

  const resolvedSlug = slugify(slug || name) || 'your-shop';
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

  // Reusable calm one-product-at-a-time form
  function renderSingleProductForm(canCancel: boolean) {
    return (
      <form
        onSubmit={(e) => void submitSingleItem(e)}
        className="space-y-4 pt-1"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#0f172a]">
            {editingProductId ? 'Edit product' : 'Add a product'}
          </h3>
          {!savedShop && products.length === 0 && !editingProductId && (
            <button
              type="button"
              onClick={addSampleItem}
              className="text-xs font-medium text-[#0f4c81] hover:underline cursor-pointer"
            >
              Fill sample item
            </button>
          )}
        </div>

        <div>
          <label
            htmlFor="single-item-name"
            className="block text-xs font-semibold text-[#0f172a]"
          >
            Product name
          </label>
          <input
            id="single-item-name"
            type="text"
            autoFocus
            value={itemDraft.name}
            onChange={(e) => {
              setItemDraft((d) => ({ ...d, name: e.target.value }));
              setItemErr(null);
            }}
            placeholder="e.g. Jos Highland Coffee (500g)"
            className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
          />
        </div>

        <div>
          <label
            htmlFor="single-item-price"
            className="block text-xs font-semibold text-[#0f172a]"
          >
            Price (USD)
          </label>
          <input
            id="single-item-price"
            type="number"
            min="0.1"
            step="any"
            value={itemDraft.usdPrice}
            onChange={(e) => {
              setItemDraft((d) => ({ ...d, usdPrice: e.target.value }));
              setItemErr(null);
            }}
            placeholder="15.00"
            className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
          />
          {Number(itemDraft.usdPrice) > 0 && (
            <p className="mt-1 text-[11.5px] text-[#64748b] tabular-nums">
              Customers see{' '}
              <span className="font-medium text-[#0f172a]">
                {formatFiat(Number(itemDraft.usdPrice), currency, fx.rates)}
              </span>{' '}
              ({Number(itemDraft.usdPrice).toFixed(2)} {defaultToken})
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="single-item-desc"
            className="block text-xs font-semibold text-[#0f172a]"
          >
            Short description{' '}
            <span className="font-normal text-[#64748b]">(optional)</span>
          </label>
          <input
            id="single-item-desc"
            type="text"
            value={itemDraft.description}
            onChange={(e) =>
              setItemDraft((d) => ({ ...d, description: e.target.value }))
            }
            placeholder="Single-origin beans roasted fresh every week."
            className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
          />
        </div>

        {/* Product Photo Upload (direct from device) */}
        <div>
          <span className="block text-xs font-semibold text-[#0f172a]">
            Product photo{' '}
            <span className="font-normal text-[#64748b]">(optional)</span>
          </span>
          {itemDraft.imageUrl ? (
            <div className="mt-1.5 flex items-center gap-3.5 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] p-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={itemDraft.imageUrl}
                alt={itemDraft.name || 'Product preview'}
                className="h-16 w-20 rounded-lg object-cover bg-white border border-[#e5e9f0] shrink-0"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs font-medium text-[#0f172a]">
                  Photo ready for your storefront
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#0f172a] hover:bg-[#f3f5f8] transition-colors cursor-pointer">
                    <span>{uploadingPhoto ? 'Processing…' : 'Change photo'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handlePhotoFileChange(e)}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setItemDraft((d) => ({ ...d, imageUrl: '' }))}
                    className="text-[11.5px] font-medium text-[#64748b] hover:text-rose-600 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <label className="mt-1.5 flex items-center justify-center gap-2.5 rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8f9fb] px-4 py-4 text-xs text-[#525d6d] hover:border-[#0d1117] hover:bg-white transition-colors cursor-pointer">
              {uploadingPhoto ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#0f4c81]" />
              ) : (
                <ImagePlus className="h-4 w-4 text-[#0f4c81]" />
              )}
              <span>
                <strong className="font-semibold text-[#0f172a]">
                  {uploadingPhoto ? 'Optimizing photo…' : 'Upload product photo'}
                </strong>{' '}
                · JPG, PNG, or WebP from your device
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handlePhotoFileChange(e)}
                className="sr-only"
              />
            </label>
          )}
        </div>

        {/* Progressive disclosure for optional extras */}
        <div>
          <button
            type="button"
            onClick={() => setShowItemExtras((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#525d6d] hover:text-[#0f172a] cursor-pointer"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${
                showItemExtras ? 'rotate-180' : ''
              }`}
            />
            <span>Category or external photo link (optional)</span>
          </button>

          {showItemExtras && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="single-item-cat"
                  className="block text-xs font-semibold text-[#525d6d]"
                >
                  Category
                </label>
                <input
                  id="single-item-cat"
                  type="text"
                  value={itemDraft.category}
                  onChange={(e) =>
                    setItemDraft((d) => ({ ...d, category: e.target.value }))
                  }
                  placeholder="Featured"
                  className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs text-[#0f172a] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="single-item-img"
                  className="block text-xs font-semibold text-[#525d6d]"
                >
                  Or paste photo URL
                </label>
                <input
                  id="single-item-img"
                  type="url"
                  value={itemDraft.imageUrl.startsWith('data:') ? '' : itemDraft.imageUrl}
                  onChange={(e) =>
                    setItemDraft((d) => ({ ...d, imageUrl: e.target.value }))
                  }
                  placeholder="https://…"
                  className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs text-[#0f172a] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>

        {itemErr && (
          <p role="alert" className="text-xs text-[#991b1b]">
            {itemErr}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
          <div>
            {canCancel ? (
              <button
                type="button"
                onClick={closeItemEditor}
                className="rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
              >
                Cancel
              </button>
            ) : !savedShop && step === 2 ? (
              <button
                type="button"
                onClick={() => {
                  setEditorOpen(false);
                  setStep(1);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
            ) : null}
          </div>
          <button
            type="submit"
            disabled={saving}
            aria-busy={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {editingProductId ? 'Save changes' : 'Add to shop'}
            </span>
          </button>
        </div>
      </form>
    );
  }

  return (
    <WorkspaceShell activeNav="shop" maxWidthClass="max-w-[760px]">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
              My Shop
            </h1>
            <p className="mt-1 text-sm text-[#525d6d]">
              {savedShop
                ? 'Manage your live storefront and accept ME Network payments directly into your wallet.'
                : 'Set up your storefront in 3 quick steps and accept ME Network payments into your wallet.'}
            </p>
          </div>
          <Link
            href="/demo-shop"
            className="text-xs font-semibold text-[#0f4c81] hover:underline shrink-0"
          >
            View public Demo Store ↗
          </Link>
        </div>

        {/* Dismissible Error / Notice Banners */}
        {saveError && (
          <div
            role="alert"
            className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-xs text-[#991b1b] flex items-center justify-between gap-3"
          >
            <span>{saveError}</span>
            <button
              type="button"
              onClick={() => setSaveError(null)}
              aria-label="Dismiss error"
              className="shrink-0 inline-flex h-6 w-6 items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {saveNotice && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 flex items-center justify-between gap-3"
          >
            <span>{saveNotice}</span>
            <button
              type="button"
              onClick={() => setSaveNotice(null)}
              aria-label="Dismiss notice"
              className="shrink-0 inline-flex h-6 w-6 items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Auth Gate */}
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
        ) : !savedShop || creatingNew ? (
          /* =============================================================
             FIRST-TIME OR NEW SHOP SETUP: 3 CALM STEPS (ONE TASK AT A TIME)
             ============================================================= */
          <div className="max-w-[580px] mx-auto space-y-5">
            {myShops.length > 0 && (
              <button
                type="button"
                onClick={() => selectShop(myShops[0])}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to my shops ({myShops.length})</span>
              </button>
            )}
            {/* Step Progress Bar */}
            <nav aria-label="Shop setup steps" className="grid grid-cols-3 gap-2">
              {[
                { num: 1 as SetupStep, label: '1. Shop details' },
                { num: 2 as SetupStep, label: '2. Add products' },
                { num: 3 as SetupStep, label: '3. Publish' },
              ].map((s) => {
                const active = step === s.num;
                const done = step > s.num;
                return (
                  <button
                    key={s.num}
                    type="button"
                    disabled={s.num > step && !(s.num === 2 && name.trim().length >= 2)}
                    onClick={() => {
                      if (s.num <= step) {
                        setSaveError(null);
                        setStep(s.num);
                      }
                    }}
                    className={`rounded-xl px-3 py-2 text-xs font-semibold text-left transition-colors ${
                      active
                        ? 'bg-[#0d1117] text-white'
                        : done
                          ? 'bg-white border border-[#e8ecf2] text-[#0f172a] hover:bg-[#f8f9fb] cursor-pointer'
                          : 'bg-[#eef1f5] text-[#64748b] cursor-default'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      {done && <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />}
                      <span className="truncate">{s.label}</span>
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* STEP 1: SHOP DETAILS (3 SIMPLE FIELDS ONLY) */}
            {step === 1 && (
              <form
                onSubmit={handleStep1Next}
                className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden"
              >
                <div className="p-6 sm:p-7 space-y-5">
                  <div>
                    <h2 className="text-lg font-bold text-[#0f172a]">
                      Name your shop
                    </h2>
                    <p className="mt-1 text-xs text-[#525d6d]">
                      Payouts go straight to your wallet{' '}
                      <span className="font-mono text-[#0f172a]">
                        {address.slice(0, 6)}…{address.slice(-4)}
                      </span>
                      .
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="wizard-shop-name"
                      className="block text-xs font-semibold text-[#0f172a]"
                    >
                      Shop name
                    </label>
                    <input
                      id="wizard-shop-name"
                      type="text"
                      autoFocus
                      required
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        if (!slugTouched) setSlug(slugify(e.target.value));
                        setSaveError(null);
                      }}
                      placeholder="e.g. Dimka Coffee House"
                      className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                    />
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px] text-[#64748b]">
                      <span>
                        Your link:{' '}
                        <code className="font-mono text-[#0f172a]">
                          /shop/{resolvedSlug}
                        </code>
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingSlug((v) => !v)}
                        className="font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                      >
                        {editingSlug ? 'Done' : 'Customize link'}
                      </button>
                    </div>

                    {editingSlug && (
                      <div className="mt-2 flex items-center rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] focus-within:bg-white focus-within:border-[#0d1117]">
                        <span className="pl-3.5 pr-1 text-xs font-mono text-[#64748b] select-none">
                          /shop/
                        </span>
                        <input
                          id="wizard-shop-slug"
                          type="text"
                          value={slug}
                          onChange={(e) => {
                            setSlugTouched(true);
                            setSlug(slugify(e.target.value));
                          }}
                          placeholder="my-store"
                          className="flex-1 min-w-0 border-0 bg-transparent py-2 pr-3 text-xs font-mono text-[#0f172a] focus:outline-none"
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="wizard-shop-tagline"
                      className="block text-xs font-semibold text-[#0f172a]"
                    >
                      What do you sell?{' '}
                      <span className="font-normal text-[#64748b]">(optional)</span>
                    </label>
                    <input
                      id="wizard-shop-tagline"
                      type="text"
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      placeholder="Fresh coffee & everyday essentials payable on ME Network."
                      className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                    />
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-[#0f172a]">
                      Accept payments in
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
                          {t === 'tUSDT' ? 'tUSDT (Stable USD)' : 'MEC (ME Network)'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-6 sm:px-7 py-4 flex items-center justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                  >
                    <span>Next: Add products</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </form>
            )}

            {/* STEP 2: ADD PRODUCTS ONE AT A TIME */}
            {step === 2 && (
              <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
                <div className="p-6 sm:p-7 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-bold text-[#0f172a]">
                        Add your products
                      </h2>
                      <p className="mt-0.5 text-xs text-[#525d6d]">
                        Add one item at a time — you can always add or edit more later.
                      </p>
                    </div>
                    {!editorOpen && (
                      <button
                        type="button"
                        onClick={openNewItemEditor}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add product</span>
                      </button>
                    )}
                  </div>

                  {/* Compact list of added items */}
                  {products.length > 0 && !editorOpen && (
                    <div className="divide-y divide-[#f1f3f6] border-y border-[#f1f3f6]">
                      {products.map((item) => (
                        <div
                          key={item.id}
                          className="py-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#0f172a] truncate">
                              {item.name}
                            </p>
                            {item.description && (
                              <p className="text-xs text-[#64748b] truncate">
                                {item.description}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-sm font-mono font-bold text-[#0f172a] tabular-nums">
                              ${Number(item.usdPrice || 0).toFixed(2)}
                            </span>
                            <button
                              type="button"
                              onClick={() => openEditItemEditor(item)}
                              aria-label={`Edit ${item.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f3f5f8] hover:text-[#0f172a] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeSingleItem(item.id)}
                              aria-label={`Remove ${item.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Single-product editor (one item at a time) */}
                  {(editorOpen || products.length === 0) &&
                    renderSingleProductForm(products.length > 0)}
                </div>

                {!editorOpen && (
                  <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-6 sm:px-7 py-4 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Back</span>
                    </button>
                    <button
                      type="button"
                      disabled={products.length === 0}
                      onClick={() => setStep(3)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      <span>Next: Review &amp; publish</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* STEP 3: REVIEW & PUBLISH */}
            {step === 3 && (
              <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
                <div className="p-6 sm:p-7 space-y-5">
                  <div>
                    <h2 className="text-lg font-bold text-[#0f172a]">
                      Ready to publish?
                    </h2>
                    <p className="mt-1 text-xs text-[#525d6d]">
                      Review your storefront summary below. You can edit anything anytime after publishing.
                    </p>
                  </div>

                  <dl className="divide-y divide-[#f1f3f6] border-y border-[#f1f3f6] text-xs">
                    <div className="py-3 flex items-center justify-between gap-3">
                      <dt className="text-[#64748b]">Shop name</dt>
                      <dd className="font-semibold text-[#0f172a]">{name}</dd>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-3">
                      <dt className="text-[#64748b]">Storefront link</dt>
                      <dd className="font-mono font-semibold text-[#0f4c81]">
                        /shop/{resolvedSlug}
                      </dd>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-3">
                      <dt className="text-[#64748b]">Settlement asset</dt>
                      <dd className="font-semibold text-[#0f172a]">{defaultToken}</dd>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-3">
                      <dt className="text-[#64748b]">Payout wallet</dt>
                      <dd className="font-mono text-[#0f172a]">
                        {address.slice(0, 8)}…{address.slice(-6)}
                      </dd>
                    </div>
                  </dl>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#525d6d]">
                      Products ({products.length})
                    </p>
                    <div className="divide-y divide-[#f1f3f6]">
                      {products.map((p) => (
                        <div
                          key={p.id}
                          className="py-2 flex items-center justify-between gap-3 text-xs"
                        >
                          <span className="font-medium text-[#0f172a] truncate">
                            {p.name}
                          </span>
                          <span className="font-mono font-semibold text-[#0f172a] shrink-0">
                            ${Number(p.usdPrice || 0).toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-6 sm:px-7 py-4 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    aria-busy={saving}
                    onClick={() =>
                      void persistShop(
                        products,
                        `Your shop is live! Share /shop/${resolvedSlug} to accept payments.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{saving ? 'Publishing…' : 'Publish my shop'}</span>
                  </button>
                </div>
              </section>
            )}
          </div>
        ) : (
          /* =============================================================
             PUBLISHED MERCHANT DASHBOARD (MULTI-SHOP + ONE-TAB-AT-A-TIME)
             ============================================================= */
          <div className="space-y-5">
            {/* Multi-Shop Switcher + New Shop Trigger */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {myShops.map((s) => {
                  const active = s.id === savedShop.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => selectShop(s)}
                      className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0d1117] text-white'
                          : 'border border-[#e2e8f0] bg-white text-[#525d6d] hover:text-[#0f172a] hover:bg-[#f8f9fb]'
                      }`}
                    >
                      {s.name}
                    </button>
                  );
                })}
              </div>
              {myShops.length < 5 && (
                <button
                  type="button"
                  onClick={startNewShopWizard}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f4c81] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New shop</span>
                </button>
              )}
            </div>

            {/* Live Storefront Share Strip */}
            <section className="rounded-2xl border border-[#e8ecf2] bg-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-[#0f172a] truncate">
                    {savedShop.name}
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 shrink-0">
                    <CheckCircle2 className="h-3 w-3" />
                    <span>Live</span>
                  </span>
                </div>
                <p className="mt-0.5 text-xs font-mono text-[#64748b] truncate">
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
                <Link
                  href={`/shop/${savedShop.slug}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors"
                >
                  <span>Open shop</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            </section>

            {/* Clean Dashboard Mode Switcher */}
            <div
              role="group"
              aria-label="Shop management sections"
              className="grid grid-cols-2 sm:inline-grid sm:grid-cols-4 w-full sm:w-auto rounded-xl bg-[#f3f5f8] p-1 gap-0.5"
            >
              {[
                { id: 'products' as DashboardTab, label: `Products (${products.length})` },
                { id: 'orders' as DashboardTab, label: `Orders (${orders.length})` },
                { id: 'settings' as DashboardTab, label: 'Shop details' },
                { id: 'embed' as DashboardTab, label: 'Embed button' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={dashTab === t.id}
                  onClick={() => {
                    setDashTab(t.id);
                    setSaveError(null);
                    setEditorOpen(false);
                    if (t.id === 'orders') void loadOrders();
                  }}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    dashTab === t.id
                      ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                      : 'text-[#525d6d] hover:text-[#0f172a]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* DASHBOARD TAB 2: ORDERS & INCOMING PAYMENTS */}
            {dashTab === 'orders' && (
              <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#64748b]">Total received</p>
                    <p className="mt-0.5 text-xl font-bold font-mono text-[#0f172a] tabular-nums">
                      {formatFiat(totalRevenueUsd, currency, fx.rates)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href="/till"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors"
                    >
                      <span>Open QR Till</span>
                    </Link>
                    <button
                      type="button"
                      disabled={loadingOrders}
                      onClick={() => void loadOrders()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${loadingOrders ? 'animate-spin' : ''}`}
                      />
                      <span>{loadingOrders ? 'Syncing…' : 'Refresh'}</span>
                    </button>
                  </div>
                </div>

                {orders.length === 0 ? (
                  <div className="border-t border-[#f1f3f6] py-10 text-center space-y-1.5">
                    <p className="text-sm font-semibold text-[#0f172a]">
                      No orders yet
                    </p>
                    <p className="text-xs text-[#64748b] max-w-sm mx-auto">
                      Share your storefront link or QR Till. Every Naira, ME Wallet,
                      BNB Chain, and TRON payment to your shop shows up here automatically.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#f1f3f6] border-t border-[#f1f3f6]">
                    {orders.map((ord) => (
                      <div
                        key={ord.id}
                        className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-[#0f172a] truncate">
                              {ord.itemName}
                            </p>
                            <span className="rounded-md bg-[#f1f5f9] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#475569]">
                              {ord.method}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-[#64748b]">
                            <span className="font-mono">{ord.orderId}</span>
                            {' · '}
                            {new Date(ord.createdAt).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                            {ord.explorerUrl && (
                              <>
                                {' · '}
                                <a
                                  href={ord.explorerUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="font-medium text-[#0f4c81] hover:underline"
                                >
                                  {ord.explorerLabel || 'View tx'}
                                </a>
                              </>
                            )}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-mono font-bold text-emerald-700 tabular-nums">
                            +{ord.amountLabel}
                          </p>
                          <p className="text-[11px] font-medium text-[#525d6d]">
                            {ord.status}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* DASHBOARD TAB 1: PRODUCTS (ONE AT A TIME) */}
            {dashTab === 'products' && (
              <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] p-6 space-y-4">
                {editorOpen ? (
                  renderSingleProductForm(true)
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[#0f172a]">
                          Your products
                        </h3>
                        <p className="text-xs text-[#64748b]">
                          Customers choose quantities and pay directly into your wallet.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={openNewItemEditor}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add product</span>
                      </button>
                    </div>

                    <div className="divide-y divide-[#f1f3f6] border-t border-[#f1f3f6]">
                      {products.map((item) => (
                        <div
                          key={item.id}
                          className="py-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#0f172a] truncate">
                              {item.name}
                            </p>
                            <p className="text-xs text-[#64748b] truncate">
                              {item.description || item.category}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-sm font-mono font-bold text-[#0f172a] tabular-nums">
                              ${Number(item.usdPrice || 0).toFixed(2)}
                            </span>
                            <button
                              type="button"
                              onClick={() => openEditItemEditor(item)}
                              aria-label={`Edit ${item.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f3f5f8] hover:text-[#0f172a] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={products.length <= 1 || saving}
                              onClick={() => void removeSingleItem(item.id)}
                              aria-label={`Remove ${item.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </section>
            )}

            {/* DASHBOARD TAB 2: SHOP DETAILS */}
            {dashTab === 'settings' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void persistShop(products, 'Shop details saved.');
                }}
                className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden"
              >
                <div className="p-6 space-y-4">
                  <div>
                    <label
                      htmlFor="dash-shop-name"
                      className="block text-xs font-semibold text-[#0f172a]"
                    >
                      Shop name
                    </label>
                    <input
                      id="dash-shop-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#0f172a] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="dash-shop-slug"
                      className="block text-xs font-semibold text-[#0f172a]"
                    >
                      Storefront URL
                    </label>
                    <div className="mt-1.5 flex items-center rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] focus-within:bg-white focus-within:border-[#0d1117]">
                      <span className="pl-3.5 pr-1 text-xs font-mono text-[#64748b] select-none">
                        /shop/
                      </span>
                      <input
                        id="dash-shop-slug"
                        type="text"
                        required
                        value={slug}
                        onChange={(e) => {
                          setSlugTouched(true);
                          setSlug(slugify(e.target.value));
                        }}
                        className="flex-1 min-w-0 border-0 bg-transparent py-2.5 pr-3 text-xs font-mono text-[#0f172a] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="dash-shop-tagline"
                      className="block text-xs font-semibold text-[#0f172a]"
                    >
                      Short tagline
                    </label>
                    <input
                      id="dash-shop-tagline"
                      type="text"
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-[#0f172a] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                    />
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-[#0f172a]">
                      Accept payments in
                    </span>
                    <div
                      role="group"
                      aria-label="Default settlement token"
                      className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f3f5f8] p-1 max-w-[340px]"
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

                <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-6 py-4 flex items-center justify-between gap-3">
                  <span className="text-xs font-mono text-[#64748b]">
                    Payouts → {address.slice(0, 6)}…{address.slice(-4)}
                  </span>
                  <button
                    type="submit"
                    disabled={saving}
                    aria-busy={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{saving ? 'Saving…' : 'Save changes'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* DASHBOARD TAB 3: EMBED BUTTON */}
            {dashTab === 'embed' && (
              <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#0f172a] flex items-center gap-1.5">
                      <Code2 className="h-4 w-4 text-[#0f4c81]" />
                      <span>Embed checkout on your website</span>
                    </h3>
                    <p className="mt-0.5 text-xs text-[#64748b]">
                      Paste this 1-line button into any site to accept ME Network payments directly into your wallet.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyEmbedSnippet()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                  >
                    {copiedEmbed ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-[#64748b]" />
                    )}
                    <span>{copiedEmbed ? 'Copied' : 'Copy snippet'}</span>
                  </button>
                </div>

                <HtmlCodeBlock
                  code={embedSnippet}
                  filename={`${savedShop.slug || 'shop'}-checkout.html`}
                />
              </section>
            )}
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
