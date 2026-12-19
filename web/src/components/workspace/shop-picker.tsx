'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  ChevronDown,
  Plus,
  Search,
  Wallet,
} from 'lucide-react';
import type { MerchantShop } from '@/lib/shops';

function getInitials(raw: string): string {
  const words = raw
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'TP';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export interface ShopPickerProps {
  id?: string;
  shops: MerchantShop[];
  /** Active shop `id`, or `'personal'` when `includePersonal` is true */
  value: string;
  onChange: (nextId: string) => void;
  includePersonal?: boolean;
  personalLabel?: string;
  /** Optional footer action inside the dropdown */
  createHref?: string;
  onCreateNew?: () => void;
  createLabel?: string;
}

interface PickerOption {
  id: string;
  kind: 'shop' | 'personal';
  name: string;
  subtitle: string;
  badgeText: string;
}

export function ShopPicker({
  id,
  shops,
  value,
  onChange,
  includePersonal = false,
  personalLabel = 'My TekPay Wallet',
  createHref,
  onCreateNew,
  createLabel = 'Create new shop',
}: ShopPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const options = useMemo<PickerOption[]>(() => {
    const shopOpts: PickerOption[] = shops.map((s) => ({
      id: s.id,
      kind: 'shop',
      name: s.name,
      subtitle: `/shop/${s.slug} · ${s.products.length} item${s.products.length === 1 ? '' : 's'}`,
      badgeText: getInitials(s.name),
    }));
    if (includePersonal) {
      shopOpts.push({
        id: 'personal',
        kind: 'personal',
        name: `Personal wallet (${personalLabel})`,
        subtitle: 'Direct to your ME Network wallet',
        badgeText: '',
      });
    }
    return shopOpts;
  }, [shops, includePersonal, personalLabel]);

  const selected = useMemo(
    () => options.find((o) => o.id === value) || options[0] || null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) =>
      `${o.name} ${o.subtitle}`.toLowerCase().includes(q)
    );
  }, [options, query]);

  const showSearch = options.length >= 4;

  useEffect(() => {
    if (!open) return;
    const idx = filtered.findIndex((o) => o.id === value);
    setActiveIndex(idx >= 0 ? idx : 0);
  }, [open, filtered, value]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      if (showSearch) searchInputRef.current?.focus();
    });
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, showSearch]);

  function selectOption(optId: string) {
    onChange(optId);
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!filtered.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[activeIndex];
      if (target) selectOption(target.id);
    }
  }

  if (!selected) return null;

  return (
    <div ref={rootRef} className="relative" onKeyDown={open ? handleKeyDown : undefined}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={id ? `${id}-listbox` : undefined}
        onClick={() => {
          setOpen((prev) => !prev);
          if (!open) setQuery('');
        }}
        className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-[border-color,box-shadow,background-color] duration-150 cursor-pointer ${
          open
            ? 'border-[#0d1117] bg-white ring-[3px] ring-[#0d1117]/[0.06]'
            : 'border-[#dfe5ee] bg-white hover:border-[#c7d1df]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {selected.kind === 'shop' ? (
            <span className="h-7 w-7 rounded-lg bg-[#0d1117] text-white text-[11px] font-bold tracking-tight flex items-center justify-center shrink-0">
              {selected.badgeText}
            </span>
          ) : (
            <span className="h-7 w-7 rounded-lg bg-[#eef1f5] text-[#0f4c81] flex items-center justify-center shrink-0">
              <Wallet className="h-3.5 w-3.5" />
            </span>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#0f172a] truncate leading-tight">
              {selected.name}
            </p>
            <p className="text-[11px] text-[#64748b] truncate mt-0.5">
              {selected.subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {shops.length > 1 && (
            <span className="hidden sm:inline-block rounded-md bg-[#f3f5f8] px-2 py-0.5 text-[10.5px] font-semibold text-[#525d6d] tabular-nums">
              {shops.length} shops
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-[#64748b] transition-transform duration-150 ${
              open ? 'rotate-180 text-[#0f172a]' : ''
            }`}
          />
        </div>
      </button>

      {open && (
        <div
          id={id ? `${id}-listbox` : undefined}
          role="listbox"
          className="absolute z-40 mt-2 w-full rounded-2xl border border-[#e2e8f0] bg-white shadow-[0_16px_38px_rgba(15,23,42,0.12)] overflow-hidden"
        >
          {showSearch && (
            <div className="p-2 border-b border-[#f1f3f6]">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[#94a3b8] absolute left-3 top-2.5 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search shops…"
                  className="h-8.5 w-full rounded-xl border border-[#e5e9f0] bg-[#f8f9fb] pl-8.5 pr-3 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
            {filtered.length === 0 ? (
              <p className="px-3 py-5 text-center text-xs text-[#64748b]">
                No matching shop found.
              </p>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.id === value;
                const isHighlighted = idx === activeIndex;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectOption(opt.id)}
                    className={`w-full flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#f1f5f9]'
                        : isHighlighted
                          ? 'bg-[#f8f9fb]'
                          : 'hover:bg-[#f8f9fb]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {opt.kind === 'shop' ? (
                        <span
                          className={`h-7 w-7 rounded-lg text-[11px] font-bold tracking-tight flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-[#0d1117] text-white'
                              : 'bg-[#eef1f5] text-[#0f172a]'
                          }`}
                        >
                          {opt.badgeText}
                        </span>
                      ) : (
                        <span className="h-7 w-7 rounded-lg bg-[#eef1f5] text-[#0f4c81] flex items-center justify-center shrink-0">
                          <Wallet className="h-3.5 w-3.5" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0f172a] truncate">
                          {opt.name}
                        </p>
                        <p className="text-[11px] text-[#64748b] truncate">
                          {opt.subtitle}
                        </p>
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="h-4 w-4 text-[#0d1117] shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          {(createHref || onCreateNew) && (
            <div className="border-t border-[#f1f3f6] bg-[#fafbfc] p-1.5">
              {onCreateNew ? (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onCreateNew();
                  }}
                  className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#0f4c81] hover:bg-white transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{createLabel}</span>
                </button>
              ) : (
                <Link
                  href={createHref!}
                  onClick={() => setOpen(false)}
                  className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#0f4c81] hover:bg-white transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{createLabel}</span>
                </Link>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
