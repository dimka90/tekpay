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

export interface ReceiptCardProps {
  orderId: string;
  status: 'Locked' | 'Released' | 'Refunded';
  merchantName: string;
  merchantWallet: string;
  merchantMeId: string;
  merchantVerified: boolean;
  payerWallet: string;
  tokenSymbol: 'MEC' | 'tUSDT';
  grossAmount: string;
  discountApplied?: string;
  netAmount: string;
  fiatEquivalent?: string; // e.g. "₦38,500" or "5.00"
  txHash: string;
  explorerBaseUrl?: string; // defaults to "https://www.explorer-testnet.me/tx/"
  timestampIso: string;
  nubanBankSummary?: {
    bankName: string;
    accountName: string;
    maskedAccount: string;
  };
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
        bg: '#ecfdf5',
        border: '#a7f3d0',
        text: '#0c4b37',
        Icon: CheckCircle2,
      };
    case 'Refunded':
      return {
        label: 'Refunded',
        bg: '#f8fafc',
        border: '#e2e8f0',
        text: '#475569',
        Icon: RotateCcw,
      };
    case 'Locked':
    default:
      return {
        label: 'Escrow Locked',
        bg: '#fffbeb',
        border: '#fde68a',
        text: '#92400e',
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
  txHash,
  explorerBaseUrl = 'https://www.explorer-testnet.me/tx/',
  timestampIso,
  nubanBankSummary,
}: ReceiptCardProps) {
  const [copiedTx, setCopiedTx] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const statusMeta = getStatusMeta(status);
  const StatusIcon = statusMeta.Icon;

  const normalizedExplorerBase = explorerBaseUrl.endsWith('/')
    ? explorerBaseUrl
    : `${explorerBaseUrl}/`;
  const explorerUrl = `${normalizedExplorerBase}${txHash}`;

  const copyText = async (value: string, setFlag: (next: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(value);
      setFlag(true);
      window.setTimeout(() => setFlag(false), 1800);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setFlag(true);
        window.setTimeout(() => setFlag(false), 1800);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  const handleCopyTxHash = () => {
    void copyText(txHash, setCopiedTx);
  };

  const handleCopyReceiptLink = () => {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : '';
    const receiptUrl = origin
      ? `${origin}/pay/${encodeURIComponent(orderId)}`
      : `/pay/${encodeURIComponent(orderId)}`;
    void copyText(receiptUrl, setCopiedLink);
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  return (
    <>
      <style jsx global>{`
        @media print {
          body {
            background: #ffffff !important;
          }
          body * {
            visibility: hidden;
          }
          .tekpay-receipt-printable,
          .tekpay-receipt-printable * {
            visibility: visible;
          }
          .tekpay-receipt-printable {
            position: fixed !important;
            inset: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 24px !important;
            border: 1px solid #e5e7eb !important;
            border-radius: 12px !important;
            box-shadow: none !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .tekpay-receipt-no-print {
            display: none !important;
          }
        }
      `}</style>

      <article
        aria-label={`TekPay payment receipt for order ${orderId}`}
        className="tekpay-receipt-printable mx-auto w-full min-w-0 max-w-md overflow-hidden rounded-2xl border border-[#e5e7eb] bg-[#ffffff] text-[#0f172a] shadow-[0_8px_30px_rgba(15,23,42,0.06)]"
      >
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e5e7eb] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 shrink-0 rounded-full bg-[#0f172a]"
              />
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#64748b]">
                TekPay Receipt
              </span>
            </div>
            <h2 className="mt-1 truncate text-base font-semibold tracking-tight text-[#0f172a]">
              Order {orderId}
            </h2>
            <p className="mt-0.5 text-xs text-[#64748b]">
              {formatReceiptTimestamp(timestampIso)}
            </p>
          </div>

          <span
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
            style={{
              backgroundColor: statusMeta.bg,
              borderColor: statusMeta.border,
              color: statusMeta.text,
            }}
          >
            <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{statusMeta.label}</span>
          </span>
        </header>

        {/* Total Amount Block */}
        <section className="border-b border-[#e5e7eb] px-5 py-5 sm:px-6">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#64748b]">
            Net Settlement Amount
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="break-all font-mono text-2xl font-semibold tracking-tight text-[#0f172a] sm:text-3xl">
              {netAmount}
            </span>
            <span className="text-sm font-semibold text-[#64748b]">
              {tokenSymbol}
            </span>
          </div>
          {fiatEquivalent && (
            <p className="mt-1 text-xs font-medium text-[#64748b]">
              ≈ {fiatEquivalent} fiat equivalent
            </p>
          )}
        </section>

        {/* Body */}
        <div className="space-y-4 px-5 py-5 sm:px-6">
          {/* ME ID Verification Block */}
          <section
            className="rounded-xl border px-3.5 py-3"
            style={
              merchantVerified
                ? {
                    backgroundColor: '#ecfdf5',
                    borderColor: '#bbf7d0',
                    color: '#0c4b37',
                  }
                : {
                    backgroundColor: '#f8fafc',
                    borderColor: '#e5e7eb',
                    color: '#475569',
                  }
            }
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
                    {merchantVerified ? 'ME ID Verified Merchant' : 'Unverified Merchant'}
                  </p>
                  <span
                    className="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium"
                    style={
                      merchantVerified
                        ? { backgroundColor: '#d1fae5', color: '#0c4b37' }
                        : { backgroundColor: '#e2e8f0', color: '#475569' }
                    }
                  >
                    {truncateAddress(merchantWallet)}
                  </span>
                </div>
                <p className="mt-1 truncate text-sm font-semibold text-[#0f172a]">
                  {merchantName}
                </p>
                <p
                  className="mt-0.5 break-all font-mono text-[11px]"
                  style={{ color: merchantVerified ? '#0c4b37' : '#64748b' }}
                >
                  {merchantMeId}
                </p>
              </div>
            </div>
          </section>

          {/* Breakdown Details */}
          <dl className="divide-y divide-[#f1f5f9] rounded-xl border border-[#e5e7eb] px-3.5 text-xs">
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-[#64748b]">Gross Amount</dt>
              <dd className="text-right font-mono font-medium text-[#0f172a]">
                {grossAmount} {tokenSymbol}
              </dd>
            </div>
            {discountApplied && (
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-[#64748b]">ME ID Promo Discount</dt>
                <dd className="text-right font-mono font-medium text-[#0c4b37]">
                  −{discountApplied} {tokenSymbol}
                </dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-[#64748b]">Net Paid</dt>
              <dd className="text-right font-mono font-semibold text-[#0f172a]">
                {netAmount} {tokenSymbol}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-[#64748b]">Payer Wallet</dt>
              <dd
                className="truncate text-right font-mono text-[#0f172a]"
                title={payerWallet}
              >
                {truncateAddress(payerWallet)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="shrink-0 text-[#64748b]">Tx Hash</dt>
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
                  className="tekpay-receipt-no-print inline-flex shrink-0 items-center gap-1 rounded-md border border-[#e5e7eb] bg-[#ffffff] px-1.5 py-0.5 text-[11px] font-medium text-[#0f172a] transition-colors hover:bg-[#f8fafc] focus:outline-none focus:ring-2 focus:ring-[#0c4b37]/30"
                  aria-label="Copy transaction hash"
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
            <section className="rounded-xl border border-[#e5e7eb] bg-[#f8fafc] px-3.5 py-3">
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
        <footer className="tekpay-receipt-no-print flex flex-col gap-2 border-t border-[#e5e7eb] bg-[#f8fafc] px-5 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:px-6">
          <a
            href={explorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0f172a] px-3.5 py-2 text-xs font-semibold text-[#ffffff] transition-colors hover:bg-[#1e293b] focus:outline-none focus:ring-2 focus:ring-[#0f172a]/30"
          >
            <span>View on ME Explorer</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyReceiptLink}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#e5e7eb] bg-[#ffffff] px-3 py-2 text-xs font-medium text-[#0f172a] transition-colors hover:bg-[#f1f5f9] focus:outline-none focus:ring-2 focus:ring-[#0c4b37]/30 sm:flex-none"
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
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#e5e7eb] bg-[#ffffff] px-3 py-2 text-xs font-medium text-[#0f172a] transition-colors hover:bg-[#f1f5f9] focus:outline-none focus:ring-2 focus:ring-[#0c4b37]/30 sm:flex-none"
            >
              <Printer className="h-3.5 w-3.5 text-[#64748b]" aria-hidden="true" />
              <span>Print / Save PDF</span>
            </button>
          </div>
        </footer>
      </article>
    </>
  );
}

export default ReceiptCard;
