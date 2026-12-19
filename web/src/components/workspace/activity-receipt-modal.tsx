'use client';

import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Printer,
  ShieldAlert,
  X,
} from 'lucide-react';
import { TekPayMark } from '@/components/tekpay-logo';
import type { ActivityEntry } from '@/components/wallet-provider';
import { formatFiat, type DisplayCurrency, type FxRatesSnapshot } from '@/lib/fx';
import { hexToMeBech32 } from '@/lib/me-bridge';
import { explorerTxUrl } from '@/lib/me-network';

interface ActivityReceiptModalProps {
  activity: ActivityEntry;
  walletAddress: string;
  currency: DisplayCurrency;
  fx: FxRatesSnapshot;
  onClose: () => void;
}

const SAFE_LOCAL_EXPLORER_RE =
  /^\/api\/me\/explorer\?tx=(?:0x)?[0-9a-fA-F]{64}&network=(?:testnet|mainnet)$/;

function isSafeHttpsUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  if (SAFE_LOCAL_EXPLORER_RE.test(raw.trim())) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function truncateMiddle(value: string, head = 8, tail = 6): string {
  if (!value) return '—';
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

function formatReceiptDate(iso: string): string {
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
    });
  } catch {
    return iso;
  }
}

function inferNetwork(activity: ActivityEntry): 'mainnet' | 'testnet' {
  if (activity.explorerUrl?.includes('explorer.mec.me')) return 'mainnet';
  if (/mainnet/i.test(activity.subtitle) || /mainnet/i.test(activity.title)) {
    return 'mainnet';
  }
  if (/\b(?:USDT|USDC)\b/.test(activity.amountLabel) && !/\btUSDT\b/i.test(activity.amountLabel)) {
    return 'mainnet';
  }
  return 'testnet';
}

