'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Loader2,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import type { NigerianBank, NubanResolutionResult } from '@/lib/banks';

interface DepositQuote {
  reference: string;
  virtualAccount: {
    bankName: string;
    accountNumber: string;
    accountName: string;
  };
  amountNgn: number;
  token: string;
  tokenAmount: string;
  expiresAtIso: string;
  banner: string;
}

export interface BankTabPrefill {
  direction?: 'withdraw' | 'deposit';
  depositNgn?: string;
  withdrawAmount?: string;
  accountNumber?: string;
}

export function BankTab({ prefill }: { prefill?: BankTabPrefill | null } = {}) {
  const { fx, addActivity } = useTekPayWallet();
  const [direction, setDirection] = useState<'withdraw' | 'deposit'>(
    prefill?.direction ?? 'withdraw'
  );

  // Banks directory
  const [banks, setBanks] = useState<NigerianBank[]>([]);
  const [bankTotal, setBankTotal] = useState<number>(301);
  const [bankSearch, setBankSearch] = useState('');
  const [selectedBank, setSelectedBank] = useState<NigerianBank | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const bankBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (bankBoxRef.current && !bankBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropdownOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [dropdownOpen]);

  // Withdraw (MEC/tUSDT -> Naira Bank)
  const [accountNumber, setAccountNumber] = useState(prefill?.accountNumber ?? '');
  const [resolving, setResolving] = useState(false);
  const [nubanResult, setNubanResult] = useState<NubanResolutionResult | null>(null);
  const [nubanError, setNubanError] = useState<string | null>(null);
  const [withdrawToken, setWithdrawToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [withdrawAmount, setWithdrawAmount] = useState(prefill?.withdrawAmount ?? '50');
  const [cashoutRef, setCashoutRef] = useState<string | null>(null);
  const [cashoutSettled, setCashoutSettled] = useState(false);

  // Deposit (Naira Bank -> MEC/tUSDT)
  const [depositNgn, setDepositNgn] = useState(prefill?.depositNgn ?? '50000');
  const [depositToken, setDepositToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [depositQuote, setDepositQuote] = useState<DepositQuote | null>(null);
  const [depositSettled, setDepositSettled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!prefill) return;
    if (prefill.direction) setDirection(prefill.direction);
    if (prefill.depositNgn) setDepositNgn(prefill.depositNgn);
    if (prefill.withdrawAmount) setWithdrawAmount(prefill.withdrawAmount);
    if (prefill.accountNumber) setAccountNumber(prefill.accountNumber);
  }, [prefill]);

  useEffect(() => {
    fetch('/api/banks')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.banks)) {
          setBanks(data.banks);
          setBankTotal(data.totalCount || data.banks.length);
          const defaultBank =
            data.banks.find((b: NigerianBank) => /gtbank|guaranty/i.test(b.name)) ||
            data.banks[0];
          if (defaultBank) setSelectedBank(defaultBank);
        }
      })
      .catch(() => {});
  }, []);

  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return banks.slice(0, 40);
    return banks
      .filter(
        (b) =>
          b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q)
      )
      .slice(0, 40);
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

  function fillPaystackTestAccount() {
    const testBank =
      banks.find((b) => b.code === '001') || {
        name: 'Paystack Test Bank (Sandbox · 0001234567)',
        code: '001',
        slug: 'paystack-test-bank',
      };
    setSelectedBank(testBank);
    setBankSearch(testBank.name);
    setDropdownOpen(false);
    setAccountNumber('0001234567');
    void resolveNuban({ bank: testBank, account: '0001234567' });
  }

  const withdrawNum = Math.max(0, Number(withdrawAmount) || 0);
  const ngnReceive = Math.round(withdrawNum * fx.rates.NGN);

  async function lockCashout() {
    if (!nubanResult || !selectedBank) return;
    setBusy(true);
    try {
      const res = await fetch('/api/sandbox/bank-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'initiate_cashout',
          amountNgn: ngnReceive,
          bankName: selectedBank.name,
          accountNumber: nubanResult.accountNumber,
          accountName: nubanResult.accountName,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setCashoutRef(data.reference);
        setCashoutSettled(false);
      }
    } finally {
      setBusy(false);
    }
  }

  async function confirmCashoutWebhook() {
    if (!cashoutRef) return;
    setBusy(true);
    try {
      const res = await fetch('/api/sandbox/bank-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'confirm_webhook',
          reference: cashoutRef,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setCashoutSettled(true);
        addActivity({
          title: `Bank Payout → ${nubanResult?.accountName || 'Verified NUBAN'}`,
          subtitle: `${selectedBank?.name} · ₦${ngnReceive.toLocaleString('en-US')}`,
          amountLabel: `-${withdrawNum} ${withdrawToken}`,
          direction: 'out',
          status: 'Sandbox Settled',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  const depNgnNum = Math.max(1000, Number(depositNgn) || 0);
  const depTokenAmt = (depNgnNum / fx.rates.NGN).toFixed(2);

  async function createDepositVirtualAccount() {
    setBusy(true);
    setDepositSettled(false);
    try {
      const res = await fetch('/api/sandbox/bank-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_deposit',
          amountNgn: depNgnNum,
          token: depositToken,
          tokenAmount: depTokenAmt,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setDepositQuote(data as DepositQuote);
      }
    } finally {
      setBusy(false);
    }
  }

  async function confirmDepositWebhook() {
    if (!depositQuote) return;
    setBusy(true);
    try {
      const res = await fetch('/api/sandbox/bank-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'confirm_webhook',
          reference: depositQuote.reference,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setDepositSettled(true);
        addActivity({
          title: `Naira Bank Deposit (${depositQuote.reference})`,
          subtitle: `₦${depositQuote.amountNgn.toLocaleString('en-US')} → ME Network Wallet`,
          amountLabel: `+${depositQuote.tokenAmount} ${depositQuote.token}`,
          direction: 'in',
          status: 'Sandbox Settled',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Clean Single-Row Header + Inline Direction Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            Bank Bridge
          </h1>
          <p className="mt-0.5 text-xs text-[#525d6d] tabular-nums">
            {bankTotal} Nigerian banks · ₦{Math.round(fx.rates.NGN).toLocaleString('en-US')} / USD
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Bank bridge direction"
          className="inline-grid grid-cols-2 w-full sm:w-auto rounded-xl bg-[#f3f5f8] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={direction === 'withdraw'}
            onClick={() => setDirection('withdraw')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              direction === 'withdraw'
                ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                : 'text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-nowrap">Withdraw to Bank</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={direction === 'deposit'}
            onClick={() => setDirection('deposit')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              direction === 'deposit'
                ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                : 'text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-nowrap">Deposit Naira</span>
          </button>
        </div>
      </div>

      {/* WITHDRAW FLOW */}
      {direction === 'withdraw' ? (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
          <div className="p-5 sm:p-6 space-y-5">
            {/* Searchable Bank Combobox */}
            <div className="relative" ref={bankBoxRef}>
              <label
                htmlFor="bank-search-input"
                className="block text-xs font-semibold text-[#525d6d]"
              >
                Nigerian bank ({bankTotal} supported via Paystack NUBAN)
              </label>
              <div className="mt-1.5 relative">
                <Search className="h-4 w-4 text-[#525d6d] absolute left-3.5 top-3 pointer-events-none" />
                <input
                  id="bank-search-input"
                  type="text"
                  role="combobox"
                  aria-expanded={dropdownOpen}
                  aria-controls="bank-options-listbox"
                  value={dropdownOpen ? bankSearch : selectedBank?.name || bankSearch}
                  onFocus={() => {
                    setDropdownOpen(true);
                    setBankSearch('');
                  }}
                  onChange={(e) => {
                    setBankSearch(e.target.value);
                    setDropdownOpen(true);
                  }}
                  placeholder="Search OPay, GTBank, Kuda, Moniepoint, Access…"
                  className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] pl-10 pr-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
              </div>

              {dropdownOpen && (
                <div
                  id="bank-options-listbox"
                  role="listbox"
                  className="absolute z-30 mt-1.5 max-h-60 w-full overflow-y-auto rounded-xl border border-[#e5e9f0] bg-white shadow-[0_10px_28px_rgba(15,23,42,0.08)] divide-y divide-[#f1f3f6]"
                >
                  {filteredBanks.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-[#525d6d]">
                      No matching bank found. Try another name or bank code.
                    </p>
                  ) : (
                    filteredBanks.map((b) => (
                      <button
                        key={`${b.code}-${b.name}`}
                        type="button"
                        role="option"
                        aria-selected={selectedBank?.code === b.code}
                        onClick={() => {
                          setSelectedBank(b);
                          setBankSearch(b.name);
                          setDropdownOpen(false);
                          setNubanResult(null);
                        }}
                        className="w-full flex items-center justify-between px-4 py-2.5 text-left text-xs hover:bg-[#f8f9fb] cursor-pointer"
                      >
                        <span className="font-medium text-[#0f172a]">{b.name}</span>
                        <span className="font-mono text-[#525d6d]">{b.code}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* 10-Digit NUBAN Account Verification */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="nuban-account-input"
                  className="text-xs font-semibold text-[#525d6d]"
                >
                  10-digit NUBAN account number
                </label>
                <button
                  type="button"
                  onClick={fillPaystackTestAccount}
                  className="text-xs font-medium text-[#0f4c81] hover:underline cursor-pointer"
                >
                  Try Paystack sandbox test account
                </button>
              </div>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="nuban-account-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  value={accountNumber}
                  onChange={(e) => {
                    setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
                    setNubanResult(null);
                    setNubanError(null);
                  }}
                  placeholder="0001234567"
                  className="flex-1 min-w-0 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
                <button
                  type="button"
                  disabled={accountNumber.length !== 10 || resolving}
                  onClick={() => void resolveNuban()}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
                >
                  {resolving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{resolving ? 'Verifying…' : 'Verify Name'}</span>
                </button>
              </div>
            </div>

            {nubanError && (
              <p className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-4 py-3 text-xs text-[#991b1b]">
                {nubanError}
              </p>
            )}

            {nubanResult && (
              <div className="rounded-xl bg-[#f3f5f8] px-4 py-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#0f4c81] flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{nubanResult.accountName}</span>
                  </p>
                  <p className="mt-0.5 text-[#525d6d]">
                    {nubanResult.bankName} ·{' '}
                    <span className="font-mono text-[#0f172a]">
                      {nubanResult.accountNumber}
                    </span>
                  </p>
                </div>
                <span className="text-[11px] font-medium text-[#525d6d]">
                  {nubanResult.mode === 'live-paystack'
                    ? 'Verified live via Paystack'
                    : 'Verified via NUBAN'}
                </span>
              </div>
            )}

            {/* Amount & Settlement Asset */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <label
                  htmlFor="withdraw-amount-input"
                  className="block text-xs font-semibold text-[#525d6d]"
                >
                  Amount to cash out
                </label>
                <input
                  id="withdraw-amount-input"
                  type="number"
                  min="1"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
              </div>
              <div>
                <span className="block text-xs font-semibold text-[#525d6d]">
                  Source asset
                </span>
                <div
                  role="group"
                  aria-label="Withdraw asset"
                  className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f3f5f8] p-1"
                >
                  {(['tUSDT', 'MEC'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={withdrawToken === t}
                      onClick={() => setWithdrawToken(t)}
                      className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        withdrawToken === t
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

          {/* Hairline Summary Footer */}
          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-4 rounded-b-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#525d6d]">Recipient receives in bank</p>
              <p className="mt-0.5 text-2xl font-bold text-[#0f172a] tabular-nums">
                ₦{ngnReceive.toLocaleString('en-US')}
              </p>
            </div>
            <button
              type="button"
              disabled={!nubanResult || busy}
              onClick={() => void lockCashout()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4 shrink-0" />
              )}
              <span>Lock Escrow &amp; Payout</span>
            </button>
          </div>

          {cashoutRef && (
            <div className="border-t border-[#f1f3f6] px-5 sm:px-6 py-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#0f172a]">
                  Cashout Ref: <code className="font-mono">{cashoutRef}</code>
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    cashoutSettled
                      ? 'bg-[#eff6ff] text-[#0f4c81]'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {cashoutSettled
                    ? 'Naira Disbursed & Escrow Released'
                    : 'Escrow Locked · Pending Bank Rail'}
                </span>
              </div>
              {!cashoutSettled && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void confirmCashoutWebhook()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 cursor-pointer"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Confirm Signed Bank Settlement</span>
                </button>
              )}
            </div>
          )}
        </section>
      ) : (
        /* DEPOSIT FLOW */
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
          <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="deposit-ngn-input"
                className="block text-xs font-semibold text-[#525d6d]"
              >
                Deposit amount (NGN ₦)
              </label>
              <input
                id="deposit-ngn-input"
                type="number"
                min="1000"
                step="1000"
                value={depositNgn}
                onChange={(e) => setDepositNgn(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
              />
            </div>
            <div>
              <span className="block text-xs font-semibold text-[#525d6d]">
                Receive on ME Network
              </span>
              <div
                role="group"
                aria-label="Deposit asset"
                className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f3f5f8] p-1"
              >
                {(['tUSDT', 'MEC'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={depositToken === t}
                    onClick={() => setDepositToken(t)}
                    className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      depositToken === t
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

          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#525d6d]">You receive on ME Testnet</p>
              <p className="mt-0.5 text-2xl font-bold text-[#0f172a] font-mono tabular-nums">
                {depTokenAmt} {depositToken}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void createDepositVirtualAccount()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Generate Virtual Account</span>
            </button>
          </div>

          {depositQuote && (
            <div className="border-t border-[#f1f3f6] px-5 sm:px-6 py-5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#0f4c81] flex items-center gap-1.5">
                  <Clock className="h-4 w-4" />
                  <span>30-Min Escrow Virtual Account</span>
                </span>
                <span className="font-mono text-[#525d6d]">{depositQuote.reference}</span>
              </div>

              <div className="divide-y divide-[#f1f3f6] rounded-xl border border-[#e8ecf2] bg-[#fafbfc] px-4">
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-[#525d6d]">Bank</span>
                  <span className="font-semibold text-[#0f172a]">
                    {depositQuote.virtualAccount.bankName}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-[#525d6d]">Account number</span>
                  <span className="font-mono text-sm font-bold text-[#0f172a] tabular-nums">
                    {depositQuote.virtualAccount.accountNumber}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-[#525d6d]">Exact transfer</span>
                  <span className="font-semibold text-[#0f172a] tabular-nums">
                    ₦{depositQuote.amountNgn.toLocaleString('en-US')}
                  </span>
                </div>
              </div>

              {depositSettled ? (
                <p className="font-semibold text-[#0f4c81] flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Webhook verified! Credited {depositQuote.tokenAmount}{' '}
                    {depositQuote.token} to your wallet.
                  </span>
                </p>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void confirmDepositWebhook()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 cursor-pointer"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Simulate Bank Transfer Received</span>
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
