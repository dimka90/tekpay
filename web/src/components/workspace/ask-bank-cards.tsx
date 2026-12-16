'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Search,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import type { NigerianBank, NubanResolutionResult } from '@/lib/banks';
import { explorerTxUrl } from '@/lib/me-network';
import { lockBankCashoutEscrowOnChain } from '@/lib/onchain-escrow';

export interface InlinePaystackDepositSession {
  reference: string;
  authorizationUrl: string;
  accessCode: string;
  paystackMode: 'test' | 'live';
  relayerReady: boolean;
  amountNgn: number;
  token: 'tUSDT' | 'MEC';
  tokenAmount: string;
  ngnPerUsd: number;
  walletAddress: string;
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
  txHash?: string;
  releaseTxHash?: string;
  gasDripAmountMec?: string;
  paystackChannel?: string;
  paystackRecipientMode?: 'live-paystack' | 'paystack-test-fallback';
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
  amountNgn,
  ngnPerUsd,
  session: initialSession,
  receipt: initialReceipt,
  onSessionChange,
  onSettled,
}: {
  amountNgn: number;
  ngnPerUsd: number;
  session?: InlinePaystackDepositSession | null;
  receipt?: InlineBankReceipt | null;
  onSessionChange?: (session: InlinePaystackDepositSession) => void;
  onSettled?: (receipt: InlineBankReceipt) => void;
}) {
  const {
    address,
    email,
    authMode,
    connectWithPrivy,
    addActivity,
    refreshBalances,
  } = useTekPayWallet();

  const [session, setSession] = useState<InlinePaystackDepositSession | null>(
    initialSession ?? null
  );
  const [token, setToken] = useState<'tUSDT' | 'MEC'>(
    initialSession?.token ?? 'tUSDT'
  );
  const [receipt, setReceipt] = useState<InlineBankReceipt | null>(
    initialReceipt ?? null
  );
  const [initializing, setInitializing] = useState(false);
  const [openedCheckout, setOpenedCheckout] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasRealWallet = Boolean(address && authMode !== 'guest');

  async function initPaystackSession(nextToken: 'tUSDT' | 'MEC') {
    if (!hasRealWallet || !address) return null;
    setInitializing(true);
    setError(null);
    try {
      const res = await fetch('/api/paystack/deposit/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountNgn,
          token: nextToken,
          walletAddress: address,
          email: email || undefined,
          returnPath: '/app?tab=ai',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not start Paystack Checkout.');
      }
      const nextSession: InlinePaystackDepositSession = {
        reference: data.reference,
        authorizationUrl: data.authorizationUrl,
        accessCode: data.accessCode,
        paystackMode: data.paystackMode || 'test',
        relayerReady: Boolean(data.relayerReady),
        amountNgn: data.amountNgn,
        token: nextToken,
        tokenAmount: data.tokenAmount,
        ngnPerUsd: data.ngnPerUsd,
        walletAddress: data.walletAddress,
      };
      setSession(nextSession);
      setToken(nextToken);
      onSessionChange?.(nextSession);
      return nextSession;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to initialize Paystack.'
      );
      return null;
    } finally {
      setInitializing(false);
    }
  }

  // If user signs in after opening the deposit card, auto-initialize Paystack cleanly
  useEffect(() => {
    if (hasRealWallet && !session && !receipt && !initializing) {
      void initPaystackSession(token);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasRealWallet, address]);

  async function openPaystackCheckout() {
    let active = session;
    if (!active) {
      active = await initPaystackSession(token);
    }
    if (!active) return;
    setError(null);
    setOpenedCheckout(true);
    window.open(active.authorizationUrl, '_blank', 'noopener,noreferrer');
  }

  async function verifyAndMint() {
    if (!session || verifying || receipt) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await fetch('/api/paystack/deposit/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference: session.reference,
          walletAddress: address || session.walletAddress,
          token: session.token,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(
          data.error || 'Complete checkout on Paystack first, then tap verify.'
        );
      }
      if (data.warning) {
        setError(data.warning);
      }

      const nextReceipt: InlineBankReceipt = {
        reference: data.reference,
        bankReceiptId: `PAYSTACK-${data.paystackId || data.reference.slice(-6)}`,
        amountNgn: data.amountNgn,
        tokenAmount: data.tokenAmount,
        token: data.token,
        txHash: data.mintTxHash,
        gasDripAmountMec: data.gasDripAmountMec,
        paystackChannel: data.channel,
      };

      setReceipt(nextReceipt);
      onSettled?.(nextReceipt);
      addActivity({
        title: `Paystack Deposit (${data.reference})`,
        subtitle: `₦${Number(data.amountNgn).toLocaleString('en-US')} → ME Network Testnet`,
        amountLabel: `+${data.tokenAmount} ${data.token}`,
        direction: 'in',
        status: data.onChainMinted ? 'Settled' : 'Sandbox Settled',
        txHash: data.mintTxHash,
      });

      // Refresh live on-chain balance in sidebar & Overview immediately!
      await refreshBalances();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to verify Paystack deposit.'
      );
    } finally {
      setVerifying(false);
    }
  }

  if (receipt) {
    return (
      <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Minted on ME Network · +{receipt.tokenAmount} {receipt.token}
            </span>
          </span>
          <span className="text-[11.5px] font-mono text-[#64748b]">
            {receipt.reference}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
          <div>
            <p className="text-[#64748b]">Paid via Paystack</p>
            <p className="mt-0.5 font-semibold text-[#0f172a] tabular-nums">
              ₦{receipt.amountNgn.toLocaleString('en-US')}
              {receipt.paystackChannel ? ` (${receipt.paystackChannel})` : ''}
            </p>
          </div>
          <div>
            <p className="text-[#64748b]">Credited on-chain</p>
            <p className="mt-0.5 font-mono font-semibold text-[#0f172a] tabular-nums">
              +{receipt.tokenAmount} {receipt.token}
              {receipt.gasDripAmountMec
                ? ` (+${receipt.gasDripAmountMec} MEC gas)`
                : ''}
            </p>
          </div>
        </div>

        {receipt.txHash && (
          <div className="pt-2.5 border-t border-emerald-100 flex items-center justify-between gap-2 text-xs">
            <span className="font-mono text-[#64748b] truncate">
              Tx: {receipt.txHash.slice(0, 12)}…{receipt.txHash.slice(-8)}
            </span>
            <a
              href={explorerTxUrl(receipt.txHash)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline shrink-0"
            >
              <span>View on ME Explorer</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}
      </div>
    );
  }

  const estimatedDisplay =
    session?.tokenAmount ||
    (token === 'MEC'
      ? Math.min(0.1, amountNgn / ngnPerUsd).toFixed(4)
      : (amountNgn / ngnPerUsd).toFixed(2));

  if (!hasRealWallet) {
    return (
      <div className="rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3.5">
        <div className="flex items-baseline gap-6">
          <div>
            <p className="text-[11.5px] text-[#64748b]">Deposit via Paystack</p>
            <p className="mt-0.5 text-lg font-bold text-[#0f172a] tabular-nums">
              ₦{amountNgn.toLocaleString('en-US')}
            </p>
          </div>
          <div>
            <p className="text-[11.5px] text-[#64748b]">Minted to your wallet</p>
            <p className="mt-0.5 text-lg font-bold font-mono text-[#0f172a] tabular-nums">
              ~{estimatedDisplay} {token}
            </p>
          </div>
        </div>
        <div className="pt-3 border-t border-[#f1f3f6] flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[#64748b]">
            Connect a real wallet so TekPay can mint {token} on Chain 400.
          </span>
          <button
            type="button"
            onClick={connectWithPrivy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
          >
            <Wallet className="h-3.5 w-3.5" />
            <span>Sign in to deposit</span>
          </button>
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
            <p className="text-[11.5px] text-[#64748b]">Pay via Paystack</p>
            <p className="mt-0.5 text-lg font-bold text-[#0f172a] tabular-nums">
              ₦{amountNgn.toLocaleString('en-US')}
            </p>
          </div>
          <div>
            <p className="text-[11.5px] text-[#64748b]">Minted on Chain 400</p>
            <p className="mt-0.5 text-lg font-bold font-mono text-[#0f172a] tabular-nums">
              ~{estimatedDisplay} {token}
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
              disabled={initializing || verifying}
              onClick={() => void initPaystackSession(tk)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                token === tk
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#64748b] hover:text-[#0f172a]'
              }`}
            >
              {tk}
            </button>
          ))}
        </div>
      </div>

      {/* Live Paystack Session Summary */}
      <div className="rounded-xl border border-[#e8ecf2] bg-[#f8f9fb] p-3.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#eceef2]">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#dce4ef] bg-white px-2.5 py-0.5 text-[10.5px] font-semibold text-[#0f4c81]">
            <ShieldCheck className="h-3 w-3" />
            <span>
              Paystack Checkout ·{' '}
              {session?.paystackMode === 'live' ? 'Live' : 'Test Mode'}
            </span>
          </span>
          <span className="text-[11px] text-[#64748b] tabular-nums">
            Live rate: ₦{ngnPerUsd.toLocaleString('en-US')} / USD
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[#64748b]">Destination wallet</span>
          <span className="font-mono font-medium text-[#0f172a]">
            {address!.slice(0, 6)}…{address!.slice(-4)} (ME Network)
          </span>
        </div>

        {session && (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#64748b]">Paystack reference</span>
            <span className="font-mono text-[#0f172a]">{session.reference}</span>
          </div>
        )}

        <p className="pt-1 text-[11.5px] text-[#525d6d] leading-relaxed">
          Complete Paystack&apos;s hosted test card or bank step, then verify to
          mint real <span className="font-mono font-medium">{token}</span> to
          your wallet on Chain 400.
        </p>
      </div>

      {error && <p className="text-xs text-[#991b1b] font-medium">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
        <button
          type="button"
          disabled={initializing || verifying}
          onClick={() => void openPaystackCheckout()}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
            openedCheckout
              ? 'border border-[#e2e8f0] bg-white text-[#0f172a] hover:bg-[#f8f9fb]'
              : 'bg-[#0d1117] text-white hover:bg-[#1f2937]'
          }`}
        >
          {initializing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>
            {initializing
              ? 'Preparing Paystack…'
              : `Pay ₦${amountNgn.toLocaleString('en-US')} with Paystack`}
          </span>
          {!initializing && <ExternalLink className="h-3.5 w-3.5" />}
        </button>

        {session && (
          <button
            type="button"
            disabled={verifying || initializing}
            onClick={() => void verifyAndMint()}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
              openedCheckout
                ? 'bg-[#0d1117] text-white hover:bg-[#1f2937]'
                : 'border border-[#e2e8f0] bg-white text-[#0f172a] hover:bg-[#f8f9fb]'
            }`}
          >
            {verifying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {verifying
                ? 'Verifying & minting on Chain 400…'
                : `Verify Paystack & Mint ${token}`}
            </span>
          </button>
        )}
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
  const {
    address,
    authMode,
    connectWithPrivy,
    ensureMeNetwork,
    getWalletClient,
    addActivity,
    refreshBalances,
  } = useTekPayWallet();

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

  const hasRealWallet = Boolean(address && authMode !== 'guest');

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
    if (!hasRealWallet || !address) {
      connectWithPrivy();
      return;
    }

    setSending(true);
    setNubanError(null);
    setSendStep('Switching to ME Network…');
    try {
      await ensureMeNetwork();
      const walletClient = await getWalletClient();
      if (!walletClient) {
        throw new Error('Wallet client unavailable. Please reconnect and retry.');
      }

      // 1. Real on-chain ERC-20 approve + TekPayEscrow.lockEscrow() on Chain 400
      const { orderId, lockTxHash } = await lockBankCashoutEscrowOnChain({
        walletClient,
        account: address,
        token,
        tokenAmount: Number(tokenAmount),
        bankCode: selectedBank.code,
        accountNumber: nubanResult.accountNumber,
        onStatus: setSendStep,
      });

      // 2. Verify on-chain lock, register Paystack Transfer Recipient, and release escrow
      setSendStep('Registering Paystack payout…');
      const res = await fetch('/api/paystack/cashout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          lockTxHash,
          amountNgn,
          token,
          tokenAmount,
          bankCode: selectedBank.code,
          bankName: selectedBank.name,
          accountNumber: nubanResult.accountNumber,
          accountName: nubanResult.accountName,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not settle Paystack cashout.');
      }

      const nextReceipt: InlineBankReceipt = {
        reference: data.reference,
        bankReceiptId: data.recipientCode || data.bankReceiptId,
        amountNgn,
        tokenAmount,
        token,
        bankName: selectedBank.name,
        accountName: nubanResult.accountName,
        accountNumber: nubanResult.accountNumber,
        txHash: data.lockTxHash,
        releaseTxHash: data.releaseTxHash,
        paystackRecipientMode: data.paystackRecipientMode,
      };
      setReceipt(nextReceipt);
      onSettled?.(nextReceipt);
      addActivity({
        title: `Bank Payout → ${nubanResult.accountName}`,
        subtitle: `${selectedBank.name} · ₦${amountNgn.toLocaleString('en-US')}`,
        amountLabel: `-${tokenAmount} ${token}`,
        direction: 'out',
        status: 'Settled',
        txHash: data.lockTxHash,
      });

      // Refresh live on-chain balance immediately!
      await refreshBalances();
    } catch (err) {
      setNubanError(
        err instanceof Error
          ? err.message
          : 'Transaction rejected or wallet needs test tUSDT / MEC gas.'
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
              ₦{receipt.amountNgn.toLocaleString('en-US')} settled to{' '}
              {receipt.accountName || 'Verified Account'}
            </span>
          </span>
          <span className="text-[11.5px] font-mono text-[#64748b]">
            {receipt.bankReceiptId}
          </span>
        </div>

        <p className="text-xs text-[#525d6d]">
          {receipt.bankName} · {receipt.accountNumber} · Escrowed {receipt.tokenAmount}{' '}
          {receipt.token} on Chain 400
        </p>

        {(receipt.txHash || receipt.releaseTxHash) && (
          <div className="pt-2.5 border-t border-emerald-100 flex flex-wrap items-center gap-4 text-xs">
            {receipt.txHash && (
              <a
                href={explorerTxUrl(receipt.txHash)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
              >
                <span>Escrow lock tx</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {receipt.releaseTxHash && (
              <a
                href={explorerTxUrl(receipt.releaseTxHash)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
              >
                <span>Escrow release tx</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
      {/* Top Conversion Summary */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-6">
          <div>
            <p className="text-[11.5px] text-[#64748b]">Locked on Chain 400</p>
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
              {nubanResult.mode === 'live-paystack' ? 'Paystack Live' : 'Verified'}
            </span>
          </div>
        )}
      </div>

      {/* Confirm & Lock On-Chain Escrow Footer */}
      <div className="pt-3 border-t border-[#f1f3f6] flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-[#64748b]">
          Locks {token} on TekPayEscrow · Paystack NUBAN
        </span>
        {!hasRealWallet ? (
          <button
            type="button"
            onClick={connectWithPrivy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
          >
            <Wallet className="h-3.5 w-3.5" />
            <span>Sign in to send</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!nubanResult || sending}
            onClick={() => void executeCashout()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-40 transition-colors cursor-pointer"
          >
            {sending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {sending
                ? sendStep || 'Locking escrow…'
                : `Lock Escrow & Send ₦${amountNgn.toLocaleString('en-US')}`}
            </span>
            {!sending && <ArrowRight className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>
    </div>
  );
}