function parseAmountToUsd(amountLabel: string, mecUsdPrice: number): number | null {
  const match = amountLabel.match(/([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)\s*(tUSDT|USDT|USDC|MEC)\b/i);
  if (!match) return null;
  const numeric = Number(match[1].replace(/,/g, ''));
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const token = match[2].toUpperCase();
  if (token === 'MEC') {
    return numeric * (Number.isFinite(mecUsdPrice) && mecUsdPrice > 0 ? mecUsdPrice : 1);
  }
  return numeric;
}

function getStatusBadge(status: ActivityEntry['status']) {
  switch (status) {
    case 'Settled':
    case 'Sandbox Settled':
      return {
        label: status,
        pillClass: 'bg-emerald-50 text-emerald-800',
        Icon: CheckCircle2,
      };
    case 'Blocked':
      return {
        label: status,
        pillClass: 'bg-rose-50 text-rose-800',
        Icon: ShieldAlert,
      };
    case 'Escrow Locked':
    case 'Deposit Submitted':
    default:
      return {
        label: status,
        pillClass: 'bg-amber-50 text-amber-800',
        Icon: Clock,
      };
  }
}

export function ActivityReceiptModal({
  activity,
  walletAddress,
  currency,
  fx,
  onClose,
}: ActivityReceiptModalProps) {
  const [copiedField, setCopiedField] = useState<'hash' | 'account' | null>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const network = inferNetwork(activity);
  const networkLabel =
    network === 'mainnet' ? 'ME Network Mainnet' : 'ME Network Testnet';
  const accountAddress =
    network === 'mainnet'
      ? hexToMeBech32(walletAddress) || walletAddress
      : walletAddress;

  const usdEstimate = parseAmountToUsd(activity.amountLabel, fx.mecUsdPrice);
  const fiatEstimate =
    usdEstimate !== null ? formatFiat(usdEstimate, currency, fx.rates) : null;

  const statusBadge = getStatusBadge(activity.status);
  const StatusIcon = statusBadge.Icon;

  const candidateExplorerUrl =
    activity.explorerUrl ||
    (activity.txHash ? explorerTxUrl(activity.txHash, network) : null);
  const safeExplorerUrl = isSafeHttpsUrl(candidateExplorerUrl)
    ? candidateExplorerUrl
    : null;

  const directionLabel =
    activity.direction === 'in'
      ? 'Incoming credit'
      : activity.direction === 'guard'
        ? 'Policy check'
        : 'Outgoing payment';

  const amountColorClass =
    activity.direction === 'in'
      ? 'text-emerald-700'
      : activity.direction === 'guard'
        ? 'text-rose-700'
        : 'text-[#0f172a]';

  async function handleCopy(value: string, field: 'hash' | 'account') {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((current) => (current === field ? null : current));
      }, 1800);
    } catch {
      // Clipboard unavailable in restricted browser context
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d1117]/45 backdrop-blur-[2px] p-4 print:static print:inset-auto print:block print:bg-white print:p-0 print:backdrop-blur-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tekpay-activity-receipt-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[460px] max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_20px_50px_rgba(13,17,23,0.18)] print:max-h-none print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
        {/* Receipt header */}
        <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-4 border-b border-[#f1f3f6]">
          <div className="flex items-center gap-2.5 min-w-0">
            <TekPayMark className="h-8 w-8 shrink-0 rounded-lg" />
            <div className="min-w-0">
              <h2
                id="tekpay-activity-receipt-title"
                className="text-[15px] font-semibold text-[#0f172a] leading-tight"
              >
                Transaction Receipt
              </h2>
              <p className="mt-0.5 text-[12px] text-[#64748b] truncate">
                TekPay · {networkLabel}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="no-print inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f3f5f8] hover:text-[#0f172a] transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Hero amount & status */}
        <div className="px-6 py-6 text-center border-b border-[#f1f3f6]">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold ${statusBadge.pillClass}`}
          >
            <StatusIcon className="h-3.5 w-3.5" />
            <span>{statusBadge.label}</span>
          </span>

          <p
            className={`mt-3.5 text-[30px] sm:text-[32px] font-bold tracking-[-0.035em] font-sans tabular-nums leading-none ${amountColorClass}`}
          >
            {activity.amountLabel}
          </p>

          {fiatEstimate && (
            <p className="mt-2 text-[13px] font-medium text-[#64748b] tabular-nums">
              ≈ {fiatEstimate}
            </p>
          )}
        </div>

        {/* Structured receipt breakdown */}
        <div className="px-6 py-5">
          <dl className="rounded-xl bg-[#f8f9fb] px-4 py-1 divide-y divide-[#eaedf2] text-[13px]">
            <div className="py-3 flex items-start justify-between gap-4">
              <dt className="text-[#64748b] shrink-0">Activity</dt>
              <dd className="font-medium text-[#0f172a] text-right">
                {activity.title}
              </dd>
            </div>

            {activity.subtitle && (
              <div className="py-3 flex items-start justify-between gap-4">
                <dt className="text-[#64748b] shrink-0">Details</dt>
                <dd className="text-[#334155] text-right">
                  {activity.subtitle}
                </dd>
              </div>
            )}

            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[#64748b] shrink-0">Type</dt>
              <dd className="font-medium text-[#0f172a] text-right">
                {directionLabel}
              </dd>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[#64748b] shrink-0">Network</dt>
              <dd className="font-medium text-[#0f172a] text-right">
                {networkLabel}
              </dd>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[#64748b] shrink-0">Date & time</dt>
              <dd className="font-medium text-[#0f172a] text-right tabular-nums">
                {formatReceiptDate(activity.timestampIso)}
              </dd>
            </div>

            {accountAddress && (
              <div className="py-3 flex items-center justify-between gap-4">
                <dt className="text-[#64748b] shrink-0">Account</dt>
                <dd className="flex items-center justify-end gap-1.5 min-w-0">
                  <span className="font-mono text-[12px] text-[#0f172a] print:hidden">
                    {truncateMiddle(accountAddress, 8, 6)}
                  </span>
                  <span className="hidden print:inline font-mono text-[10.5px] text-[#0f172a] break-all text-right">
                    {accountAddress}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(accountAddress, 'account')}
                    aria-label="Copy account address"
                    className="no-print inline-flex h-6 w-6 items-center justify-center rounded-md text-[#64748b] hover:bg-[#e8ecf2] hover:text-[#0f172a] transition-colors cursor-pointer shrink-0"
                  >
                    {copiedField === 'account' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </dd>
              </div>
            )}

            {activity.txHash && (
              <div className="py-3 flex items-center justify-between gap-4">
                <dt className="text-[#64748b] shrink-0">Transaction hash</dt>
                <dd className="flex items-center justify-end gap-1.5 min-w-0">
                  <span className="font-mono text-[12px] text-[#0f172a] print:hidden">
                    {truncateMiddle(activity.txHash, 8, 6)}
                  </span>
                  <span className="hidden print:inline font-mono text-[10.5px] text-[#0f172a] break-all text-right">
                    {activity.txHash}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(activity.txHash!, 'hash')}
                    aria-label="Copy transaction hash"
                    className="no-print inline-flex h-6 w-6 items-center justify-center rounded-md text-[#64748b] hover:bg-[#e8ecf2] hover:text-[#0f172a] transition-colors cursor-pointer shrink-0"
                  >
                    {copiedField === 'hash' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </dd>
              </div>
            )}
          </dl>

          <p className="mt-4 text-center text-[11.5px] text-[#64748b]">
            Verified on-chain record · TekPay on ME Network
          </p>
        </div>

        {/* Footer actions */}
        <div className="no-print px-6 pb-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          {safeExplorerUrl ? (
            <a
              href={safeExplorerUrl}
              target="_blank"
              rel="noreferrer"
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-[#1f2937] transition-colors"
            >
              <span>View on ME Explorer</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="flex-1 inline-flex items-center justify-center rounded-xl bg-[#0d1117] px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
            >
              Done
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#0f172a] hover:bg-[#f8fafc] transition-colors cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print / Save PDF</span>
          </button>
        </div>
      </div>
    </div>
  );
}
