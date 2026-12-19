'use client';

import { useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Printer,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';

import { explorerTxUrl } from '@/lib/me-network';

export interface ReceiptCardProps {
  orderId: string;
  status: 'Locked' | 'Released' | 'Refunded';
  merchantName: string;
  merchantWallet: string;
  merchantMeId: string;
  merchantVerified: boolean;
  payerWallet: string;
  tokenSymbol: 'MEC' | 'tUSDT' | 'USDT' | 'USDC';
  grossAmount: string;
  discountApplied?: string;
  netAmount: string;
  fiatEquivalent?: string; // e.g. "₦38,500" or "$25.00"
  channelLabel?: string; // e.g. "Nigeria Bank Transfer via Switch"
  txHash: string;
  explorerBaseUrl?: string; // optional override base URL; defaults to explorerTxUrl(txHash)
  explorerUrlOverride?: string | null;
  explorerLabel?: string;
  timestampIso: string;
  nubanBankSummary?: {
    bankName: string;
    accountName: string;
    maskedAccount: string;
  };
}

const SAFE_LOCAL_EXPLORER_RE =
  /^\/api\/me\/explorer\?tx=(?:0x)?[0-9a-fA-F]{64}&network=(?:testnet|mainnet)$/;

function isSafeHttpsUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  if (SAFE_LOCAL_EXPLORER_RE.test(raw.trim())) return true;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

function truncateAddress(value: string, head = 6, tail = 4): string {
  if (!value) return '—';
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

function formatReceiptTimestamp(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    });
  } catch {
    return iso;
  }
}

function getStatusMeta(status: ReceiptCardProps['status']) {
  switch (status) {
    case 'Released':
      return {
        label: 'Settled on ME Network',
        pillClass: 'border-[#a7f3d0] bg-[#ecfdf5] text-[#0c4b37]',
        Icon: CheckCircle2,
      };
    case 'Refunded':
      return {
        label: 'Refunded',
        pillClass: 'border-[#e2e8f0] bg-[#f8fafc] text-[#475569]',
        Icon: RotateCcw,
      };
    case 'Locked':
    default:
      return {
        label: 'Escrow Locked',
        pillClass: 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]',
        Icon: Clock,
      };
  }
}

