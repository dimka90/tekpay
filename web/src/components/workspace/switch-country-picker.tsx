'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  Landmark,
  Search,
  Smartphone,
} from 'lucide-react';
import {
  getSwitchCountry,
  SWITCH_AFRICAN_COUNTRIES,
  type SwitchCountryCode,
} from '@/lib/switch-countries';

interface SwitchCountryPickerProps {
  id?: string;
  value: SwitchCountryCode;
  onChange: (code: SwitchCountryCode) => void;
  compact?: boolean;
}

export function SwitchCountryPicker({
  id,
  value,
  onChange,
  compact = false,
}: SwitchCountryPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selected = useMemo(() => getSwitchCountry(value), [value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SWITCH_AFRICAN_COUNTRIES;
    return SWITCH_AFRICAN_COUNTRIES.filter((c) =>
      `${c.name} ${c.code} ${c.currency} ${c.channelLabel} ${c.providers}`
        .toLowerCase()
        .includes(q)
    );
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const idx = filtered.findIndex((c) => c.code === value);
    setActiveIndex(idx >= 0 ? idx : 0);
  }, [open, filtered, value]);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < 280 && spaceAbove > spaceBelow;
    const width = Math.max(rect.width, 260);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.max(8, Math.min(maxLeft, rect.left));
    setMenuStyle({
      position: 'fixed',
      left,
      width: rect.width,
      minWidth: 260,
      zIndex: 700,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + 8 }
        : { top: rect.bottom + 8 }),
    });
  }, []);

  useEffect(() => {
    if (!open) {
      setMenuStyle(null);
      return;
    }
    updateMenuPosition();
    const frame = window.requestAnimationFrame(() => {
      updateMenuPosition();
      searchInputRef.current?.focus();
    });
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onViewportChange = () => updateMenuPosition();
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updateMenuPosition]);

  function selectCode(code: SwitchCountryCode) {
    onChange(code);
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  }

  function handleListKeyDown(e: React.KeyboardEvent) {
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
      if (target) selectCode(target.code);
    }
  }

  const SelectedRailIcon =
    selected.channel === 'BANK' ? Landmark : Smartphone;

  return (
    <div ref={rootRef} className="relative">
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
        className={`w-full flex items-center justify-between gap-3 rounded-xl border text-left transition-[border-color,box-shadow,background-color] duration-150 cursor-pointer ${
          compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
        } ${
          open
            ? 'border-[#0d1117] bg-white ring-[3px] ring-[#0d1117]/[0.06]'
            : 'border-[#dfe5ee] bg-white hover:border-[#c7d1df] focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.06] focus:outline-none'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`shrink-0 inline-flex items-center justify-center rounded-lg border border-[#e2e8f0] bg-white font-mono font-bold tracking-tight text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
              compact ? 'h-7 w-7 text-[10.5px]' : 'h-9 w-9 text-[11.5px]'
            }`}
          >
            {selected.code}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`font-semibold text-[#0f172a] truncate ${
                  compact ? 'text-xs' : 'text-sm'
                }`}
              >
                {selected.name}
              </span>
              <span className="text-[#cbd5e1]" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#525d6d] truncate">
                <SelectedRailIcon className="h-3 w-3 shrink-0 text-[#64748b]" />
                <span className="truncate">{selected.channelLabel}</span>
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[#64748b] truncate">
              {selected.providers}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="rounded-md bg-[#eef1f5] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#334155]">
            {selected.currency}
          </span>
          <ChevronDown
            className={`h-4 w-4 text-[#64748b] transition-transform duration-150 ${
              open ? 'rotate-180 text-[#0f172a]' : ''
            }`}
          />
        </div>
      </button>

      {open && menuStyle && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              style={menuStyle}
              className="rounded-2xl border border-[#e2e8f0] bg-white shadow-[0_18px_42px_rgba(15,23,42,0.16)]"
            >
          <div className="border-b border-[#f1f3f6] px-3 py-2.5 flex items-center gap-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-[#94a3b8]" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleListKeyDown}
              placeholder="Search country, currency, or M-Pesa, MTN, Wave…"
              aria-label="Filter countries and payment rails"
              className="w-full bg-transparent text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none"
            />
          </div>

          <div
            id={id ? `${id}-listbox` : undefined}
            role="listbox"
            aria-label="Supported African payment markets"
            className="max-h-72 overflow-y-auto p-1.5 space-y-0.5"
          >
            {filtered.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-[#64748b]">
                No matching country or provider.
              </p>
            ) : (
              filtered.map((item, idx) => {
                const isSelected = item.code === selected.code;
                const isActive = idx === activeIndex;
                const RailIcon = item.channel === 'BANK' ? Landmark : Smartphone;
                return (
                  <button
                    key={item.code}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectCode(item.code)}
                    className={`w-full flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#f1f5f9]'
                        : isActive
                          ? 'bg-[#f8f9fb]'
                          : 'hover:bg-[#f8f9fb]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`shrink-0 inline-flex h-8 w-8 items-center justify-center rounded-lg border font-mono text-[11px] font-bold ${
                          isSelected
                            ? 'border-[#0d1117] bg-[#0d1117] text-white'
                            : 'border-[#e2e8f0] bg-white text-[#0f172a]'
                        }`}
                      >
                        {item.code}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#0f172a] truncate">
                            {item.name}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#f3f5f8] px-1.5 py-0.5 text-[10px] font-medium text-[#525d6d] shrink-0">
                            <RailIcon className="h-2.5 w-2.5 text-[#64748b]" />
                            <span>{item.channelLabel}</span>
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#64748b] truncate">
                          {item.providers}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[11px] font-semibold text-[#525d6d]">
                        {item.currency}
                      </span>
                      <span className="inline-flex h-4 w-4 items-center justify-center">
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 text-[#0d1117]" />
                        )}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>,
            document.body
          )
        : null}
    </div>
  );
}
