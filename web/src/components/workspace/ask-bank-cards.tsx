'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  ArrowUp,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Landmark,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import {
  formatReceiptDate,
  ReceiptModal,
  type ReceiptModalData,
} from '@/components/receipt-modal';
import type { NigerianBank, NubanResolutionResult } from '@/lib/banks';
import { formatNgnRate } from '@/lib/fx';
import {
  TEKPAY_USD_ABI,
  TEKPAY_USD_ADDRESS,
} from '@/lib/me-network';
import { lockBankCashoutEscrowOnChain } from '@/lib/onchain-escrow';
import { formatWalletError } from '@/lib/wallet-errors';
import { openPaystackInApp } from '@/lib/paystack-inline';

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
  amountNgn?: number;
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
  onChainMinted?: boolean;
  settledAtIso?: string;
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

/**
 * Direct Crypto Deposit Card (MEC & tUSDT/USDC on ME Network Testnet · Chain 400).
 * Generates a real scannable QR code of the user's wallet, supports live balance polling,
 * and includes a 1-click on-chain TekPayUSD.faucet() mint with full receipt modal.
 */
export function InlineCryptoDepositCard({
  initialAsset = 'tUSDT',
}: {
  initialAsset?: 'tUSDT' | 'MEC';
}) {
  const {
    address,
    authMode,
    mecBalance,
    tUsdtBalance,
    connectWithPrivy,
    ensureMeNetwork,
    getWalletClient,
    addActivity,
    refreshBalances,
  } = useTekPayWallet();

  const [asset, setAsset] = useState<'tUSDT' | 'MEC' | 'BRIDGE'>(initialAsset);
  const [qrSvg, setQrSvg] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkNote, setCheckNote] = useState<string | null>(null);
  const [claimingFaucet, setClaimingFaucet] = useState(false);
  const [faucetError, setFaucetError] = useState<string | null>(null);
  const [receiptModal, setReceiptModal] = useState<ReceiptModalData | null>(null);

  const hasRealWallet = Boolean(address && authMode !== 'guest');

  useEffect(() => {
    if (!address) return;
    let alive = true;
    QRCode.toString(address, {
      type: 'svg',
      margin: 1,
      width: 148,
      color: { dark: '#0d1117', light: '#ffffff' },
    })
      .then((svg) => {
        if (alive) setQrSvg(svg);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [address]);

  async function copyAddress() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  async function checkIncomingDeposit() {
    setChecking(true);
    setCheckNote(null);
    const prevUsdt = Number(tUsdtBalance || 0);
    const prevMec = Number(mecBalance || 0);
    try {
      await refreshBalances();
      setCheckNote(
        `Synced on ME Network · ${tUsdtBalance} tUSDT · ${mecBalance} MEC${
          Number(tUsdtBalance || 0) > prevUsdt || Number(mecBalance || 0) > prevMec
            ? ' (new deposit detected!)'
            : ''
        }`
      );
    } finally {
      setChecking(false);
    }
  }

  async function claimTestFaucet() {
    if (!hasRealWallet || !address) {
      connectWithPrivy();
      return;
    }
    setClaimingFaucet(true);
    setFaucetError(null);
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');
      const hash = await wc.writeContract({
        address: TEKPAY_USD_ADDRESS,
        abi: TEKPAY_USD_ABI,
        functionName: 'faucet',
        args: [],
        account: address,
        chain: wc.chain,
      });
      addActivity({
        title: 'Claimed Testnet tUSDT Faucet',
        subtitle: 'TekPayUSD.faucet() on ME Network Testnet',
        amountLabel: '+1,000.00 tUSDT',
        direction: 'in',
        status: 'Settled',
        txHash: hash,
      });
      await refreshBalances();
      setReceiptModal({
        kind: 'crypto_deposit',
        title: 'tUSDT Faucet Deposit',
        statusLabel: 'Confirmed on-chain',
        tokenAmount: '1,000.00',
        token: 'tUSDT',
        reference: `FAUCET-${hash.slice(2, 10).toUpperCase()}`,
        timestampIso: new Date().toISOString(),
        channel: 'TekPayUSD Smart Contract',
        walletAddress: address,
        txHash: hash,
      });
    } catch (err) {
      setFaucetError(
        formatWalletError(
          err,
          'Faucet claim could not be completed. Try again in 1 hour.'
        )
      );
    } finally {
      setClaimingFaucet(false);
    }
  }

  if (!hasRealWallet) {
    return (
      <div className="rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3.5">
        <p className="text-sm font-semibold text-[#0f172a]">
          Deposit MEC or tUSDT (USDC)
        </p>
        <p className="text-xs text-[#525d6d] leading-relaxed">
          Sign in with Email, Google, or MetaMask to reveal your personal ME
          Network Testnet deposit address and scannable QR code.
        </p>
        <button
          type="button"
          onClick={connectWithPrivy}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
        >
          <Wallet className="h-3.5 w-3.5" />
          <span>Sign in to get deposit address</span>
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-[#0f172a]">
              {asset === 'BRIDGE'
                ? 'Fund from BSC or TRON via Meta Earth Bridge'
                : `Deposit ${asset === 'tUSDT' ? 'tUSDT (USDC)' : 'MEC'} directly`}
            </p>
            <p className="text-xs text-[#64748b] mt-0.5">
              {asset === 'BRIDGE'
                ? 'Official Meta Earth Bridge · BEP-20 & TRC-20 → ME Network'
                : 'ME Network'}
            </p>
          </div>
          <div
            className="inline-flex items-center rounded-lg bg-[#f3f5f8] p-0.5"
            role="group"
            aria-label="Crypto deposit rail"
          >
            {(
              [
                { id: 'tUSDT', label: 'tUSDT / USDC' },
                { id: 'MEC', label: 'MEC' },
                { id: 'BRIDGE', label: 'BSC / TRON' },
              ] as const
            ).map((tk) => (
              <button
                key={tk.id}
                type="button"
                onClick={() => setAsset(tk.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  asset === tk.id
                    ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                    : 'text-[#64748b] hover:text-[#0f172a]'
                }`}
              >
                {tk.label}
              </button>
            ))}
          </div>
        </div>

        {asset === 'BRIDGE' ? (
          <div className="rounded-xl border border-[#e8ecf2] bg-[#f8f9fb] p-4 space-y-3.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-md bg-white border border-[#e2e8f0] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0f172a]">
                BSC · BEP-20
              </span>
              <span className="rounded-md bg-white border border-[#e2e8f0] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0f172a]">
                TRON · TRC-20
              </span>
              <span className="text-[#64748b]">→</span>
              <span className="rounded-md bg-[#eff6ff] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0f4c81]">
                Meta Earth Network
              </span>
            </div>

            <ol className="space-y-1.5 text-[#334155] list-decimal list-inside leading-relaxed">
              <li>
                Open <strong className="font-semibold text-[#0f172a]">ME Pass</strong> →{' '}
                <strong className="font-semibold text-[#0f172a]">Explore</strong> →{' '}
                <strong className="font-semibold text-[#0f172a]">Meta Earth Bridge</strong>.
              </li>
              <li>
                Bridge <strong className="font-semibold text-[#0f172a]">USDT or USDC</strong> from{' '}
                <strong className="font-semibold text-[#0f172a]">BSC (BEP-20)</strong> or{' '}
                <strong className="font-semibold text-[#0f172a]">TRON (TRC-20)</strong> to Meta Earth Network.
              </li>
              <li>
                Send from ME Pass to your TekPay wallet address below:
              </li>
            </ol>

            <button
              type="button"
              onClick={() => void copyAddress()}
              className="w-full flex items-center justify-between gap-2 rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-left font-mono text-xs font-semibold text-[#0f172a] hover:border-[#cfd7e3] transition-colors cursor-pointer"
            >
              <span className="truncate">{address}</span>
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-[#64748b] shrink-0" />
              )}
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-[#e8ecf2] bg-[#f8f9fb] p-4 flex flex-col sm:flex-row items-center gap-4">
            <div className="shrink-0 rounded-xl border border-[#e5e9f0] bg-white p-2">
              {qrSvg ? (
                <div
                  className="h-[116px] w-[116px] [&>svg]:h-full [&>svg]:w-full"
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
              ) : (
                <div className="h-[116px] w-[116px] bg-[#f3f5f8] animate-pulse rounded-lg" />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-2.5 w-full">
              <div>
                <p className="text-[11px] font-medium text-[#64748b]">
                  Your ME Network deposit address
                </p>
                <button
                  type="button"
                  onClick={() => void copyAddress()}
                  className="mt-1 w-full flex items-center justify-between gap-2 rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-left font-mono text-xs font-semibold text-[#0f172a] hover:border-[#cfd7e3] transition-colors cursor-pointer"
                >
                  <span className="truncate">{address}</span>
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[#64748b] shrink-0" />
                  )}
                </button>
              </div>

              <p className="text-[11.5px] text-[#525d6d] leading-relaxed">
                Send <span className="font-mono font-medium">{asset}</span> from
                ME Pass, MetaMask, or any wallet on ME Network. Funds reflect
                automatically on-chain.
              </p>
            </div>
          </div>
        )}

        {checkNote && (
          <p className="text-xs font-medium text-[#0f4c81]">{checkNote}</p>
        )}
        {faucetError && (
          <p className="text-xs font-medium text-[#991b1b]">{faucetError}</p>
        )}

        <div className="pt-2 border-t border-[#f1f3f6] flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            disabled={checking}
            onClick={() => void checkIncomingDeposit()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`}
            />
            <span>{checking ? 'Checking ME Network…' : 'Check balance'}</span>
          </button>

          <button
            type="button"
            disabled={claimingFaucet}
            onClick={() => void claimTestFaucet()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {claimingFaucet ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-sky-300" />
            )}
            <span>
              {claimingFaucet ? 'Minting on ME Network…' : 'Claim 1,000 test tUSDT'}
            </span>
          </button>
        </div>
      </div>

      {receiptModal && (
        <ReceiptModal
          receipt={receiptModal}
          onClose={() => setReceiptModal(null)}
        />
      )}
    </>
  );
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

  const [depositMethod, setDepositMethod] = useState<'naira' | 'crypto'>('naira');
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
  const [progressStage, setProgressStage] = useState<
    'idle' | 'paying' | 'verifying' | 'minting'
  >('idle');
  const [error, setError] = useState<string | null>(null);
  const [receiptModal, setReceiptModal] = useState<ReceiptModalData | null>(null);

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

  useEffect(() => {
    if (
      depositMethod === 'naira' &&
      hasRealWallet &&
      !session &&
      !receipt &&
      !initializing
    ) {
      void initPaystackSession(token);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasRealWallet, address, depositMethod]);

  async function verifyAndMint(referenceToVerify: string, activeSession?: InlinePaystackDepositSession | null) {
    const sess = activeSession ?? session;
    setProgressStage('verifying');
    setError(null);
    try {
      const res = await fetch('/api/paystack/deposit/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference: referenceToVerify,
          walletAddress: address || sess?.walletAddress,
          token: sess?.token || token,
        }),
      });
      setProgressStage('minting');
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(
          data.error || 'Could not confirm payment with Paystack yet.'
        );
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
        onChainMinted: Boolean(data.onChainMinted),
        settledAtIso: data.settledAtIso || new Date().toISOString(),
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

      await refreshBalances();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to verify Paystack deposit.'
      );
    } finally {
      setProgressStage('idle');
    }
  }

  async function openInAppPaystack() {
    let active = session;
    if (!active) {
      active = await initPaystackSession(token);
    }
    if (!active) return;

    setError(null);
    setProgressStage('paying');
    try {
      const mode = await openPaystackInApp({
        accessCode: active.accessCode,
        fallbackUrl: active.authorizationUrl,
        onSuccess: (ref) => {
          void verifyAndMint(ref || active!.reference, active);
        },
        onCancel: () => {
          setProgressStage('idle');
        },
        onError: (msg) => {
          setError(msg);
          setProgressStage('idle');
        },
      });
      if (mode === 'fallback') {
        setProgressStage('idle');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open Paystack.');
      setProgressStage('idle');
    }
  }

  function openDepositReceiptModal(rcpt: InlineBankReceipt) {
    setReceiptModal({
      kind: 'deposit',
      title: `Deposit ₦${(rcpt.amountNgn || amountNgn).toLocaleString('en-US')}`,
      statusLabel: rcpt.txHash ? 'Confirmed on-chain' : 'Paystack verified',
      amountNgn: rcpt.amountNgn || amountNgn,
      tokenAmount: rcpt.tokenAmount,
      token: rcpt.token,
      reference: rcpt.reference,
      timestampIso: rcpt.settledAtIso || new Date().toISOString(),
      channel: rcpt.paystackChannel
        ? `Paystack (${rcpt.paystackChannel})`
        : 'Paystack Checkout',
      walletAddress: address || session?.walletAddress,
      txHash: rcpt.txHash,
      gasDripAmountMec: rcpt.gasDripAmountMec,
    });
  }

  // Settled 10kobo-style Progress & Receipt Card + Centered Status Pills
  if (receipt) {
    const isMinted = Boolean(receipt.txHash);
    const ngnTotal = receipt.amountNgn || amountNgn;
    return (
      <>
        <div className="space-y-3">
          <div className="rounded-2xl border border-[#e8ecf2] bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4 max-w-[430px]">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f3f5f8] text-[#0f172a]">
                <Landmark className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[14.5px] font-semibold text-[#0f172a]">
                  Deposit ₦{ngnTotal.toLocaleString('en-US')}
                </p>
                <p className="text-xs text-[#64748b] mt-0.5">
                  Naira via Paystack, into your wallet as {receipt.token}
                </p>
              </div>
            </div>

            <div className="border-t border-[#f1f3f6] pt-3.5 space-y-2 text-[13px] text-[#334155]">
              <div className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>Confirming your Paystack payment</span>
              </div>
              <div className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>
                  {isMinted
                    ? `Naira received, minting your ${receipt.token} on ME Network`
                    : 'Naira received and verified via Paystack'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {isMinted ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <span className="h-2 w-2 rounded-full bg-amber-500 ml-0.5 mr-1 shrink-0" />
                )}
                <span>
                  {isMinted
                    ? `${receipt.token} in your wallet${
                        receipt.gasDripAmountMec
                          ? ` (+${receipt.gasDripAmountMec} MEC gas)`
                          : ''
                      }`
                    : 'Awaiting server minter key on ME Network'}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <p className="text-[13.5px] font-semibold text-[#0f172a]">
                {isMinted
                  ? `${receipt.tokenAmount} ${receipt.token} added to your wallet.`
                  : `Paystack Ref ${receipt.reference} verified.`}
              </p>
              <button
                type="button"
                onClick={() => openDepositReceiptModal(receipt)}
                className="text-xs font-semibold text-[#0f172a] underline underline-offset-2 hover:text-[#0f4c81] cursor-pointer shrink-0"
              >
                Get receipt
              </button>
            </div>
          </div>

          {/* 10kobo-Style Centered Delivery Status Pills */}
          <div className="flex flex-col items-center gap-2 pt-1">
            <div className="rounded-full bg-[#eef1f5] px-4 py-1.5 text-[12px] text-[#525d6d]">
              We received your ₦{ngnTotal.toLocaleString('en-US')} via Paystack.
            </div>
            <div className="rounded-full bg-[#eef1f5] px-4 py-1.5 text-[12px] text-[#525d6d]">
              {isMinted
                ? `You received ${receipt.tokenAmount} ${receipt.token} in your wallet.`
                : `Paystack receipt ${receipt.reference} ready.`}{' '}
              <button
                type="button"
                onClick={() => openDepositReceiptModal(receipt)}
                className="font-semibold text-[#0f172a] hover:underline cursor-pointer ml-0.5"
              >
                View
              </button>
            </div>
          </div>
        </div>

        {receiptModal && (
          <ReceiptModal
            receipt={receiptModal}
            onClose={() => setReceiptModal(null)}
          />
        )}
      </>
    );
  }

  // Live 3-Step Verification/Minting Progress Card while Paystack finishes
  if (progressStage === 'verifying' || progressStage === 'minting') {
    return (
      <div className="rounded-2xl border border-[#e8ecf2] bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4 max-w-[430px]">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f3f5f8] text-[#0f172a]">
            <Landmark className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[14.5px] font-semibold text-[#0f172a]">
              Deposit ₦{amountNgn.toLocaleString('en-US')}
            </p>
            <p className="text-xs text-[#64748b] mt-0.5">
              Naira via Paystack, into your wallet as {token}
            </p>
          </div>
        </div>
        <div className="border-t border-[#f1f3f6] pt-3.5 space-y-2.5 text-[13px] text-[#334155]">
          <div className="flex items-center gap-2">
            {progressStage === 'verifying' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0f4c81] shrink-0" />
            ) : (
              <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            )}
            <span>Confirming your Paystack payment…</span>
          </div>
          <div className="flex items-center gap-2">
            {progressStage === 'minting' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0f4c81] shrink-0" />
            ) : (
              <span className="h-3.5 w-3.5 rounded-full border border-[#cbd5e1] shrink-0" />
            )}
            <span>Minting {token} to your wallet on ME Network…</span>
          </div>
        </div>
      </div>
    );
  }

  // Switch cleanly to Direct Crypto Deposit if user toggles to Crypto (MEC / tUSDT)
  if (depositMethod === 'crypto') {
    return (
      <div className="space-y-2.5">
        <div className="inline-flex items-center rounded-xl bg-[#eef1f5] p-0.5 text-[11.5px]">
          <button
            type="button"
            onClick={() => setDepositMethod('naira')}
            className="rounded-lg px-3 py-1 font-medium text-[#525d6d] hover:text-[#0f172a] cursor-pointer"
          >
            Naira (Paystack)
          </button>
          <button
            type="button"
            onClick={() => setDepositMethod('crypto')}
            className="rounded-lg bg-white px-3 py-1 font-semibold text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)] cursor-pointer"
          >
            Crypto (MEC / tUSDT)
          </button>
        </div>
        <InlineCryptoDepositCard initialAsset={token} />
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
            Sign in so TekPay can mint {token} straight to your ME Network wallet.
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
    <div className="space-y-2.5">
      {/* Method Toggle: Naira (Paystack) vs Crypto (MEC / tUSDT) */}
      <div className="inline-flex items-center rounded-xl bg-[#eef1f5] p-0.5 text-[11.5px]">
        <button
          type="button"
          onClick={() => setDepositMethod('naira')}
          className="rounded-lg bg-white px-3 py-1 font-semibold text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)] cursor-pointer"
        >
          Naira (Paystack)
        </button>
        <button
          type="button"
          onClick={() => setDepositMethod('crypto')}
          className="rounded-lg px-3 py-1 font-medium text-[#525d6d] hover:text-[#0f172a] cursor-pointer"
        >
          Crypto (MEC / tUSDT)
        </button>
      </div>

      <div className="rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
        {/* Top Amount + Receive Token Switcher */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-baseline gap-6">
            <div>
              <p className="text-[11.5px] text-[#64748b]">Pay in-app</p>
              <p className="mt-0.5 text-lg font-bold text-[#0f172a] tabular-nums">
                ₦{amountNgn.toLocaleString('en-US')}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[#64748b]">Minted on ME Network</p>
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
                disabled={initializing || progressStage !== 'idle'}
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

        {/* Clean Paystack In-App Checkout Summary */}
        <div className="rounded-xl border border-[#e8ecf2] bg-[#f8f9fb] p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#eceef2]">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#dce4ef] bg-white px-2.5 py-0.5 text-[10.5px] font-semibold text-[#0f4c81]">
              <ShieldCheck className="h-3 w-3" />
              <span>
                In-App Paystack ·{' '}
                {session?.paystackMode === 'live' ? 'Live' : 'Test Mode'}
              </span>
            </span>
            <span className="text-[11px] text-[#64748b] tabular-nums">
              Live rate: {formatNgnRate(ngnPerUsd)} / USD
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
        </div>

        {error && <p className="text-xs text-[#991b1b] font-medium">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
          <span className="text-xs text-[#64748b]">
            Opens right inside TekPay · auto-mints on completion
          </span>

          <button
            type="button"
            disabled={initializing || progressStage === 'paying'}
            onClick={() => void openInAppPaystack()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {(initializing || progressStage === 'paying') && (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            )}
            <span>
              {initializing
                ? 'Preparing Paystack…'
                : progressStage === 'paying'
                  ? 'Paystack checkout open…'
                  : `Pay ₦${amountNgn.toLocaleString('en-US')} now`}
            </span>
          </button>
        </div>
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
  const [receiptModal, setReceiptModal] = useState<ReceiptModalData | null>(null);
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

      const { orderId, lockTxHash } = await lockBankCashoutEscrowOnChain({
        walletClient,
        account: address,
        token,
        tokenAmount: Number(tokenAmount),
        bankCode: selectedBank.code,
        accountNumber: nubanResult.accountNumber,
        onStatus: setSendStep,
      });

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
        settledAtIso: data.settledAtIso || new Date().toISOString(),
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

      await refreshBalances();
    } catch (err) {
      setNubanError(
        formatWalletError(
          err,
          'Bank payout transaction could not be completed.'
        )
      );
    } finally {
      setSending(false);
      setSendStep('');
    }
  }

  function openCashoutReceiptModal(rcpt: InlineBankReceipt) {
    setReceiptModal({
      kind: 'cashout',
      title: 'Bank Transfer Payment',
      statusLabel: 'Confirmed on-chain',
      amountNgn: rcpt.amountNgn || amountNgn,
      tokenAmount: rcpt.tokenAmount,
      token: rcpt.token,
      reference: rcpt.bankReceiptId || rcpt.reference,
      timestampIso: rcpt.settledAtIso || new Date().toISOString(),
      counterparty: rcpt.accountName,
      bankDetails: `${rcpt.bankName || 'Nigerian Bank'} · ****${(
        rcpt.accountNumber || '0000'
      ).slice(-4)}`,
      channel: 'Bank transfer (TekPayEscrow + Paystack)',
      walletAddress: address || undefined,
      txHash: rcpt.txHash,
      releaseTxHash: rcpt.releaseTxHash,
    });
  }

  // Settled 10kobo-Style Payment Receipt Card (exact calm visual grammar!)
  if (receipt) {
    const ngnTotal = receipt.amountNgn || amountNgn;
    const maskedAcct = receipt.accountNumber
      ? `****${receipt.accountNumber.slice(-4)}`
      : '';
    return (
      <>
        <div className="space-y-3">
          <div className="rounded-2xl border border-[#e8ecf2] bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4 max-w-[430px]">
            {/* Top Status Row */}
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f3f5f8] text-[#0f172a]">
                <ArrowUp className="h-4 w-4" />
              </span>
              <div>
                <p className="text-[14.5px] font-semibold text-[#0f172a] leading-tight">
                  Payment
                </p>
                <p className="text-xs text-[#64748b] mt-0.5">Approved</p>
              </div>
            </div>

            {/* Recipient + Amount */}
            <div className="flex items-start justify-between gap-4 pt-1">
              <div className="min-w-0 space-y-1">
                <p className="text-[14px] font-semibold text-[#0f172a] truncate">
                  {receipt.accountName || 'Verified Account'}
                </p>
                <p className="text-xs text-[#64748b] truncate">
                  {receipt.accountName ? `${receipt.accountName}, ` : ''}
                  {receipt.bankName} {maskedAcct}
                </p>
                <p className="text-xs text-[#64748b] pt-0.5">Bank transfer</p>
                <p className="text-xs font-semibold text-[#0f172a]">Paid</p>
                <button
                  type="button"
                  onClick={() => openCashoutReceiptModal(receipt)}
                  className="pt-0.5 text-xs font-semibold text-[#0f172a] underline underline-offset-2 hover:text-[#0f4c81] cursor-pointer"
                >
                  Get receipt
                </button>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[14.5px] font-bold text-[#0f172a] tabular-nums">
                  ₦{ngnTotal.toLocaleString('en-US')}
                </p>
                <p className="text-xs font-mono text-[#64748b] tabular-nums mt-0.5">
                  {receipt.tokenAmount} {receipt.token}
                </p>
              </div>
            </div>

            {/* Total Divider */}
            <div className="border-t border-[#f1f3f6] pt-3 flex items-center justify-between gap-2 text-[13.5px]">
              <span className="font-semibold text-[#0f172a]">Total</span>
              <span className="font-bold text-[#0f172a] tabular-nums">
                ₦{ngnTotal.toLocaleString('en-US')} ({receipt.tokenAmount}{' '}
                {receipt.token})
              </span>
            </div>

            {/* Receipt & On-Chain Transaction Hash Footer */}
            <div className="border-t border-[#f1f3f6] pt-3 space-y-1 text-xs">
              <p className="font-semibold text-[#0f172a]">Receipt</p>
              <p className="text-[#64748b] tabular-nums">
                {formatReceiptDate(
                  receipt.settledAtIso || new Date().toISOString()
                )}
              </p>
              {receipt.txHash && (
                <p className="text-[#525d6d] font-mono text-[11.5px]">
                  Transaction {receipt.txHash.slice(0, 10)}…
                  {receipt.txHash.slice(-6)}{' '}
                  <button
                    type="button"
                    onClick={() => openCashoutReceiptModal(receipt)}
                    className="font-sans font-semibold text-[#0f172a] hover:underline cursor-pointer ml-1"
                  >
                    View
                  </button>
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-center pt-0.5">
            <div className="rounded-full bg-[#eef1f5] px-4 py-1.5 text-[12px] text-[#525d6d]">
              Your payment to {receipt.accountName || 'recipient'} has been
              delivered.
            </div>
          </div>
        </div>

        {receiptModal && (
          <ReceiptModal
            receipt={receiptModal}
            onClose={() => setReceiptModal(null)}
          />
        )}
      </>
    );
  }

  return (
    <div className="rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
      {/* Top Conversion Summary */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-6">
          <div>
            <p className="text-[11.5px] text-[#64748b]">Locked on ME Network</p>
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
          {formatNgnRate(ngnPerUsd)} / USD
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
