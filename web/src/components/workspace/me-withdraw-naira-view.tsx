'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import { signBrowserMsgSendToExternal } from '@/lib/me-client-wallet';

interface BankOption {
  code: string;
  name: string;
}

interface MeWithdrawOrder {
  reference: string;
  memo: string;
  treasuryMeAddress: string;
  amountUsdt: number;
  bridgeFeeUsdt: number;
  netUsdt: number;
  estimatedNgn: number;
  rate: number;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  status:
    | 'awaiting_me_deposit'
    | 'me_received'
    | 'bridging_to_bsc'
    | 'switch_paying'
    | 'completed'
    | 'failed'
    | 'cancelled';
  meDepositTxHash: string | null;
  meBridgeTxHash: string | null;
  error: string | null;
}

export function MeWithdrawNairaView() {
  const {
    addActivity,
    refreshBalances,
    managedMeAddress,
    managedMeUsdtBalance,
    managedMeMecBalance,
    getBrowserMeWallet,
  } = useTekPayWallet();

  const [sendMode, setSendMode] = useState<'managed' | 'external'>('managed');
  const managedBalNum = Number(managedMeUsdtBalance) || 0;
  const userHasOwnGas = (Number(managedMeMecBalance) || 0) >= 0.00012;

  const [banks, setBanks] = useState<BankOption[]>([]);
  const [selectedBank, setSelectedBank] = useState<BankOption | null>(null);
  const [bankQuery, setBankQuery] = useState('');
  const [bankOpen, setBankOpen] = useState(false);
  const bankDropdownRef = useRef<HTMLDivElement | null>(null);

  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState<string | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupErr, setLookupErr] = useState<string | null>(null);

  const [amountUsdt, setAmountUsdt] = useState('10');
  const [quoteNgn, setQuoteNgn] = useState<number | null>(null);
  const [quoteRate, setQuoteRate] = useState<number | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);

  const [treasuryInfo, setTreasuryInfo] = useState<{
    configured: boolean;
    gasReady?: boolean;
    mecBalance?: number;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<MeWithdrawOrder | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [polling, setPolling] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const loggedRefs = useRef<Set<string>>(new Set());

  useEffect(() => {
    fetch('/api/me/withdraw-naira', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) setTreasuryInfo(d);
      })
      .catch(() => {});

    fetch('/api/switch/banks')
      .then((r) => r.json())
      .then((d) => {
        if (d.ok && Array.isArray(d.banks)) {
          setBanks(d.banks);
          const def =
            d.banks.find((b: BankOption) => /opay|gtbank|guaranty/i.test(b.name)) ||
            d.banks[0];
          if (def) setSelectedBank(def);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!bankOpen) return;
    const onDown = (e: MouseEvent) => {
      if (bankDropdownRef.current && !bankDropdownRef.current.contains(e.target as Node)) {
        setBankOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [bankOpen]);

  const filteredBanks = useMemo(() => {
    const q = bankQuery.trim().toLowerCase();
    if (!q) return banks.slice(0, 60);
    return banks.filter((b) => b.name.toLowerCase().includes(q)).slice(0, 60);
  }, [banks, bankQuery]);

  // Live NUBAN lookup when 10 digits + bank selected
  useEffect(() => {
    const clean = accountNumber.replace(/\D/g, '');
    if (clean.length !== 10 || !selectedBank) {
      setAccountName(null);
      setLookupErr(null);
      return;
    }
    let cancelled = false;
    setLookupBusy(true);
    setLookupErr(null);
    fetch('/api/switch/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bankCode: selectedBank.code, accountNumber: clean }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (d.ok && d.accountName) {
          setAccountName(d.accountName);
        } else {
          setAccountName(null);
          setLookupErr(d.error || 'Could not verify account number.');
        }
      })
      .catch(() => {
        if (!cancelled) setLookupErr('Account lookup failed.');
      })
      .finally(() => {
        if (!cancelled) setLookupBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accountNumber, selectedBank]);

  // Live Switch offramp quote
  useEffect(() => {
    if (order) return;
    const num = Number(amountUsdt) || 0;
    if (num < 1.1) {
      setQuoteNgn(null);
      setQuoteRate(null);
      return;
    }
    let cancelled = false;
    setQuoteBusy(true);
    const timer = setTimeout(() => {
      fetch('/api/switch/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction: 'offramp', amount: Number((num - 0.02).toFixed(4)) }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (cancelled || !d.ok || !d.quote) return;
          setQuoteNgn(Math.round(Number(d.quote.destinationAmount || 0)));
          setQuoteRate(Number(d.quote.rate || 0));
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setQuoteBusy(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [amountUsdt, order]);

  useEffect(() => {
    if (!order?.treasuryMeAddress) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(order.treasuryMeAddress, {
      width: 172,
      margin: 1,
      color: { dark: '#0d1117', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [order?.treasuryMeAddress]);

  const pollOrder = useCallback(
    async (refToPoll: string) => {
      setPolling(true);
      try {
        const res = await fetch(
          `/api/me/withdraw-naira?reference=${encodeURIComponent(refToPoll)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (!res.ok || !data.ok || !data.order) return;
        const next = data.order as MeWithdrawOrder;
        setOrder(next);
        if (next.status === 'completed' && !loggedRefs.current.has(next.reference)) {
          loggedRefs.current.add(next.reference);
          addActivity({
            title: `ME Network Payout → ${next.accountName}`,
            subtitle: `${next.bankName} · ₦${next.estimatedNgn.toLocaleString('en-US')}`,
            amountLabel: `-${next.amountUsdt.toFixed(2)} USDT`,
            direction: 'out',
            status: 'Settled',
            txHash: next.meBridgeTxHash || next.reference,
          });
        }
      } catch {
        // Keep polling quietly
      } finally {
        setPolling(false);
      }
    },
    [addActivity]
  );

  useEffect(() => {
    if (!order) return;
    if (order.status === 'completed' || order.status === 'failed' || order.status === 'cancelled') {
      return;
    }
    const timer = setInterval(() => void pollOrder(order.reference), 8_000);
    return () => clearInterval(timer);
  }, [order, pollOrder]);

  async function copyVal(key: string, val: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  }

  async function handleStartWithdraw() {
    setError(null);
    const num = Number(amountUsdt) || 0;
    if (num < 1.1) {
      setError('Minimum ME Network withdrawal is 1.10 USDT.');
      return;
    }
    if (!selectedBank || !accountName) {
      setError('Verify your 10-digit Nigerian bank account first.');
      return;
    }
    if (sendMode === 'managed' && managedMeAddress && num > managedBalNum) {
      setError(
        `Insufficient balance in your TekPay ME wallet (available: ${managedBalNum.toFixed(2)} USDT). Deposit first or switch to External ME Pass.`
      );
      return;
    }
    setBusy(true);
    try {
      if (sendMode === 'managed' && managedMeAddress) {
        // 100% self-custodial browser signing: prepare -> sign locally -> broadcast
        const browserWallet = await getBrowserMeWallet();
        if (!browserWallet) {
          throw new Error('Could not access your browser ME Network wallet.');
        }
        const prepRes = await fetch('/api/me/tx/prepare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            senderMeAddress: browserWallet.meAddress,
            kind: 'withdraw_naira',
            amountUsdt: num,
            bankCode: selectedBank.code,
            bankName: selectedBank.name,
            accountNumber: accountNumber.replace(/\D/g, ''),
            accountName,
          }),
        });
        const prep = await prepRes.json();
        if (!prepRes.ok || !prep.ok) {
          throw new Error(prep.error || 'Could not prepare ME Network withdrawal.');
        }

        const txBytesBase64 = await signBrowserMsgSendToExternal({
          wallet: browserWallet,
          destBscAddress: prep.switchDepositAddress,
          netUsdtUnits: String(Math.round(Number(prep.netUsdt) * 1e6)),
          bridgeFeeUnits: String(Math.round(Number(prep.bridgeFeeUsdt) * 1e6)),
          accountNumber: BigInt(prep.accountNumber),
          sequence: BigInt(prep.sequence),
          memo: `TekPay ${prep.memo}`,
        });

        const bcRes = await fetch('/api/me/tx/broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            txBytesBase64,
            switchReference: prep.switchReference,
          }),
        });
        const bc = await bcRes.json();
        if (!bcRes.ok || !bc.ok || !bc.order) {
          throw new Error(bc.error || 'Could not broadcast ME Network withdrawal.');
        }
        setOrder(bc.order as MeWithdrawOrder);
        void refreshBalances();
        return;
      }

      const res = await fetch('/api/me/withdraw-naira', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountUsdt: num,
          bankCode: selectedBank.code,
          bankName: selectedBank.name,
          accountNumber: accountNumber.replace(/\D/g, ''),
          accountName,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.order) {
        throw new Error(data.error || 'Could not start ME Network withdrawal.');
      }
      setOrder(data.order as MeWithdrawOrder);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start withdrawal.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!order) return;
    setCancelling(true);
    try {
      await fetch(`/api/me/withdraw-naira?reference=${encodeURIComponent(order.reference)}`, {
        method: 'DELETE',
      }).catch(() => {});
    } finally {
      setCancelling(false);
      setOrder(null);
      setError(null);
    }
  }

  if (order) {
    if (order.status === 'completed') {
      return (
        <div className="p-5 sm:p-6 space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-emerald-950">
                Naira delivered to {order.accountName}
              </p>
              <p className="mt-0.5 text-xs text-emerald-800">
                ₦{order.estimatedNgn.toLocaleString('en-US')} sent to {order.bankName} (
                {order.accountNumber}) from {order.amountUsdt.toFixed(2)} ME USDT.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOrder(null)}
            className="rounded-xl border border-[#e2e8f0] bg-white px-4 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc] cursor-pointer"
          >
            New withdrawal
          </button>
        </div>
      );
    }

    const statusLabel =
      order.status === 'switch_paying'
        ? `Sending ₦${order.estimatedNgn.toLocaleString('en-US')} to ${order.bankName}…`
        : order.status === 'bridging_to_bsc' || order.status === 'me_received'
          ? 'Deposit received — sending payout to your bank…'
          : `Waiting for ${order.amountUsdt.toFixed(2)} USDT with memo ${order.memo}…`;

    const isAwaitingExternalDeposit = order.status === 'awaiting_me_deposit';

    return (
      <div className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          {isAwaitingExternalDeposit ? (
            <button
              type="button"
              onClick={() => void handleCancel()}
              disabled={cancelling}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Change bank or amount</span>
            </button>
          ) : (
            <span className="text-xs font-semibold text-[#0f172a]">
              Bank payout in progress
            </span>
          )}
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
            ₦{order.estimatedNgn.toLocaleString('en-US')} → {order.bankName}
          </span>
        </div>

        {isAwaitingExternalDeposit ? (
          <div className="rounded-2xl border border-[#e6eaf0] bg-[#f8f9fb] p-4 flex flex-col sm:flex-row items-center gap-4">
          {qrDataUrl && (
            <div className="shrink-0 rounded-xl border border-[#e2e8f0] bg-white p-2">
              <img src={qrDataUrl} alt="ME Network treasury QR" className="h-[132px] w-[132px]" />
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-3 w-full">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold text-[#64748b]">
                  Send from ME Pass / ME Wallet
                </p>
                <p className="text-lg font-bold text-[#0f172a] tabular-nums">
                  {order.amountUsdt.toFixed(2)} USDT
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyVal('amt', order.amountUsdt.toFixed(2))}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0f172a] hover:bg-[#f3f5f8] cursor-pointer"
              >
                {copiedKey === 'amt' ? (
                  <Check className="h-3 w-3 text-emerald-600" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedKey === 'amt' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="border-t border-[#e8ecf2] pt-2.5">
              <p className="text-[11px] font-semibold text-[#64748b]">
                TekPay ME Network address (me1…)
              </p>
              <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-[#e2e8f0] bg-white px-3 py-2">
                <span className="font-mono text-xs text-[#0f172a] break-all">
                  {order.treasuryMeAddress}
                </span>
                <button
                  type="button"
                  onClick={() => void copyVal('addr', order.treasuryMeAddress)}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#0d1117] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1f2937] cursor-pointer"
                >
                  {copiedKey === 'addr' ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedKey === 'addr' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div className="border-t border-[#e8ecf2] pt-2.5">
              <p className="text-[11px] font-semibold text-[#991b1b]">
                Required Memo (paste this so we match your payout)
              </p>
              <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-[#fde68a] bg-[#fffbeb] px-3 py-2">
                <span className="font-mono text-sm font-bold text-[#0f172a]">{order.memo}</span>
                <button
                  type="button"
                  onClick={() => void copyVal('memo', order.memo)}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0f172a] hover:bg-[#f3f5f8] cursor-pointer"
                >
                  {copiedKey === 'memo' ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedKey === 'memo' ? 'Copied' : 'Copy memo'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
        ) : (
          <div className="rounded-2xl border border-[#e6eaf0] bg-[#f8f9fb] p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#64748b]">Recipient</span>
              <span className="font-semibold text-[#0f172a]">{order.accountName}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#64748b]">Bank</span>
              <span className="font-mono text-[#0f172a]">
                {order.bankName} · {order.accountNumber}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#64748b]">Amount</span>
              <span className="font-semibold text-[#0f172a] tabular-nums">
                {order.amountUsdt.toFixed(2)} USDT → ₦{order.estimatedNgn.toLocaleString('en-US')}
              </span>
            </div>
          </div>
        )}

        {order.error && (
          <div className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-xs text-[#991b1b]">
            {order.error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f3f5f8] px-4 py-3 text-xs text-[#334155]">
          <span className="inline-flex items-center gap-2 font-medium">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0f4c81] shrink-0" />
            <span>{statusLabel}</span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={polling || cancelling}
              onClick={() => void pollOrder(order.reference)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0d1117] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${polling ? 'animate-spin' : ''}`} />
              <span>
                {polling
                  ? 'Checking…'
                  : isAwaitingExternalDeposit
                    ? 'I have sent it'
                    : 'Check status'}
              </span>
            </button>
            {order.status === 'awaiting_me_deposit' && (
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleCancel()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#525d6d] hover:border-[#fecaca] hover:bg-[#fef2f2] hover:text-[#991b1b] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <X className="h-3 w-3" />
                <span>Cancel</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-5 sm:p-6 space-y-4">
      {managedMeAddress && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e6eaf0] bg-[#f8f9fb] px-3.5 py-2.5">
          <div className="inline-grid grid-cols-2 rounded-lg bg-[#e9edf3] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setSendMode('managed');
                setError(null);
              }}
              className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                sendMode === 'managed'
                  ? 'bg-white text-[#0f172a] shadow-xs'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              TekPay ME Wallet
            </button>
            <button
              type="button"
              onClick={() => {
                setSendMode('external');
                setError(null);
              }}
              className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                sendMode === 'external'
                  ? 'bg-white text-[#0f172a] shadow-xs'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              External ME Pass
            </button>
          </div>
          {sendMode === 'managed' && (
            <span className="text-xs font-semibold text-[#0f172a] tabular-nums">
              Available: {managedBalNum.toFixed(2)} USDT
            </span>
          )}
        </div>
      )}

      {treasuryInfo &&
        treasuryInfo.configured &&
        treasuryInfo.gasReady === false &&
        !(sendMode === 'managed' && managedMeAddress && userHasOwnGas) && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            {sendMode === 'managed' && managedMeAddress
              ? 'Hold at least 0.0002 MEC in your ME Wallet (or fund TekPay gas sponsor) to sign outbound bridge transactions.'
              : 'Server ME treasury needs at least 0.0003 MEC gas to sign outbound bridge transactions.'}
          </div>
        )}

      {/* Amount */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label htmlFor="me-withdraw-amount" className="text-xs font-semibold text-[#525d6d]">
            You send (ME Network USDT)
          </label>
          <span className="text-[11px] font-medium text-[#64748b]">Min 1.10 USDT</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-xl border border-[#dfe5ee] bg-white px-3.5 py-2.5 focus-within:border-[#0d1117]">
          <input
            id="me-withdraw-amount"
            type="number"
            inputMode="decimal"
            min={1.1}
            step="0.1"
            value={amountUsdt}
            onChange={(e) => {
              setAmountUsdt(e.target.value);
              setError(null);
            }}
            className="w-full min-w-0 bg-transparent text-[22px] font-bold text-[#0f172a] tabular-nums focus:outline-none"
          />
          <span className="shrink-0 rounded-md bg-[#f1f4f8] px-2 py-1 font-mono text-[11px] font-semibold text-[#475569]">
            USDT
          </span>
        </div>
        <p className="mt-1.5 text-xs text-[#525d6d] tabular-nums">
          {quoteBusy
            ? 'Fetching live bank payout rate…'
            : quoteNgn
              ? `You receive ≈ ₦${quoteNgn.toLocaleString('en-US')} NGN${quoteRate ? ` (₦${quoteRate.toLocaleString('en-US')}/USDT)` : ''}`
              : 'Enter at least 1.10 USDT to preview Naira payout.'}
        </p>
      </div>

      {/* Bank + 10-digit Account */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div ref={bankDropdownRef} className="relative">
          <label className="block text-xs font-semibold text-[#525d6d] mb-1.5">
            Nigerian bank
          </label>
          <button
            type="button"
            onClick={() => setBankOpen((v) => !v)}
            className="w-full h-[44px] flex items-center justify-between rounded-xl border border-[#dfe5ee] bg-white px-3 text-left text-sm font-medium text-[#0f172a] hover:border-[#c7d1df] cursor-pointer"
          >
            <span className="truncate">{selectedBank?.name || 'Select bank'}</span>
            <Search className="h-3.5 w-3.5 text-[#64748b] shrink-0" />
          </button>
          {bankOpen && (
            <div className="absolute left-0 right-0 z-50 mt-1.5 rounded-2xl border border-[#e2e8f0] bg-white shadow-xl overflow-hidden">
              <div className="border-b border-[#f1f3f6] px-3 py-2 flex items-center gap-2">
                <Search className="h-3.5 w-3.5 text-[#94a3b8]" />
                <input
                  autoFocus
                  type="text"
                  value={bankQuery}
                  onChange={(e) => setBankQuery(e.target.value)}
                  placeholder="Search bank (OPay, GTBank, Kuda…)"
                  className="w-full text-xs text-[#0f172a] focus:outline-none"
                />
              </div>
              <div className="max-h-52 overflow-y-auto p-1">
                {filteredBanks.map((b) => (
                  <button
                    key={`${b.code}-${b.name}`}
                    type="button"
                    onClick={() => {
                      setSelectedBank(b);
                      setBankOpen(false);
                      setBankQuery('');
                    }}
                    className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#0f172a] hover:bg-[#f8f9fb] cursor-pointer"
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div>
          <label htmlFor="me-withdraw-acct" className="block text-xs font-semibold text-[#525d6d] mb-1.5">
            Account number
          </label>
          <input
            id="me-withdraw-acct"
            type="text"
            inputMode="numeric"
            maxLength={10}
            value={accountNumber}
            onChange={(e) => {
              setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
              setError(null);
            }}
            placeholder="0123456789"
            className="w-full h-[44px] rounded-xl border border-[#dfe5ee] bg-white px-3.5 font-mono text-sm text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#0d1117] focus:outline-none"
          />
        </div>
      </div>

      {lookupBusy && (
        <p className="inline-flex items-center gap-1.5 text-xs text-[#525d6d]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Verifying bank account…</span>
        </p>
      )}
      {accountName && !lookupBusy && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-emerald-950 truncate">{accountName}</p>
            <p className="text-[11px] text-emerald-800 font-mono">
              {selectedBank?.name} · {accountNumber}
            </p>
          </div>
        </div>
      )}
      {lookupErr && !lookupBusy && (
        <p className="text-xs text-[#991b1b]">{lookupErr}</p>
      )}

      {error && (
        <div className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-xs text-[#991b1b]">
          {error}
        </div>
      )}

      <button
        type="button"
        disabled={busy || !accountName || (Number(amountUsdt) || 0) < 1.1}
        onClick={() => void handleStartWithdraw()}
        className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#0d1117] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
      >
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>
              {sendMode === 'managed' && managedMeAddress
                ? 'Sending payout to your bank…'
                : 'Creating bank payout…'}
            </span>
          </>
        ) : (
          <>
            <span>
              {sendMode === 'managed' && managedMeAddress
                ? `Withdraw ${Number(amountUsdt) > 0 ? `${Number(amountUsdt).toFixed(2)} USDT` : ''} to Bank`
                : 'Start ME Network withdrawal'}
            </span>
            <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>
    </div>
  );
}
