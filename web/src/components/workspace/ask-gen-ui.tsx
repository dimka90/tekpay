'use client';

import { useId, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  Building2,
  PlusCircle,
  Send,
  ShieldCheck,
  Store,
  Wallet,
} from 'lucide-react';
import {
  InlineBankCashoutCard,
  InlineBankDepositCard,
  InlineCryptoDepositCard,
  type InlineBankReceipt,
  type InlinePaystackDepositSession,
} from '@/components/workspace/ask-bank-cards';
import {
  SwitchLiveOfframpCard,
  SwitchLiveOnrampCard,
} from '@/components/workspace/switch-rails';
import { formatNgnRate } from '@/lib/fx';
import type { SwitchCountryCode } from '@/lib/switch-countries';

// ---------------------------------------------------------------------------
// 1. Generative UI: Inline All-in-One Deposit Widget (Live 10 Countries | BNB/TRON | Testnet)
// ---------------------------------------------------------------------------

export function GenUiDepositWidget({
  initialTab = 'live',
  initialCountry = 'NG',
  initialAmount,
  switchConfigured,
  autoBridgeReady,
  ngnPerUsd,
  session,
  receipt,
  onSessionChange,
  onSettled,
}: {
  initialTab?: 'live' | 'crypto' | 'testnet';
  initialCountry?: SwitchCountryCode;
  initialAmount?: number | null;
  switchConfigured: boolean;
  autoBridgeReady: boolean;
  ngnPerUsd: number;
  session?: InlinePaystackDepositSession | null;
  receipt?: InlineBankReceipt | null;
  onSessionChange?: (sess: InlinePaystackDepositSession) => void;
  onSettled?: (rcpt: InlineBankReceipt) => void;
}) {
  const defaultTab =
    initialTab === 'live' && !switchConfigured ? 'testnet' : initialTab;
  const [activeTab, setActiveTab] = useState<'live' | 'crypto' | 'testnet'>(
    defaultTab
  );

  const tabs: Array<{ id: 'live' | 'crypto' | 'testnet'; label: string }> =
    switchConfigured
      ? [
          { id: 'live', label: 'Live (10 countries)' },
          { id: 'crypto', label: 'BNB / TRON' },
          { id: 'testnet', label: 'Testnet' },
        ]
      : [
          { id: 'testnet', label: 'Naira (Testnet)' },
          { id: 'crypto', label: 'BNB / TRON' },
        ];

  const headerSlot = (
    <div className="border-b border-[#f1f3f6] px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
      <span className="text-xs font-semibold text-[#0f172a]">
        {activeTab === 'live'
          ? 'Live · Switch (10 countries)'
          : activeTab === 'crypto'
            ? 'BNB Chain & TRON · ME Bridge'
            : 'Testnet · Paystack'}
      </span>
      <div
        role="group"
        aria-label="Deposit rail"
        className="inline-flex items-center rounded-lg bg-[#f1f4f8] p-0.5 text-[11px]"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={activeTab === t.id}
            onClick={() => setActiveTab(t.id)}
            className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === t.id
                ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                : 'text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );

  if (activeTab === 'live' && switchConfigured) {
    return (
      <div className="tekpay-gen-ui-enter">
        <SwitchLiveOnrampCard
          autoBridgeReady={autoBridgeReady}
          initialCountry={initialCountry}
          initialAmount={initialAmount}
          onOpenBscDeposit={() => setActiveTab('crypto')}
          headerSlot={headerSlot}
        />
      </div>
    );
  }

  if (activeTab === 'crypto') {
    return (
      <div className="tekpay-gen-ui-enter rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        {headerSlot}
        <InlineCryptoDepositCard initialAsset="BRIDGE" embedded />
      </div>
    );
  }

  return (
    <div className="tekpay-gen-ui-enter rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
      {headerSlot}
      <InlineBankDepositCard
        amountNgn={
          initialAmount && initialAmount >= 100
            ? Math.round(initialAmount)
            : 5000
        }
        ngnPerUsd={ngnPerUsd}
        session={session}
        receipt={receipt}
        onSessionChange={onSessionChange}
        onSettled={onSettled}
        embedded
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Generative UI: Inline All-in-One Bank Withdraw Widget (Live Switch | Testnet Escrow)
// ---------------------------------------------------------------------------

export function GenUiWithdrawWidget({
  switchConfigured,
  ngnPerUsd,
  initialAmountNgn,
  initialAmountUsdt,
  initialAccountNumber,
  initialBankHint,
  receipt,
  onSettled,
}: {
  switchConfigured: boolean;
  ngnPerUsd: number;
  initialAmountNgn?: number | null;
  initialAmountUsdt?: number | null;
  initialAccountNumber?: string;
  initialBankHint?: string;
  receipt?: InlineBankReceipt | null;
  onSettled?: (rcpt: InlineBankReceipt) => void;
}) {
  const [mode, setMode] = useState<'live' | 'testnet'>(
    switchConfigured ? 'live' : 'testnet'
  );

  const computedUsdt =
    initialAmountUsdt && initialAmountUsdt > 0
      ? initialAmountUsdt.toFixed(2)
      : initialAmountNgn && initialAmountNgn > 0
        ? (initialAmountNgn / ngnPerUsd).toFixed(2)
        : '10';
  const computedNgn =
    initialAmountNgn && initialAmountNgn > 0
      ? Math.round(initialAmountNgn)
      : Math.round(Number(computedUsdt) * ngnPerUsd);

  const headerSlot = switchConfigured ? (
    <div className="border-b border-[#f1f3f6] px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
      <span className="text-xs font-semibold text-[#0f172a]">
        {mode === 'live'
          ? 'Live Payout · Switch (300+ banks)'
          : 'Testnet Payout · ME Escrow'}
      </span>
      <div
        role="group"
        aria-label="Withdraw mode"
        className="inline-grid grid-cols-2 rounded-lg bg-[#f1f4f8] p-0.5 text-[11px]"
      >
        <button
          type="button"
          aria-pressed={mode === 'live'}
          onClick={() => setMode('live')}
          className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
            mode === 'live'
              ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
              : 'text-[#525d6d] hover:text-[#0f172a]'
          }`}
        >
          Live
        </button>
        <button
          type="button"
          aria-pressed={mode === 'testnet'}
          onClick={() => setMode('testnet')}
          className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
            mode === 'testnet'
              ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
              : 'text-[#525d6d] hover:text-[#0f172a]'
          }`}
        >
          Testnet
        </button>
      </div>
    </div>
  ) : null;

  if (mode === 'live' && switchConfigured) {
    return (
      <div className="tekpay-gen-ui-enter">
        <SwitchLiveOfframpCard
          headerSlot={headerSlot}
          initialAmountUsdt={computedUsdt}
          initialAccountNumber={initialAccountNumber}
        />
      </div>
    );
  }

  return (
    <div className="tekpay-gen-ui-enter rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
      {headerSlot}
      <InlineBankCashoutCard
        amountNgn={computedNgn}
        tokenAmount={computedUsdt}
        token="tUSDT"
        ngnPerUsd={ngnPerUsd}
        initialAccountNumber={initialAccountNumber}
        initialBankHint={initialBankHint}
        receipt={receipt}
        onSettled={onSettled}
        embedded
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Generative UI: Interactive Capabilities Launcher ("What can you do?")
// ---------------------------------------------------------------------------

export function GenUiCapabilitiesWidget({
  ngnPerUsd,
  onTriggerPrompt,
}: {
  ngnPerUsd: number;
  onTriggerPrompt: (prompt: string) => void;
}) {
  const actions = [
    {
      icon: PlusCircle,
      title: 'Deposit money',
      detail: '10 African markets (Bank & Mobile Money) + BNB / TRON',
      prompt: 'I want to deposit',
    },
    {
      icon: Send,
      title: 'Send to a @tag or wallet',
      detail: 'ME ID Confirmation-of-Payee protected transfers',
      prompt: 'I want to send money',
    },
    {
      icon: Building2,
      title: 'Withdraw to a Nigerian bank',
      detail: 'Live Switch payout to 300+ banks with name check',
      prompt: 'I want to withdraw to my bank',
    },
    {
      icon: ArrowRightLeft,
      title: 'Live Switch exchange rate',
      detail: `Currently ${formatNgnRate(ngnPerUsd)} / USDT · instant converter`,
      prompt: "What is today's live rate?",
    },
    {
      icon: Wallet,
      title: 'Balance & spend limits',
      detail: 'Check available funds or set on-chain caps',
      prompt: 'Check my balance',
    },
    {
      icon: Store,
      title: 'My Shop & QR Till',
      detail: 'Create a storefront and accept local currency or crypto',
      prompt: 'Open my shop',
    },
  ];

  return (
    <div className="tekpay-gen-ui-enter rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] divide-y divide-[#f1f3f6] overflow-hidden">
      {actions.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.title}
            type="button"
            onClick={() => onTriggerPrompt(item.prompt)}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#f8f9fb] transition-colors cursor-pointer group"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#f3f5f8] text-[#0f172a] group-hover:bg-[#0d1117] group-hover:text-white transition-colors">
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-[#0f172a] truncate">
                  {item.title}
                </p>
                <p className="mt-0.5 text-xs text-[#64748b] truncate">
                  {item.detail}
                </p>
              </div>
            </div>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#94a3b8] group-hover:text-[#0f172a] group-hover:translate-x-0.5 transition-all" />
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Generative UI: Interactive Live Switch FX Rate & Balanced Converter
// ---------------------------------------------------------------------------

export function GenUiLiveRateWidget({
  depositRate,
  withdrawRate,
  onTriggerPrompt,
}: {
  depositRate: number;
  withdrawRate: number | null;
  onTriggerPrompt: (prompt: string) => void;
}) {
  const uid = useId();
  const [usdtInput, setUsdtInput] = useState('10');
  const usdtNum = Math.max(0, Number(usdtInput) || 0);
  const depositNgn = Math.round(usdtNum * depositRate);
  const ngMinNgn = Math.ceil(depositRate);

  return (
    <div className="tekpay-gen-ui-enter rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
      {/* Live Buy / Sell Rate Strip */}
      <div className="grid grid-cols-2 divide-x divide-[#f1f3f6] border-b border-[#f1f3f6]">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-[#64748b]">Deposit rate</p>
          <p className="mt-1 text-[22px] font-bold tracking-[-0.025em] text-[#0f172a] tabular-nums leading-tight">
            {formatNgnRate(depositRate)}
          </p>
          <p className="mt-1 text-[11.5px] text-[#64748b] tabular-nums">
            per 1 USDT · Min $1 (₦{ngMinNgn.toLocaleString('en-US')})
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-[#64748b]">Withdraw rate</p>
          <p className="mt-1 text-[22px] font-bold tracking-[-0.025em] text-[#0f172a] tabular-nums leading-tight">
            {withdrawRate ? formatNgnRate(withdrawRate) : '—'}
          </p>
          <p className="mt-1 text-[11.5px] text-[#64748b]">
            per 1 USDT · 300+ NG banks
          </p>
        </div>
      </div>

      {/* Balanced 2-Column Converter */}
      <div className="p-5 space-y-4 bg-[#fafbfc]">
        <div className="flex items-center justify-between gap-3">
          <label
            htmlFor={`rate-calc-${uid}`}
            className="text-xs font-semibold text-[#525d6d]"
          >
            Quick converter
          </label>
          <div className="inline-flex items-center rounded-lg bg-[#eef1f5] p-0.5">
            {[1, 10, 50, 100].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setUsdtInput(String(v))}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold tabular-nums cursor-pointer transition-colors ${
                  usdtNum === v
                    ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                    : 'text-[#525d6d] hover:text-[#0f172a]'
                }`}
              >
                ${v}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-2.5">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#dfe5ee] bg-white px-3.5 py-2.5 hover:border-[#c7d1df] focus-within:border-[#0d1117] focus-within:ring-[3px] focus-within:ring-[#0d1117]/[0.06] transition-[border-color,box-shadow] duration-150">
            <input
              id={`rate-calc-${uid}`}
              type="number"
              inputMode="decimal"
              min="1"
              step="1"
              value={usdtInput}
              onChange={(e) => setUsdtInput(e.target.value)}
              className="w-full min-w-0 bg-transparent text-lg font-semibold tracking-[-0.015em] text-[#0f172a] tabular-nums focus:outline-none"
            />
            <span className="shrink-0 rounded-md bg-[#f1f4f8] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#475569]">
              USDT
            </span>
          </div>

          <span
            aria-hidden="true"
            className="hidden sm:inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#e8ecf2] bg-white text-[#94a3b8]"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </span>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#e8ecf2] bg-white/75 px-3.5 py-2.5">
            <span className="text-lg font-semibold tracking-[-0.015em] text-[#0f172a] tabular-nums truncate">
              ₦{depositNgn.toLocaleString('en-US')}
            </span>
            <span className="shrink-0 rounded-md bg-[#f1f4f8] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#475569]">
              NGN
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
          <button
            type="button"
            disabled={depositNgn < ngMinNgn}
            onClick={() => onTriggerPrompt(`Deposit ₦${depositNgn}`)}
            className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
          >
            <span>Deposit ₦{depositNgn.toLocaleString('en-US')}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={usdtNum < 1}
            onClick={() => onTriggerPrompt(`Withdraw ${usdtNum} USDT to bank`)}
            className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#dfe5ee] bg-white px-4 text-xs font-semibold text-[#0f172a] hover:border-[#c7d1df] hover:bg-[#f8f9fb] disabled:opacity-45 transition-colors cursor-pointer"
          >
            <span>Withdraw {usdtNum} USDT</span>
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Generative UI: Interactive Quick Send Form
// ---------------------------------------------------------------------------

export function GenUiQuickSendWidget({
  initialRecipient = '',
  initialAmount = '10',
  initialToken = 'tUSDT',
  suggestedHandles = [],
  onSubmitSend,
}: {
  initialRecipient?: string;
  initialAmount?: string;
  initialToken?: 'tUSDT' | 'MEC';
  suggestedHandles?: Array<{ handle: string; displayName: string }>;
  onSubmitSend: (prompt: string) => void;
}) {
  const uid = useId();
  const [recipient, setRecipient] = useState(initialRecipient);
  const [amount, setAmount] = useState(initialAmount);
  const [token, setToken] = useState<'tUSDT' | 'MEC'>(initialToken);

  const canSubmit = recipient.trim().length >= 2 && Number(amount) > 0;

  return (
    <div className="tekpay-gen-ui-enter rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
      <div className="p-5 space-y-4">
        <div>
          <label
            htmlFor={`quick-send-to-${uid}`}
            className="block text-xs font-semibold text-[#525d6d]"
          >
            Recipient
          </label>
          <input
            id={`quick-send-to-${uid}`}
            type="text"
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder="@tag, me1… address, or 0x… wallet"
            className="mt-1.5 h-11 w-full rounded-xl border border-[#dfe5ee] bg-white px-3.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#c7d1df] focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.06] focus:outline-none transition-[border-color,box-shadow] duration-150"
          />
          {suggestedHandles.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {suggestedHandles.slice(0, 5).map((h) => (
                <button
                  key={h.handle}
                  type="button"
                  onClick={() => setRecipient(`@${h.handle}`)}
                  className="rounded-lg border border-[#e8ecf2] bg-[#f8f9fb] px-2.5 py-1 text-[11.5px] font-medium text-[#334155] hover:border-[#c7d1df] hover:bg-white hover:text-[#0f172a] transition-colors cursor-pointer"
                >
                  @{h.handle}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor={`quick-send-amt-${uid}`}
              className="block text-xs font-semibold text-[#525d6d]"
            >
              Amount
            </label>
            <div className="mt-1.5 h-11 flex items-center gap-2 rounded-xl border border-[#dfe5ee] bg-white px-3.5 hover:border-[#c7d1df] focus-within:border-[#0d1117] focus-within:ring-[3px] focus-within:ring-[#0d1117]/[0.06] transition-[border-color,box-shadow] duration-150">
              <input
                id={`quick-send-amt-${uid}`}
                type="number"
                inputMode="decimal"
                min="0.01"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full min-w-0 bg-transparent text-base font-semibold tracking-[-0.015em] text-[#0f172a] tabular-nums focus:outline-none"
              />
              <span className="shrink-0 rounded-md bg-[#f1f4f8] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#475569]">
                {token}
              </span>
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-[#525d6d]">
              Token
            </span>
            <div
              role="group"
              aria-label="Send token"
              className="mt-1.5 h-11 grid grid-cols-2 items-center rounded-xl bg-[#f1f4f8] p-1"
            >
              {(['tUSDT', 'MEC'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={token === t}
                  onClick={() => setToken(t)}
                  className={`h-full rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    token === t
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

      <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#64748b]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#0f4c81]" />
          <span>Verified against ME ID before sending</span>
        </span>
        <button
          type="button"
          disabled={!canSubmit}
          onClick={() =>
            onSubmitSend(`Send ${amount} ${token} to ${recipient.trim()}`)
          }
          className="h-10 inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
        >
          <span>Review &amp; check ME ID</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
