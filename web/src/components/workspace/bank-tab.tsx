'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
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

export function BankTab() {
  const { fx, addActivity } = useTekPayWallet();
  const [direction, setDirection] = useState<'withdraw' | 'deposit'>('withdraw');

  // Banks directory
  const [banks, setBanks] = useState<NigerianBank[]>([]);
  const [bankTotal, setBankTotal] = useState<number>(300);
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
  const [accountNumber, setAccountNumber] = useState('');
  const [resolving, setResolving] = useState(false);
  const [nubanResult, setNubanResult] = useState<NubanResolutionResult | null>(null);
  const [nubanError, setNubanError] = useState<string | null>(null);
  const [withdrawToken, setWithdrawToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [withdrawAmount, setWithdrawAmount] = useState('50');
  const [cashoutRef, setCashoutRef] = useState<string | null>(null);
  const [cashoutSettled, setCashoutSettled] = useState(false);

  // Deposit (Naira Bank -> MEC/tUSDT)
  const [depositNgn, setDepositNgn] = useState('50000');
  const [depositToken, setDepositToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [depositQuote, setDepositQuote] = useState<DepositQuote | null>(null);
  const [depositSettled, setDepositSettled] = useState(false);
  const [busy, setBusy] = useState(false);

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

  async function resolveNuban() {
    if (!selectedBank) return;
    setNubanError(null);
    setNubanResult(null);
    setResolving(true);
    try {
      const res = await fetch('/api/banks/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountNumber,
          bankCode: selectedBank.code,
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
    <div className="space-y-4">
      {/* Live Rail Banner */}
      <div className="rounded-2xl border border-[#d5dee9] bg-[#f1f5f9] p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[#0f4c81] font-semibold">
          <Building2 className="h-4 w-4 shrink-0" />
          <span>
            Corridor #1: Nigerian Naira (₦) · {bankTotal} Live Banks · 1 USD = ₦
            {Math.round(fx.rates.NGN).toLocaleString('en-US')}
          </span>
        </div>
        <span className="rounded-full bg-white border border-[#d5dee9] px-2.5 py-0.5 text-[11px] font-medium text-[#0f4c81]">
          NAIRA_RAIL_MODE=sandbox
        </span>
      </div>

      {/* Direction Switcher */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#e6e8ec] bg-white p-1">
        <button
          type="button"
          onClick={() => setDirection('withdraw')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-semibold cursor-pointer ${
            direction === 'withdraw'
              ? 'bg-[#0d1117] text-white'
              : 'text-[#526071] hover:text-[#0f172a]'
          }`}
        >
          <ArrowUpRight className="h-3.5 w-3.5" />
          Withdraw to Bank (₦)
        </button>
        <button
          type="button"
          onClick={() => setDirection('deposit')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-semibold cursor-pointer ${
            direction === 'deposit'
              ? 'bg-[#0d1117] text-white'
              : 'text-[#526071] hover:text-[#0f172a]'
          }`}
        >
          <ArrowDownLeft className="h-3.5 w-3.5" />
          Deposit Naira (₦ → MEC)
        </button>
      </div>

      {/* WITHDRAW FLOW */}
      {direction === 'withdraw' ? (
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5 space-y-4">
          {/* Searchable Bank Combobox */}
          <div className="relative" ref={bankBoxRef}>
            <label htmlFor="bank-search-input" className="text-xs font-medium text-[#526071]">
              Select Nigerian Bank ({bankTotal} supported)
            </label>
            <div className="mt-1 relative">
              <Search className="h-4 w-4 text-[#526071] absolute left-3 top-3" />
              <input
                id="bank-search-input"
                type="text"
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
                className="w-full rounded-xl border border-[#e6e8ec] bg-[#f7f9fc] pl-9 pr-3.5 py-2.5 text-sm text-[#0f172a] focus:outline-none focus:border-[#0d1117]"
              />
            </div>

            {dropdownOpen && (
              <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-[#e6e8ec] bg-white shadow-lg">
                {filteredBanks.map((b) => (
                  <button
                    key={`${b.code}-${b.name}`}
                    type="button"
                    onClick={() => {
                      setSelectedBank(b);
                      setBankSearch(b.name);
                      setDropdownOpen(false);
                      setNubanResult(null);
                    }}
                    className="w-full flex items-center justify-between px-3.5 py-2 text-left text-xs hover:bg-[#f1f5f9] cursor-pointer"
                  >
                    <span className="font-medium text-[#0f172a]">{b.name}</span>
                    <span className="font-mono text-[#526071]">{b.code}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 10-Digit NUBAN Account Verification */}
          <div>
            <label className="text-xs font-medium text-[#526071]">
              10-Digit NUBAN Account Number
            </label>
            <div className="mt-1 flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={accountNumber}
                onChange={(e) => {
                  setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
                  setNubanResult(null);
                }}
                placeholder="e.g. 0123456789"
                className="flex-1 min-w-0 rounded-xl border border-[#e6e8ec] bg-[#f7f9fc] px-3.5 py-2.5 text-sm font-mono text-[#0f172a] focus:outline-none focus:border-[#0d1117]"
              />
              <button
                type="button"
                disabled={accountNumber.length !== 10 || resolving}
                onClick={() => void resolveNuban()}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#0f172a] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1e293b] disabled:opacity-50 cursor-pointer"
              >
                {resolving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Verify Name
              </button>
            </div>
          </div>

          {nubanError && (
            <p className="rounded-xl bg-[#fef2f2] border border-[#fecaca] p-3 text-xs text-[#991b1b]">
              {nubanError}
            </p>
          )}

          {nubanResult && (
            <div className="rounded-xl border border-[#d5dee9] bg-[#f1f5f9]/70 p-3.5 text-xs">
              <p className="font-semibold text-[#0f4c81] flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {nubanResult.accountName}
              </p>
              <p className="mt-1 text-[#334155]">
                {nubanResult.bankName} · <span className="font-mono">{nubanResult.accountNumber}</span>
              </p>
              <p className="mt-1 text-[11px] text-[#526071]">{nubanResult.note}</p>
            </div>
          )}

          {/* Amount & Quote */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-[#526071]">
                Amount to Cash Out
              </label>
              <input
                type="number"
                min="1"
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#e6e8ec] bg-[#f7f9fc] px-3.5 py-2.5 text-sm font-mono text-[#0f172a]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[#526071]">Asset</label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {(['tUSDT', 'MEC'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setWithdrawToken(t)}
                    className={`rounded-xl border py-2.5 text-xs font-semibold cursor-pointer ${
                      withdrawToken === t
                        ? 'border-[#0d1117] bg-[#f1f5f9] text-[#0f4c81]'
                        : 'border-[#e6e8ec] bg-white text-[#526071]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#e6e8ec] bg-[#f7f9fc] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#526071]">Recipient receives in bank</p>
              <p className="text-xl font-semibold text-[#0f172a]">
                ₦{ngnReceive.toLocaleString('en-US')}
              </p>
            </div>
            <button
              type="button"
              disabled={!nubanResult || busy}
              onClick={() => void lockCashout()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              Lock Escrow &amp; Payout
            </button>
          </div>

          {cashoutRef && (
            <div className="rounded-xl border border-[#e6e8ec] bg-[#f7f9fc] p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0f172a]">
                  Cashout Ref: <code className="font-mono">{cashoutRef}</code>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    cashoutSettled
                      ? 'bg-[#f1f5f9] text-[#0f4c81]'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {cashoutSettled ? 'Naira Disbursed & Escrow Released' : 'Escrow Locked · Pending Bank Rail'}
                </span>
              </div>
              {!cashoutSettled && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void confirmCashoutWebhook()}
                  className="rounded-lg bg-[#0f172a] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1e293b] cursor-pointer"
                >
                  Trigger Signed Sandbox Bank Confirmation
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        /* DEPOSIT FLOW */
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-[#526071]">
                Deposit Amount (NGN ₦)
              </label>
              <input
                type="number"
                min="1000"
                step="1000"
                value={depositNgn}
                onChange={(e) => setDepositNgn(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#e6e8ec] bg-[#f7f9fc] px-3.5 py-2.5 text-sm font-mono text-[#0f172a]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[#526071]">
                Receive on ME Network
              </label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {(['tUSDT', 'MEC'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDepositToken(t)}
                    className={`rounded-xl border py-2.5 text-xs font-semibold cursor-pointer ${
                      depositToken === t
                        ? 'border-[#0d1117] bg-[#f1f5f9] text-[#0f4c81]'
                        : 'border-[#e6e8ec] bg-white text-[#526071]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#e6e8ec] bg-[#f7f9fc] p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-[#526071]">You receive on ME Testnet</p>
              <p className="text-xl font-semibold text-[#0f172a] font-mono">
                {depTokenAmt} {depositToken}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void createDepositVirtualAccount()}
              className="rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] cursor-pointer"
            >
              Generate Virtual Account
            </button>
          </div>

          {depositQuote && (
            <div className="rounded-xl border border-[#d5dee9] bg-[#f1f5f9]/60 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0f4c81] flex items-center gap-1.5">
                  <Clock className="h-4 w-4" />
                  30-Min Escrow Virtual Account
                </span>
                <span className="font-mono text-[#0f4c81]">{depositQuote.reference}</span>
              </div>
              <div className="rounded-lg bg-white border border-[#d5dee9] p-3 space-y-1">
                <p className="text-[#526071]">
                  Bank: <strong className="text-[#0f172a]">{depositQuote.virtualAccount.bankName}</strong>
                </p>
                <p className="text-[#526071]">
                  Account Number:{' '}
                  <strong className="font-mono text-sm text-[#0f172a]">
                    {depositQuote.virtualAccount.accountNumber}
                  </strong>
                </p>
                <p className="text-[#526071]">
                  Exact Transfer:{' '}
                  <strong className="text-[#0f172a]">
                    ₦{depositQuote.amountNgn.toLocaleString('en-US')}
                  </strong>
                </p>
              </div>
              <p className="text-[11px] text-[#334155]">{depositQuote.banner}</p>
              {depositSettled ? (
                <p className="font-semibold text-[#0f4c81] flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" />
                  Webhook Verified! Credited {depositQuote.tokenAmount} {depositQuote.token} to your wallet.
                </p>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void confirmDepositWebhook()}
                  className="rounded-lg bg-[#0f172a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e293b] cursor-pointer"
                >
                  Simulate Bank Transfer Received (Signed Webhook)
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