export function ReceiptCard({
  orderId,
  status,
  merchantName,
  merchantWallet,
  merchantMeId,
  merchantVerified,
  payerWallet,
  tokenSymbol,
  grossAmount,
  discountApplied,
  netAmount,
  fiatEquivalent,
  channelLabel,
  txHash,
  explorerBaseUrl,
  explorerUrlOverride,
  explorerLabel = 'View on ME Explorer',
  timestampIso,
  nubanBankSummary,
}: ReceiptCardProps) {
  const [copiedTx, setCopiedTx] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const statusMeta = getStatusMeta(status);
  const StatusIcon = statusMeta.Icon;

  const normalizedExplorerBase = explorerBaseUrl
    ? explorerBaseUrl.endsWith('/')
      ? explorerBaseUrl
      : `${explorerBaseUrl}/`
    : null;
  const candidateExplorerUrl =
    explorerUrlOverride ||
    (normalizedExplorerBase
      ? `${normalizedExplorerBase}${encodeURIComponent(txHash)}`
      : explorerTxUrl(txHash));
  const safeExplorerUrl = isSafeHttpsUrl(candidateExplorerUrl)
    ? candidateExplorerUrl
    : null;

  const copyText = async (value: string, setFlag: (next: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(value);
      setFlag(true);
      window.setTimeout(() => setFlag(false), 1800);
    } catch {
      // Clipboard unavailable in restricted browser context
    }
  };

  const handleCopyTxHash = () => {
    void copyText(txHash, setCopiedTx);
  };

  const handleCopyReceiptLink = () => {
    const receiptUrl =
      typeof window !== 'undefined' && window.location?.href
        ? window.location.href
        : `/pay/${encodeURIComponent(orderId)}`;
    void copyText(receiptUrl, setCopiedLink);
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  return (
    <article
      aria-label={`TekPay payment receipt for order ${orderId}`}
      className="mx-auto w-full min-w-0 max-w-md overflow-hidden rounded-2xl border border-[#e8ecf2] bg-white text-[#0f172a] shadow-[0_8px_30px_rgba(15,23,42,0.06)] print:shadow-none print:border-[#e2e8f0]"
    >
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#eef1f5] px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 shrink-0 rounded-full bg-[#0d1117]"
            />
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#64748b]">
              TekPay Receipt
            </span>
          </div>
          <h2 className="mt-1 truncate text-base font-bold tracking-tight text-[#0f172a]">
            Order {orderId}
          </h2>
          <p className="mt-0.5 text-xs text-[#64748b]">
            {formatReceiptTimestamp(timestampIso)}
          </p>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${statusMeta.pillClass}`}
        >
          <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{statusMeta.label}</span>
        </span>
      </header>

      {/* Total Amount Block */}
      <section className="border-b border-[#eef1f5] px-5 py-5 sm:px-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#64748b]">
          Net Settlement Amount
        </p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="break-all font-sans text-2xl font-bold tracking-[-0.025em] text-[#0f172a] tabular-nums sm:text-3xl">
            {netAmount}
          </span>
          <span className="text-sm font-semibold text-[#64748b]">
            {tokenSymbol}
          </span>
        </div>
        {fiatEquivalent && (
          <p className="mt-1 text-xs font-medium text-[#64748b] tabular-nums">
            ≈ {fiatEquivalent}
            {channelLabel ? ` · ${channelLabel}` : ''}
          </p>
        )}
      </section>

      {/* Body */}
      <div className="space-y-4 px-5 py-5 sm:px-6">
        {/* ME ID Verification Block */}
        <section
          className={`rounded-xl px-3.5 py-3 ${
            merchantVerified
              ? 'bg-[#ecfdf5] text-[#0c4b37]'
              : 'bg-[#f8f9fb] text-[#475569]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {merchantVerified ? (
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-[#0c4b37]"
                aria-hidden="true"
              />
            ) : (
              <ShieldAlert
                className="mt-0.5 h-4 w-4 shrink-0 text-[#64748b]"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-xs font-semibold">
                  {merchantVerified ? 'ME ID Verified Merchant' : 'Merchant'}
                </p>
                <span
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-medium ${
                    merchantVerified
                      ? 'bg-[#d1fae5] text-[#0c4b37]'
                      : 'bg-[#e2e8f0] text-[#475569]'
                  }`}
                >
                  {truncateAddress(merchantWallet)}
                </span>
              </div>
              <p className="mt-1 truncate text-sm font-semibold text-[#0f172a]">
                {merchantName}
              </p>
              {merchantMeId && (
                <p
                  className={`mt-0.5 break-all font-mono text-[11px] ${
                    merchantVerified ? 'text-[#0c4b37]' : 'text-[#64748b]'
                  }`}
                >
                  ME ID #{merchantMeId}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Breakdown Details */}
        <dl className="divide-y divide-[#eef1f5] rounded-xl bg-[#f8f9fb] px-3.5 text-xs">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[#64748b]">Gross Amount</dt>
            <dd className="text-right font-sans font-semibold text-[#0f172a] tabular-nums">
              {grossAmount} {tokenSymbol}
            </dd>
          </div>
          {discountApplied && (
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-[#64748b]">ME ID Promo Discount</dt>
              <dd className="text-right font-sans font-semibold text-[#0c4b37] tabular-nums">
                −{discountApplied} {tokenSymbol}
              </dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[#64748b]">Net Paid</dt>
            <dd className="text-right font-sans font-bold text-[#0f172a] tabular-nums">
              {netAmount} {tokenSymbol}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[#64748b]">Payer</dt>
            <dd
              className="truncate text-right font-mono text-[#0f172a]"
              title={payerWallet}
            >
              {truncateAddress(payerWallet)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="shrink-0 text-[#64748b]">Tx Reference</dt>
            <dd className="flex min-w-0 items-center gap-1.5">
              <span
                className="truncate font-mono text-[#0f172a]"
                title={txHash}
              >
                {truncateAddress(txHash, 8, 6)}
              </span>
              <button
                type="button"
                onClick={handleCopyTxHash}
                className="no-print inline-flex shrink-0 items-center gap-1 rounded-md border border-[#e2e8f0] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0f172a] transition-colors hover:bg-[#f3f5f8] cursor-pointer"
                aria-label="Copy transaction reference"
              >
                {copiedTx ? (
                  <>
                    <Check className="h-3 w-3 text-[#0c4b37]" aria-hidden="true" />
                    <span className="text-[#0c4b37]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3 text-[#64748b]" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </dd>
          </div>
        </dl>

        {/* Optional Nigerian NUBAN Cashout Summary */}
        {nubanBankSummary && (
          <section className="rounded-xl bg-[#f8f9fb] px-3.5 py-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0f172a]">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-[#64748b]" aria-hidden="true" />
              <span>NUBAN Bank Cashout Summary</span>
            </div>
            <dl className="mt-2 space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748b]">Bank</dt>
                <dd className="truncate font-medium text-[#0f172a]">
                  {nubanBankSummary.bankName}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748b]">Account Name</dt>
                <dd className="truncate font-medium text-[#0f172a]">
                  {nubanBankSummary.accountName}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748b]">Account Number</dt>
                <dd className="font-mono font-medium text-[#0f172a]">
                  {nubanBankSummary.maskedAccount}
                </dd>
              </div>
            </dl>
          </section>
        )}
      </div>

      {/* Actions Footer */}
      <footer className="no-print flex flex-col gap-2 border-t border-[#eef1f5] bg-[#fafbfc] px-5 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:px-6">
        {safeExplorerUrl && (
          <a
            href={safeExplorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1f2937]"
          >
            <span>{explorerLabel}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyReceiptLink}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-2.5 text-xs font-semibold text-[#0f172a] transition-colors hover:bg-[#f3f5f8] cursor-pointer sm:flex-none"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#0c4b37]" aria-hidden="true" />
                <span className="text-[#0c4b37]">Copied</span>
              </>
            ) : (
              <>
                <Link2 className="h-3.5 w-3.5 text-[#64748b]" aria-hidden="true" />
                <span>Copy Link</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-2.5 text-xs font-semibold text-[#0f172a] transition-colors hover:bg-[#f3f5f8] cursor-pointer sm:flex-none"
          >
            <Printer className="h-3.5 w-3.5 text-[#64748b]" aria-hidden="true" />
            <span>Print / PDF</span>
          </button>
        </div>
      </footer>
    </article>
  );
}

export default ReceiptCard;
