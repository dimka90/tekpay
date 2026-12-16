'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import type { NigerianBank, NubanResolutionResult } from '@/lib/banks';

export interface InlineDepositQuote {
  reference: string;
  virtualAccount: {
    bankName: string;
    accountNumber: string;
    accountName: string;
  };
  amountNgn: number;
  token: 'tUSDT' | 'MEC';
  tokenAmount: string;
  expiresAtIso: string;
}

export interface InlineBankReceipt {
  reference: string;
  bankReceiptId: string;
  amountNgn: number;
  tokenAmount: string;
  token: 'tUSDT' | 'MEC';
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
}

// Module-level banks cache so multiple chat cards don't re-fetch 301 banks
let cachedBanks: NigerianBank[] | null = null;
let cachedBanksPromise: Promise<NigerianBank[]> | null = null;

export async function fetchBanksCached(): Promise<NigerianBank[]> {
  if (cachedBanks) return cachedBanks;
  if (!cachedBanksPromise) {
    cachedBanksPromise = fetch('/api/banks')
      .then((r) => r.json())
      .then((data) => {
        const list = Array.isArray(data.banks) ? (data.banks as NigerianBank[]) : [];
        if (list.length > 0) cachedBanks = list;
        return list;
      })
      .catch(() => {
        cachedBanksPromise = null;
        return [];
      });
  }
  return cachedBanksPromise;
}

