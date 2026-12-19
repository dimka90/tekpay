'use client';

import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import { createPublicClient, http, type Hex } from 'viem';
import { TekPayLogo } from '@/components/tekpay-logo';
import {
  explorerTxUrl,
  getBrowserRpcUrl,
  meNetworkMainnet,
  meNetworkTestnet,
  type MeNetworkKind,
} from '@/lib/me-network';

export interface ReceiptModalData {
  kind:
    | 'deposit'
    | 'cashout'
    | 'crypto_deposit'
    | 'p2p'
    | 'escrow'
    | 'recurring'
    | 'claim';
  network?: MeNetworkKind;
  title: string;
  statusLabel: string;
  amountNgn?: number;
  tokenAmount: string;
  token: 'tUSDT' | 'MEC' | 'USDT' | 'USDC';
  reference: string;
  timestampIso: string;
  counterparty?: string;
  bankDetails?: string;
  channel?: string;
  walletAddress?: string;
  txHash?: string;
  releaseTxHash?: string;
  gasDripAmountMec?: string;
}

interface LiveChainReceipt {
  blockNumber: bigint;
  status: 'success' | 'reverted';
  gasUsed: bigint;
}

export function formatReceiptDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}

export function ReceiptModal({
  receipt,
  onClose,
}: {
  receipt: ReceiptModalData;
  onClose: () => void;
}) {
  const [copiedHash, setCopiedHash] = useState(false);
  const [checkingChain, setCheckingChain] = useState(false);
  const [chainProof, setChainProof] = useState<LiveChainReceipt | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Automatically verify live on-chain transaction receipt against ME Network (Mainnet or Testnet)
  useEffect(() => {
    if (!receipt.txHash || !/^0x[0-9a-fA-F]{64}$/.test(receipt.txHash)) return;
    let alive = true;
    setCheckingChain(true);
    const isMainnet = receipt.network === 'mainnet';
    const rpcUrl = isMainnet
      ? `${typeof window !== 'undefined' ? window.location.origin : ''}/api/me/rpc?network=mainnet`
      : getBrowserRpcUrl();
    const client = createPublicClient({
      chain: isMainnet ? meNetworkMainnet : meNetworkTestnet,
      transport: http(rpcUrl),
    });
    client
      .getTransactionReceipt({ hash: receipt.txHash as Hex })
      .then((res) => {
        if (!alive || !res) return;
        setChainProof({
          blockNumber: res.blockNumber,
          status: res.status,
          gasUsed: res.gasUsed,
        });
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setCheckingChain(false);
      });
    return () => {
      alive = false;
    };
  }, [receipt.txHash, receipt.network]);

  async function copyTxHash() {
    if (!receipt.txHash) return;
    try {
      await navigator.clipboard.writeText(receipt.txHash);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d1117]/45 backdrop-blur-[2px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
    >
      <div
        className="w-full max-w-[460px] max-h-[90vh] overflow-y-auto rounded-2xl border border-[#e5e9f0] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#f1f3f6] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <TekPayLogo size="sm" />
            <span className="text-xs font-medium text-[#64748b]">· Receipt</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="no-print inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f3f5f8] hover:text-[#0f172a] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Amount Hero */}
        <div className="px-6 pt-5 pb-4 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="receipt-modal-title"
              className="text-sm font-semibold text-[#0f172a]"
            >
              {receipt.title}
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              <span>{receipt.statusLabel}</span>
            </span>
          </div>

          <p className="text-[30px] font-bold tracking-[-0.03em] text-[#0f172a] tabular-nums leading-tight">
            {receipt.amountNgn
              ? `₦${receipt.amountNgn.toLocaleString('en-US')}`
              : `${receipt.tokenAmount} ${receipt.token}`}
          </p>
          <p className="text-xs font-mono text-[#525d6d] tabular-nums">
            {receipt.kind === 'cashout' ? '-' : '+'}
            {receipt.tokenAmount} {receipt.token}
            {receipt.gasDripAmountMec
              ? ` (+${receipt.gasDripAmountMec} MEC gas)`
              : ''}
          </p>
        </div>

        {/* Receipt Details */}
        <div className="border-t border-[#f1f3f6] px-6 py-4 space-y-2.5 text-xs">
          {receipt.counterparty && (
            <div className="flex items-start justify-between gap-3">
              <span className="text-[#64748b]">Recipient</span>
              <span className="font-semibold text-[#0f172a] text-right">
                {receipt.counterparty}
              </span>
            </div>
          )}

          {receipt.bankDetails && (
            <div className="flex items-start justify-between gap-3">
              <span className="text-[#64748b]">Bank details</span>
              <span className="text-[#0f172a] text-right">
                {receipt.bankDetails}
              </span>
            </div>
          )}

          {receipt.walletAddress && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[#64748b]">Wallet (ME Network)</span>
              <span className="font-mono text-[#0f172a]">
                {receipt.walletAddress.slice(0, 8)}…{receipt.walletAddress.slice(-6)}
              </span>
            </div>
          )}

          {receipt.channel && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[#64748b]">Payment method</span>
              <span className="text-[#0f172a] capitalize">{receipt.channel}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <span className="text-[#64748b]">Reference</span>
            <span className="font-mono text-[#0f172a]">{receipt.reference}</span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-[#64748b]">Date &amp; time</span>
            <span className="text-[#0f172a] tabular-nums">
              {formatReceiptDate(receipt.timestampIso)}
            </span>
          </div>
        </div>

        {/* Live On-Chain Confirmation Box */}
        <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-6 py-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f172a]">
              <ShieldCheck className="h-4 w-4 text-[#0f4c81]" />
              <span>On-chain confirmation</span>
            </span>
            {checkingChain ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#64748b]">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>Checking ME Network…</span>
              </span>
            ) : chainProof ? (
              <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                Confirmed · Block #{chainProof.blockNumber.toLocaleString('en-US')}
              </span>
            ) : receipt.txHash ? (
              <span className="text-[11px] text-[#525d6d]">
                ME Network Testnet
              </span>
            ) : (
              <span className="text-[11px] text-amber-700 font-medium">
                Pending server minter key
              </span>
            )}
          </div>

          {receipt.txHash ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#e5e9f0] bg-white px-3 py-2 text-[11.5px]">
                <span className="font-mono text-[#0f172a] truncate">
                  {receipt.txHash}
                </span>
                <button
                  type="button"
                  onClick={() => void copyTxHash()}
                  aria-label="Copy transaction hash"
                  className="shrink-0 text-[#64748b] hover:text-[#0f172a] cursor-pointer"
                >
                  {copiedHash ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              {receipt.releaseTxHash && (
                <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#525d6d]">
                  <span>Escrow release tx</span>
                  <a
                    href={explorerTxUrl(receipt.releaseTxHash, receipt.network || 'testnet')}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[#0f4c81] hover:underline"
                  >
                    <span>
                      {receipt.releaseTxHash.slice(0, 10)}…
                      {receipt.releaseTxHash.slice(-6)}
                    </span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11.5px] text-[#64748b] leading-relaxed">
              Paystack verified this payment. Add{' '}
              <code className="font-mono text-[#0f172a]">
                TESTNET_MINTER_PRIVATE_KEY
              </code>{' '}
              to Railway Variables so verified deposits automatically mint on
              ME Network Testnet and attach a live on-chain hash.
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="no-print border-t border-[#f1f3f6] px-6 py-4 flex flex-wrap items-center justify-between gap-2.5 bg-white rounded-b-2xl">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print receipt</span>
          </button>

          {receipt.txHash ? (
            <a
              href={explorerTxUrl(receipt.txHash, receipt.network || 'testnet')}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors"
            >
              <span>Confirm on ME Explorer</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
            >
              <span>Done</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