export function InlineBankDepositCard({
  quote: initialQuote,
  ngnPerUsd,
  receipt: initialReceipt,
  onSettled,
}: {
  quote: InlineDepositQuote;
  ngnPerUsd: number;
  receipt?: InlineBankReceipt | null;
  onSettled?: (receipt: InlineBankReceipt) => void;
}) {
  const { addActivity } = useTekPayWallet();
  const [quote, setQuote] = useState<InlineDepositQuote>(initialQuote);
  const [receipt, setReceipt] = useState<InlineBankReceipt | null>(
    initialReceipt ?? null
  );
  const [copiedAcct, setCopiedAcct] = useState(false);
  const [switchingToken, setSwitchingToken] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function copyAccount() {
    try {
      await navigator.clipboard.writeText(quote.virtualAccount.accountNumber);
      setCopiedAcct(true);
      setTimeout(() => setCopiedAcct(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  async function switchToken(nextToken: 'tUSDT' | 'MEC') {
    if (nextToken === quote.token || receipt || switchingToken) return;
    setSwitchingToken(true);
    setError(null);
    try {
      const tokenAmount = (quote.amountNgn / ngnPerUsd).toFixed(2);
      const res = await fetch('/api/sandbox/bank-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_deposit',
          amountNgn: quote.amountNgn,
          token: nextToken,
          tokenAmount,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setQuote({
          reference: data.reference,
          virtualAccount: data.virtualAccount,
          amountNgn: data.amountNgn,
          token: nextToken,
          tokenAmount: data.tokenAmount,
          expiresAtIso: data.expiresAtIso,
        });
      }
    } catch {
      setError('Could not refresh virtual account. Please try again.');
    } finally {
      setSwitchingToken(false);
    }
  }

  async function confirmTransfer() {
    if (confirming || receipt) return;
    setConfirming(true);
    setError(null);
    try {
      const res = await fetch('/api/sandbox/bank-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'confirm_webhook',
          reference: quote.reference,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        throw new Error(data.error || 'Could not confirm transfer.');
      }
      const nextReceipt: InlineBankReceipt = {
        reference: quote.reference,
        bankReceiptId: data.bankReceiptId || `NIBSS-${quote.reference.slice(-6)}`,
        amountNgn: quote.amountNgn,
        tokenAmount: quote.tokenAmount,
        token: quote.token,
        bankName: quote.virtualAccount.bankName,
      };
      setReceipt(nextReceipt);
      onSettled?.(nextReceipt);
      addActivity({
        title: `Naira Bank Deposit (${quote.reference})`,
        subtitle: `₦${quote.amountNgn.toLocaleString('en-US')} → ME Network Wallet`,
        amountLabel: `+${quote.tokenAmount} ${quote.token}`,
        direction: 'in',
        status: 'Settled',
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to verify deposit right now.'
      );
    } finally {
      setConfirming(false);
    }
  }

  if (receipt) {
    return (
      <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>Deposit settled · +{receipt.tokenAmount} {receipt.token} credited</span>
          </span>
          <span className="text-[11.5px] font-mono text-[#64748b]">
            {receipt.bankReceiptId}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
          <div>
            <p className="text-[#64748b]">Transferred</p>
            <p className="mt-0.5 font-semibold text-[#0f172a] tabular-nums">
              ₦{receipt.amountNgn.toLocaleString('en-US')}
            </p>
          </div>
          <div>
            <p className="text-[#64748b]">Credited to wallet</p>
            <p className="mt-0.5 font-mono font-semibold text-[#0f172a] tabular-nums">
              +{receipt.tokenAmount} {receipt.token}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
      {/* Top Amount + Token Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-baseline gap-6">
          <div>
            <p className="text-[11.5px] text-[#64748b]">Transfer exactly</p>
            <p className="mt-0.5 text-lg font-bold text-[#0f172a] tabular-nums">
              ₦{quote.amountNgn.toLocaleString('en-US')}
            </p>
          </div>
          <div>
            <p className="text-[11.5px] text-[#64748b]">You receive</p>
            <p className="mt-0.5 text-lg font-bold font-mono text-[#0f172a] tabular-nums">
              ~{quote.tokenAmount} {quote.token}
            </p>
          </div>
        </div>

        <div
          className="inline-flex items-center rounded-lg bg-[#f3f5f8] p-0.5"
          role="group"
          aria-label="Receive token"
        >
          {(['tUSDT', 'MEC'] as const).map((tk) => (
            <button
              key={tk}
              type="button"
              disabled={switchingToken}
              onClick={() => void switchToken(tk)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                quote.token === tk
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#64748b] hover:text-[#0f172a]'
              }`}
            >
              {tk}
            </button>
          ))}
        </div>
      </div>

      {/* Testnet Sandbox Virtual Account Details */}
      <div className="rounded-xl border border-[#e8ecf2] bg-[#f8f9fb] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#eceef2]">
          <span className="inline-flex items-center rounded-full border border-amber-200/80 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800">
            Testnet Bank Sandbox
          </span>
          <span className="text-[11px] text-[#64748b]">
            Simulated · do not send real Naira
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[#64748b]">Bank</span>
          <span className="font-medium text-[#0f172a] text-right">
            {quote.virtualAccount.bankName}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-[#64748b]">Account number</span>
          <button
            type="button"
            onClick={() => void copyAccount()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1 font-mono text-sm font-bold text-[#0f172a] hover:border-[#cfd7e3] transition-colors cursor-pointer tabular-nums"
          >
            <span>{quote.virtualAccount.accountNumber}</span>
            {copiedAcct ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[#64748b]" />
            )}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[#64748b]">Account name</span>
          <span className="font-medium text-[#0f172a] text-right">
            {quote.virtualAccount.accountName}
          </span>
        </div>

        <div className="pt-2 border-t border-[#eceef2] flex items-center justify-between gap-2 text-[11.5px] text-[#64748b]">
          <span className="font-mono">Ref: {quote.reference}</span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" />
            <span>Expires in 30 min</span>
          </span>
        </div>
      </div>

      {error && <p className="text-xs text-[#991b1b] font-medium">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
        <span className="text-xs text-[#64748b] tabular-nums">
          Live rate: ₦{ngnPerUsd.toLocaleString('en-US')} / USD
        </span>
        <button
          type="button"
          disabled={confirming || switchingToken}
          onClick={() => void confirmTransfer()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
        >
          {confirming && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>
            {confirming ? 'Settling test deposit…' : 'Confirm test transfer'}
          </span>
        </button>
      </div>
    </div>
  );
}

export function InlineBankCashoutCard({
  amountNgn,
  tokenAmount,
  token,
  ngnPerUsd,
  initialAccountNumber,
  initialBankHint,
  receipt: initialReceipt,
  onSettled,
}: {
  amountNgn: number;
  tokenAmount: string;
  token: 'tUSDT' | 'MEC';
  ngnPerUsd: number;
  initialAccountNumber?: string;
  initialBankHint?: string;
  receipt?: InlineBankReceipt | null;
  onSettled?: (receipt: InlineBankReceipt) => void;
}) {
  const { addActivity } = useTekPayWallet();
  const [banks, setBanks] = useState<NigerianBank[]>([]);
  const [selectedBank, setSelectedBank] = useState<NigerianBank | null>(null);
  const [bankSearch, setBankSearch] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [accountNumber, setAccountNumber] = useState(initialAccountNumber || '');
  const [resolving, setResolving] = useState(false);
  const [nubanResult, setNubanResult] = useState<NubanResolutionResult | null>(
    null
  );
  const [nubanError, setNubanError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendStep, setSendStep] = useState<string>('');
  const [receipt, setReceipt] = useState<InlineBankReceipt | null>(
    initialReceipt ?? null
  );
  const bankBoxRef = useRef<HTMLDivElement | null>(null);
  const autoResolvedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    fetchBanksCached().then((list) => {
      if (!alive || list.length === 0) return;
      setBanks(list);

      let matched: NigerianBank | undefined;
      if (initialBankHint) {
        const hint = initialBankHint.toLowerCase();
        matched = list.find(
          (b) =>
            b.name.toLowerCase().includes(hint) ||
            b.slug.toLowerCase().includes(hint)
        );
      }
      if (!matched) {
        matched =
          list.find((b) => /gtbank|guaranty/i.test(b.name)) || list[0];
      }
      if (matched) {
        setSelectedBank((prev) => prev ?? matched);
        if (
          initialAccountNumber &&
          initialAccountNumber.length === 10 &&
          !autoResolvedRef.current &&
          !initialReceipt
        ) {
          autoResolvedRef.current = true;
          void resolveNuban({ bank: matched, account: initialAccountNumber });
        }
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (bankBoxRef.current && !bankBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [dropdownOpen]);

  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return banks.slice(0, 30);
    return banks
      .filter(
        (b) =>
          b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [banks, bankSearch]);

  async function resolveNuban(override?: { bank: NigerianBank; account: string }) {
    const targetBank = override?.bank ?? selectedBank;
    const targetAccount = override?.account ?? accountNumber;
    if (!targetBank || targetAccount.length !== 10) return;
    setNubanError(null);
    setNubanResult(null);
    setResolving(true);
    try {
      const res = await fetch('/api/banks/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountNumber: targetAccount,
          bankCode: targetBank.code,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setNubanError(data.error || 'Could not verify NUBAN account.');
      } else {
        setNubanResult(data as NubanResolutionResult);
      }
    } catch {
      setNubanError('Network error resolving account.');
    } finally {
      setResolving(false);
    }
  }

  function usePaystackTestAccount() {
    const testBank =
      banks.find((b) => b.code === '001') || {
        name: 'Paystack Test Bank (Sandbox · 0001234567)',
        code: '001',
        slug: 'paystack-test-bank',
      };
    setSelectedBank(testBank);
    setBankSearch('');
    setDropdownOpen(false);
    setAccountNumber('0001234567');
    void resolveNuban({ bank: testBank, account: '0001234567' });
  }

  async function executeCashout() {
    if (!nubanResult || !selectedBank || sending) return;
    setSending(true);
    setNubanError(null);
    setSendStep('Locking escrow…');
    try {
      const initRes = await fetch('/api/sandbox/bank-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'initiate_cashout',
          amountNgn,
          bankName: selectedBank.name,
          accountNumber: nubanResult.accountNumber,
          accountName: nubanResult.accountName,
        }),
      });
      const initData = await initRes.json();
      if (!initData.ok || !initData.reference) {
        throw new Error(initData.error || 'Could not initiate bank payout.');
      }

      setSendStep('Settling bank transfer…');
      const confRes = await fetch('/api/sandbox/bank-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'confirm_webhook',
          reference: initData.reference,
        }),
      });
      const confData = await confRes.json();
      if (!confData.ok) {
        throw new Error(confData.error || 'Could not confirm bank payout.');
      }

      const nextReceipt: InlineBankReceipt = {
        reference: initData.reference,
        bankReceiptId:
          confData.bankReceiptId || `NIBSS-${initData.reference.slice(-6)}`,
        amountNgn,
        tokenAmount,
        token,
        bankName: selectedBank.name,
        accountName: nubanResult.accountName,
        accountNumber: nubanResult.accountNumber,
      };
      setReceipt(nextReceipt);
      onSettled?.(nextReceipt);
      addActivity({
        title: `Bank Payout → ${nubanResult.accountName}`,
        subtitle: `${selectedBank.name} · ₦${amountNgn.toLocaleString('en-US')}`,
        amountLabel: `-${tokenAmount} ${token}`,
        direction: 'out',
        status: 'Settled',
      });
    } catch (err) {
      setNubanError(
        err instanceof Error ? err.message : 'Unable to send payout right now.'
      );
    } finally {
      setSending(false);
      setSendStep('');
    }
  }

  if (receipt) {
    return (
      <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              ₦{receipt.amountNgn.toLocaleString('en-US')} sent to{' '}
              {receipt.accountName || 'Verified Account'}
            </span>
          </span>
          <span className="text-[11.5px] font-mono text-[#64748b]">
            {receipt.bankReceiptId}
          </span>
        </div>
        <p className="text-xs text-[#525d6d]">
          {receipt.bankName} · {receipt.accountNumber} · Debited {receipt.tokenAmount}{' '}
          {receipt.token}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
      {/* Top Conversion Summary */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-6">
          <div>
            <p className="text-[11.5px] text-[#64748b]">You send</p>
            <p className="mt-0.5 text-lg font-bold font-mono text-[#0f172a] tabular-nums">
              {tokenAmount} {token}
            </p>
          </div>
          <div>
            <p className="text-[11.5px] text-[#64748b]">Recipient gets</p>
            <p className="mt-0.5 text-lg font-bold text-[#0f172a] tabular-nums">
              ₦{amountNgn.toLocaleString('en-US')}
            </p>
          </div>
        </div>
        <span className="text-[11.5px] text-[#64748b] tabular-nums">
          ₦{ngnPerUsd.toLocaleString('en-US')} / USD
        </span>
      </div>

      {/* Bank + 10-Digit NUBAN Inline Verification */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {/* Searchable Bank Selector */}
          <div className="relative" ref={bankBoxRef}>
            <label className="block text-[11.5px] font-medium text-[#525d6d] mb-1">
              Nigerian bank ({banks.length || 301} banks)
            </label>
            <button
              type="button"
              onClick={() => setDropdownOpen((v) => !v)}
              className="w-full h-10 flex items-center justify-between gap-2 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 text-left text-xs font-medium text-[#0f172a] hover:border-[#cfd7e3] hover:bg-white transition-[border-color,background-color] duration-150 cursor-pointer"
            >
              <span className="truncate flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-[#64748b] shrink-0" />
                <span className="truncate">
                  {selectedBank ? selectedBank.name : 'Select bank…'}
                </span>
              </span>
            </button>

            {dropdownOpen && (
              <div className="absolute left-0 right-0 z-30 mt-1 rounded-xl border border-[#e2e8f0] bg-white shadow-xl overflow-hidden">
                <div className="p-2 border-b border-[#f1f3f6] flex items-center gap-1.5">
                  <Search className="h-3.5 w-3.5 text-[#94a3b8] shrink-0" />
                  <input
                    type="text"
                    value={bankSearch}
                    onChange={(e) => setBankSearch(e.target.value)}
                    placeholder="Search GTBank, OPay, Kuda…"
                    autoFocus
                    className="w-full border-0 bg-transparent text-xs text-[#0f172a] placeholder:text-[#94a3b8] outline-none focus:outline-none focus-visible:outline-none focus:ring-0"
                  />
                </div>
                <div className="max-h-44 overflow-y-auto py-1">
                  {filteredBanks.map((b) => (
                    <button
                      key={`${b.code}-${b.slug}`}
                      type="button"
                      onClick={() => {
                        setSelectedBank(b);
                        setNubanResult(null);
                        setNubanError(null);
                        setDropdownOpen(false);
                      }}
                      className="w-full px-3 py-1.5 text-left text-xs text-[#0f172a] hover:bg-[#f3f5f8] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="truncate">{b.name}</span>
                      <span className="font-mono text-[10.5px] text-[#94a3b8] shrink-0">
                        {b.code}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 10-Digit NUBAN Account */}
          <div>
            <label className="block text-[11.5px] font-medium text-[#525d6d] mb-1">
              10-digit account number
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={accountNumber}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                  setAccountNumber(digits);
                  setNubanResult(null);
                  setNubanError(null);
                }}
                placeholder="0123456789"
                className="flex-1 min-w-0 h-10 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 text-sm font-mono font-semibold text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
              />
              <button
                type="button"
                disabled={resolving || accountNumber.length !== 10 || !selectedBank}
                onClick={() => void resolveNuban()}
                className="shrink-0 h-10 rounded-xl border border-[#e2e8f0] bg-white px-3.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-45 transition-colors cursor-pointer inline-flex items-center gap-1"
              >
                {resolving && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>Verify</span>
              </button>
            </div>
          </div>
        </div>

        {/* 1-Click Paystack Sandbox Test Account Helper */}
        {!nubanResult && (
          <button
            type="button"
            onClick={usePaystackTestAccount}
            className="text-[11.5px] font-medium text-[#0f4c81] hover:underline cursor-pointer"
          >
            Use Paystack test account (0001234567) →
          </button>
        )}

        {nubanError && (
          <p className="text-xs text-[#991b1b] font-medium">{nubanError}</p>
        )}

        {nubanResult && (
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#0f172a] truncate">
                  {nubanResult.accountName}
                </p>
                <p className="text-[11px] text-[#525d6d] truncate">
                  {selectedBank?.name} · {nubanResult.accountNumber}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 border border-emerald-200/80">
              Verified
            </span>
          </div>
        )}
      </div>

      {/* Confirm & Send Payout Footer */}
      <div className="pt-3 border-t border-[#f1f3f6] flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-[#64748b]">
          Paystack NUBAN (live) · Testnet payout sandbox
        </span>
        <button
          type="button"
          disabled={!nubanResult || sending}
          onClick={() => void executeCashout()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-40 transition-colors cursor-pointer"
        >
          {sending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>
            {sending
              ? sendStep || 'Sending…'
              : `Confirm & Send ₦${amountNgn.toLocaleString('en-US')}`}
          </span>
          {!sending && <ArrowRight className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}
