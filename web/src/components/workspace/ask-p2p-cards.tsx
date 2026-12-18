'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Repeat,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import type { Address } from 'viem';
import { useTekPayWallet } from '@/components/wallet-provider';
import {
  formatReceiptDate,
  ReceiptModal,
  type ReceiptModalData,
} from '@/components/receipt-modal';
import { formatFiat } from '@/lib/fx';
import { explorerTxUrl } from '@/lib/me-network';
import { saveLocalContact } from '@/lib/local-contacts';
import { formatWalletError } from '@/lib/wallet-errors';
import {
  sendP2POnChain,
  type P2PExecutionMode,
} from '@/lib/onchain-p2p';
import {
  authorizeRecurringCapOnChain,
  executeRecurringCycleOnChain,
  FREQUENCY_LABELS,
  loadRecurringSchedules,
  revokeRecurringCapOnChain,
  saveRecurringSchedules,
  type RecurringFrequency,
  type RecurringSchedule,
} from '@/lib/onchain-recurring';

export interface InlineP2PReceipt {
  txHash: string;
  blockNumber: number | null;
  orderId?: string;
  mode: P2PExecutionMode;
  amount: number;
  token: 'tUSDT' | 'MEC';
  recipientName: string;
  recipientHandle?: string | null;
  recipientWallet: string;
  timestampIso: string;
}

export function InlineP2PSendCard({
  recipientName,
  recipientHandle,
  recipientWallet,
  recipientMeId,
  recipientMeAddress,
  recipientVerified,
  recipientVerifiedNetwork,
  amount,
  token,
  initialReceipt,
  onCompleted,
}: {
  recipientName: string;
  recipientHandle?: string | null;
  recipientWallet: string;
  recipientMeId: string | null;
  recipientMeAddress?: string | null;
  recipientVerified: boolean;
  recipientVerifiedNetwork?: 'mainnet' | 'testnet' | 'registry' | null;
  amount: number;
  token: 'tUSDT' | 'MEC';
  initialReceipt?: InlineP2PReceipt | null;
  onCompleted?: (receipt: InlineP2PReceipt) => void;
}) {
  const {
    address,
    authMode,
    currency,
    fx,
    meIdLabel,
    connectWithPrivy,
    ensureMeNetwork,
    getWalletClient,
    addActivity,
    refreshBalances,
  } = useTekPayWallet();

  const [mode, setMode] = useState<P2PExecutionMode>('direct');
  const [trustUnverified, setTrustUnverified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusStep, setStatusStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<InlineP2PReceipt | null>(
    initialReceipt || null
  );
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);

  // Save recipient as @handle after sending
  const [aliasInput, setAliasInput] = useState('');
  const [savingAlias, setSavingAlias] = useState(false);
  const [savedHandle, setSavedHandle] = useState<string | null>(
    recipientHandle || null
  );
  const [aliasError, setAliasError] = useState<string | null>(null);

  const hasValidWallet = /^0x[a-fA-F0-9]{40}$/.test(recipientWallet);
  const canSend =
    hasValidWallet &&
    (recipientVerified || trustUnverified) &&
    !busy;

  async function executeSend() {
    setError(null);
    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }
    if (!hasValidWallet) {
      setError('This recipient does not have a bound 0x EVM wallet address yet.');
      return;
    }
    if (!recipientVerified && !trustUnverified) {
      setError('Tick the Confirmation-of-Payee checkbox before sending to an unverified address.');
      return;
    }

    setBusy(true);
    setStatusStep('Switching to ME Network…');
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const res = await sendP2POnChain({
        walletClient: wc,
        account: address,
        recipient: recipientWallet as Address,
        token,
        amount,
        mode,
        payerMeId: meIdLabel,
        memo: `p2p:${savedHandle || recipientName}`,
        onStatus: (step) => setStatusStep(step),
      });

      const completed: InlineP2PReceipt = {
        txHash: res.txHash,
        blockNumber: res.blockNumber,
        orderId: res.orderId,
        mode: res.mode,
        amount,
        token,
        recipientName,
        recipientHandle: savedHandle,
        recipientWallet,
        timestampIso: new Date().toISOString(),
      };
      setReceipt(completed);
      onCompleted?.(completed);

      addActivity({
        title: savedHandle ? `Sent to @${savedHandle}` : `Sent to ${recipientName}`,
        subtitle:
          mode === 'escrow'
            ? 'TekPayEscrow P2P Hold · ME Network'
            : `Direct ${token} transfer · ME Network`,
        amountLabel: `-${amount.toFixed(token === 'MEC' ? 4 : 2)} ${token}`,
        direction: 'out',
        status: mode === 'escrow' ? 'Escrow Locked' : 'Settled',
        txHash: res.txHash,
      });
      setTimeout(() => void refreshBalances(), 2500);
    } catch (err) {
      setError(
        formatWalletError(err, 'Could not complete on-chain transfer.')
      );
    } finally {
      setBusy(false);
      setStatusStep(null);
    }
  }

  function saveAsHandle() {
    const clean = aliasInput.trim().replace(/^@+/, '').toLowerCase();
    if (!clean || !hasValidWallet) return;
    setAliasError(null);
    setSavingAlias(true);
    try {
      const saved = saveLocalContact(address, {
        alias: clean,
        displayName: recipientName.startsWith('External Wallet')
          ? `@${clean}`
          : recipientName,
        wallet: recipientWallet,
        meAddress: recipientMeAddress || null,
        meId: recipientMeId || null,
      });
      if (!saved.ok) {
        setAliasError(saved.error);
        return;
      }
      setSavedHandle(saved.contact.alias);
      setAliasInput('');
    } finally {
      setSavingAlias(false);
    }
  }

  const modalData: ReceiptModalData | null = receipt
    ? {
        kind: receipt.mode === 'escrow' ? 'escrow' : 'p2p',
        network: 'testnet',
        title:
          receipt.mode === 'escrow'
            ? 'Escrow P2P Transfer'
            : 'ME Network Transfer',
        statusLabel: receipt.mode === 'escrow' ? 'Escrow Locked' : 'Confirmed',
        tokenAmount: receipt.amount.toFixed(receipt.token === 'MEC' ? 4 : 2),
        token: receipt.token,
        reference: receipt.orderId
          ? `${receipt.orderId.slice(0, 14)}…`
          : `P2P-${receipt.txHash.slice(2, 10).toUpperCase()}`,
        timestampIso: receipt.timestampIso,
        counterparty: receipt.recipientHandle
          ? `@${receipt.recipientHandle} (${receipt.recipientName})`
          : receipt.recipientName,
        channel:
          receipt.mode === 'escrow'
            ? 'TekPayEscrow Smart Contract'
            : 'Direct ME Network Transfer',
        walletAddress: receipt.recipientWallet,
        txHash: receipt.txHash,
      }
    : null;

  if (receipt) {
    return (
      <>
        <div className="mt-3 rounded-2xl border border-[#e5e9f0] bg-white overflow-hidden">
          <div className="px-5 py-5 text-center space-y-2.5 border-b border-[#f1f3f6]">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 mx-auto">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <p className="text-sm font-semibold text-[#0f172a]">
              Transfer · {receipt.mode === 'escrow' ? 'Escrow Locked' : 'Confirmed'}
            </p>
            <p className="text-2xl font-bold font-mono tracking-tight text-[#0f172a] tabular-nums">
              {receipt.amount.toFixed(receipt.token === 'MEC' ? 4 : 2)} {receipt.token}
            </p>
            <p className="text-xs text-[#64748b]">
              To {savedHandle ? `@${savedHandle}` : receipt.recipientName} ·{' '}
              {formatReceiptDate(receipt.timestampIso)}
            </p>
          </div>

          <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2.5 bg-[#fafbfc]">
            <button
              type="button"
              onClick={() => setReceiptModalOpen(true)}
              className="rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
            >
              View receipt
            </button>
            <a
              href={explorerTxUrl(receipt.txHash)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0f4c81] hover:underline"
            >
              <span>Confirm on ME Explorer</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          {/* Save as @tag so user never has to paste this address again */}
          {!savedHandle ? (
            <div className="border-t border-[#f1f3f6] px-5 py-3.5 bg-white space-y-2">
              <label
                htmlFor={`save-alias-${receipt.txHash.slice(0, 8)}`}
                className="block text-xs font-medium text-[#525d6d]"
              >
                Save this recipient as a <span className="font-semibold text-[#0f172a]">@tag</span> so next time you can send by name:
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <AtSign className="h-3.5 w-3.5 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id={`save-alias-${receipt.txHash.slice(0, 8)}`}
                    type="text"
                    value={aliasInput}
                    onChange={(e) => setAliasInput(e.target.value)}
                    placeholder="shaaibu"
                    aria-describedby={
                      aliasError ? `alias-err-${receipt.txHash.slice(0, 8)}` : undefined
                    }
                    className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] pl-8 pr-3 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingAlias || !aliasInput.trim()}
                  aria-busy={savingAlias}
                  onClick={() => saveAsHandle()}
                  className="shrink-0 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {savingAlias ? 'Saving…' : 'Save @tag'}
                </button>
              </div>
              {aliasError && (
                <p
                  id={`alias-err-${receipt.txHash.slice(0, 8)}`}
                  role="alert"
                  className="text-[11.5px] text-[#991b1b]"
                >
                  {aliasError}
                </p>
              )}
            </div>
          ) : (
            <div className="border-t border-[#f1f3f6] px-5 py-2.5 bg-white text-[11.5px] text-[#525d6d] flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>
                Saved as <strong className="text-[#0f172a]">@{savedHandle}</strong> — next time just type &ldquo;Send 5 {receipt.token} to @{savedHandle}&rdquo;.
              </span>
            </div>
          )}
        </div>

        {receiptModalOpen && modalData && (
          <ReceiptModal
            receipt={modalData}
            onClose={() => setReceiptModalOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <div className="mt-3 rounded-2xl border border-[#e5e9f0] bg-white overflow-hidden">
      {/* Header summary */}
      <div className="px-5 py-4 border-b border-[#f1f3f6] flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#0f172a] truncate">
            {savedHandle ? `@${savedHandle} · ${recipientName}` : recipientName}
          </p>
          <p className="text-[11.5px] font-mono text-[#64748b] truncate mt-0.5">
            {hasValidWallet
              ? `${recipientWallet.slice(0, 10)}…${recipientWallet.slice(-6)}`
              : recipientMeAddress || 'No bound 0x EVM wallet'}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-base font-bold font-mono text-[#0f172a] tabular-nums">
            {amount.toFixed(token === 'MEC' ? 4 : 2)} {token}
          </p>
          <p className="text-[11px] text-[#64748b] tabular-nums">
            ≈ {formatFiat(token === 'MEC' ? amount * fx.mecUsdPrice : amount, currency, fx.rates)}
          </p>
        </div>
      </div>

      {/* Confirmation of Payee status */}
      <div
        role="status"
        aria-atomic="true"
        className={`px-5 py-3 text-xs border-b border-[#f1f3f6] ${
          recipientVerified
            ? 'bg-[#f8fafc] text-[#0f4c81]'
            : 'bg-amber-50/80 text-amber-900'
        }`}
      >
        {recipientVerified ? (
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#0f4c81]" />
            <span>
              <strong>Verified ME ID</strong>
              {recipientMeId ? ` (#${recipientMeId})` : ''}
              {recipientVerifiedNetwork === 'mainnet'
                ? ' · Live on ME Network Mainnet'
                : ' · Verified on ME Network'}
            </span>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
              <p className="leading-relaxed">
                <strong>Unverified wallet</strong> — no ME ID is linked to this address on ME Hub. AI auto-pay is disabled; double-check the address before sending manually.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-amber-950 cursor-pointer">
              <input
                type="checkbox"
                checked={trustUnverified}
                onChange={(e) => setTrustUnverified(e.target.checked)}
                className="h-4 w-4 accent-[#0d1117] cursor-pointer"
              />
              <span>I verified this address myself and want to send manually</span>
            </label>
          </div>
        )}
      </div>

      {/* Transfer mode selector */}
      <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Transfer settlement mode"
          className="inline-grid grid-cols-2 rounded-xl bg-[#f3f5f8] p-1 text-xs"
        >
          <button
            type="button"
            aria-pressed={mode === 'direct'}
            onClick={() => setMode('direct')}
            className={`rounded-lg px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
              mode === 'direct'
                ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                : 'text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            Instant send
          </button>
          <button
            type="button"
            aria-pressed={mode === 'escrow'}
            onClick={() => setMode('escrow')}
            className={`rounded-lg px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
              mode === 'escrow'
                ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                : 'text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            Escrow hold
          </button>
        </div>

        <button
          type="button"
          disabled={!canSend && Boolean(address && authMode !== 'guest')}
          aria-busy={busy}
          onClick={() => void executeSend()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : !address || authMode === 'guest' ? (
            <Wallet className="h-3.5 w-3.5" />
          ) : null}
          <span>
            {busy
              ? statusStep || 'Sending…'
              : !address || authMode === 'guest'
                ? 'Sign in to send'
                : mode === 'escrow'
                  ? `Lock ${amount} ${token} in Escrow`
                  : `Send ${amount} ${token}`}
          </span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="border-t border-[#fecaca] bg-[#fef2f2] px-5 py-3 text-xs text-[#991b1b]"
        >
          {error}
        </div>
      )}
    </div>
  );
}

export function InlineRecurringCard({
  recipientName,
  recipientHandle,
  recipientWallet,
  recipientVerified,
  amount,
  token,
  initialFrequency = 'monthly',
  initialCap,
}: {
  recipientName: string;
  recipientHandle?: string | null;
  recipientWallet: string;
  recipientVerified: boolean;
  amount: number;
  token: 'tUSDT' | 'MEC';
  initialFrequency?: RecurringFrequency;
  initialCap?: number;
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

  const [frequency, setFrequency] = useState<RecurringFrequency>(initialFrequency);
  const [capInput, setCapInput] = useState(
    String(initialCap ?? Number((amount * 1.25).toFixed(2)))
  );
  const [busy, setBusy] = useState(false);
  const [statusStep, setStatusStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<RecurringSchedule | null>(null);
  const [receiptData, setReceiptData] = useState<ReceiptModalData | null>(null);

  const parsedCap = Math.max(amount, Number(capInput) || amount);
  const hasValidWallet = /^0x[a-fA-F0-9]{40}$/.test(recipientWallet);

  async function authorizeSchedule() {
    setError(null);
    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }
    if (!hasValidWallet) {
      setError('Recipient must have a valid 0x wallet address.');
      return;
    }
    setBusy(true);
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const res = await authorizeRecurringCapOnChain({
        walletClient: wc,
        account: address,
        token,
        capPerCycle: parsedCap,
        requireVerifiedMeId: recipientVerified,
        onStatus: (s) => setStatusStep(s),
      });

      const created: RecurringSchedule = {
        id: `rec_${Date.now().toString(36)}`,
        recipientName,
        recipientHandle,
        recipientWallet: recipientWallet as Address,
        recipientVerified,
        planLabel: `${FREQUENCY_LABELS[frequency]} auto-pay`,
        amount,
        cap: parsedCap,
        token,
        frequency,
        active: true,
        onChainAuthorized: true,
        authorizedTxHash: res.txHash,
        nextChargeAt: new Date(Date.now() + 86_400_000).toISOString(),
        chargeCount: 0,
      };
      const existing = loadRecurringSchedules(address);
      saveRecurringSchedules(address, [created, ...existing]);
      setSchedule(created);

      addActivity({
        title: `Recurring cap · ${recipientHandle ? `@${recipientHandle}` : recipientName}`,
        subtitle: `${amount} ${token} ${FREQUENCY_LABELS[frequency].toLowerCase()} · Max cap ${parsedCap} ${token}`,
        amountLabel: `${parsedCap} ${token} cap`,
        direction: 'guard',
        status: 'Settled',
        txHash: res.txHash,
      });
    } catch (err) {
      setError(
        formatWalletError(err, 'Could not authorize recurring cap.')
      );
    } finally {
      setBusy(false);
      setStatusStep(null);
    }
  }

  async function runCycleNow() {
    if (!schedule || !address || authMode === 'guest') return;
    setError(null);
    setBusy(true);
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const res = await executeRecurringCycleOnChain({
        walletClient: wc,
        account: address,
        schedule,
        onStatus: (s) => setStatusStep(s),
      });

      const updated: RecurringSchedule = {
        ...schedule,
        chargeCount: schedule.chargeCount + 1,
        lastChargeTxHash: res.txHash,
        lastChargedAt: new Date().toISOString(),
      };
      setSchedule(updated);
      const list = loadRecurringSchedules(address).map((item) =>
        item.id === updated.id ? updated : item
      );
      saveRecurringSchedules(address, list);

      setReceiptData({
        kind: 'recurring',
        network: 'testnet',
        title: 'Recurring Payment Cycle',
        statusLabel: 'Settled',
        tokenAmount: schedule.amount.toFixed(schedule.token === 'MEC' ? 4 : 2),
        token: schedule.token,
        reference: `CYCLE-${updated.chargeCount}-${schedule.id.slice(-4).toUpperCase()}`,
        timestampIso: new Date().toISOString(),
        counterparty: schedule.recipientHandle
          ? `@${schedule.recipientHandle} (${schedule.recipientName})`
          : schedule.recipientName,
        channel: res.viaContract
          ? 'TekPayEscrow Capped Auto-Pay'
          : 'Direct ME Network Recurring',
        walletAddress: schedule.recipientWallet,
        txHash: res.txHash,
      });

      addActivity({
        title: `Recurring #${updated.chargeCount} · ${schedule.recipientHandle ? `@${schedule.recipientHandle}` : schedule.recipientName}`,
        subtitle: res.viaContract
          ? 'TekPayEscrow.agentPay() capped cycle'
          : 'Recurring schedule settlement',
        amountLabel: `-${schedule.amount} ${schedule.token}`,
        direction: 'out',
        status: 'Settled',
        txHash: res.txHash,
      });
      setTimeout(() => void refreshBalances(), 2500);
    } catch (err) {
      setError(formatWalletError(err, 'Recurring cycle could not be completed.'));
    } finally {
      setBusy(false);
      setStatusStep(null);
    }
  }

  async function revokeNow() {
    if (!schedule || !address || authMode === 'guest') return;
    setError(null);
    setBusy(true);
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const res = await revokeRecurringCapOnChain({
        walletClient: wc,
        account: address,
        token: schedule.token,
        onStatus: (s) => setStatusStep(s),
      });
      const updated = { ...schedule, active: false, onChainAuthorized: false };
      setSchedule(updated);
      const list = loadRecurringSchedules(address).map((item) =>
        item.token === schedule.token
          ? { ...item, active: false, onChainAuthorized: false }
          : item
      );
      saveRecurringSchedules(address, list);

      addActivity({
        title: `Revoked recurring cap · ${schedule.recipientHandle ? `@${schedule.recipientHandle}` : schedule.recipientName}`,
        subtitle: 'On-chain recurring allowance zeroed',
        amountLabel: 'Cap Revoked',
        direction: 'guard',
        status: 'Settled',
        txHash: res.txHash,
      });
    } catch (err) {
      setError(formatWalletError(err, 'Could not revoke recurring cap.'));
    } finally {
      setBusy(false);
      setStatusStep(null);
    }
  }

  return (
    <>
      <div className="mt-3 rounded-2xl border border-[#e5e9f0] bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-[#f1f3f6] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#f3f5f8] text-[#0f4c81]">
              <Repeat className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#0f172a] truncate">
                {recipientHandle ? `@${recipientHandle} · ${recipientName}` : recipientName}
              </p>
              <p className="text-xs text-[#64748b] tabular-nums">
                {amount} {token} · {FREQUENCY_LABELS[frequency]}
              </p>
            </div>
          </div>
          {schedule && (
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                schedule.active
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-[#f3f5f8] text-[#64748b]'
              }`}
            >
              {schedule.active ? 'Cap active on-chain' : 'Revoked'}
            </span>
          )}
        </div>

        {!schedule ? (
          <div className="px-5 py-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className="block text-xs font-semibold text-[#525d6d]">
                  Frequency
                </span>
                <div
                  role="group"
                  aria-label="Recurring frequency"
                  className="mt-1.5 grid grid-cols-3 rounded-xl bg-[#f3f5f8] p-1 text-xs"
                >
                  {(['daily', 'weekly', 'monthly'] as const).map((freq) => (
                    <button
                      key={freq}
                      type="button"
                      aria-pressed={frequency === freq}
                      onClick={() => setFrequency(freq)}
                      className={`rounded-lg py-1.5 font-semibold capitalize transition-colors cursor-pointer ${
                        frequency === freq
                          ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                          : 'text-[#525d6d] hover:text-[#0f172a]'
                      }`}
                    >
                      {freq}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="inline-recurring-cap"
                  className="block text-xs font-semibold text-[#525d6d]"
                >
                  Hard max cap ({token}/cycle)
                </label>
                <input
                  id="inline-recurring-cap"
                  type="number"
                  min={amount}
                  step="any"
                  value={capInput}
                  onChange={(e) => setCapInput(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs font-mono font-semibold text-[#0f172a] tabular-nums focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11.5px] text-[#64748b]">
                Shared {token} spend cap in <span className="font-mono text-[#0f172a]">TekPayEscrow</span>. Verified {token === 'tUSDT' ? 'tUSDT' : 'MEC'} payees settle through on-chain policy; revoking zeroes this token&apos;s cap.
              </p>
              <button
                type="button"
                disabled={busy}
                aria-busy={busy}
                onClick={() => void authorizeSchedule()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {busy
                    ? statusStep || 'Authorizing…'
                    : !address || authMode === 'guest'
                      ? 'Sign in to authorize'
                      : `Authorize ${parsedCap} ${token} cap`}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="px-5 py-4 space-y-3 bg-[#fafbfc]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525d6d]">
              <span>
                Hard cap: <strong className="font-mono text-[#0f172a]">{schedule.cap} {schedule.token}</strong> · Cycles paid: <strong className="font-mono text-[#0f172a]">{schedule.chargeCount}</strong>
              </span>
              {schedule.authorizedTxHash && (
                <a
                  href={explorerTxUrl(schedule.authorizedTxHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#0f4c81] hover:underline"
                >
                  <span>Policy tx</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {schedule.active && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    aria-busy={busy}
                    onClick={() => void runCycleNow()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{busy ? statusStep || 'Running…' : `Run cycle (${schedule.amount} ${schedule.token})`}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void revokeNow()}
                    className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2 text-xs font-semibold text-[#991b1b] hover:bg-red-100/70 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    Revoke cap on-chain
                  </button>
                </>
              )}
              {schedule.lastChargeTxHash && (
                <a
                  href={explorerTxUrl(schedule.lastChargeTxHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0f4c81] hover:underline ml-auto"
                >
                  <span>Last payment on Explorer</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="border-t border-[#fecaca] bg-[#fef2f2] px-5 py-3 text-xs text-[#991b1b]"
          >
            {error}
          </div>
        )}
      </div>

      {receiptData && (
        <ReceiptModal
          receipt={receiptData}
          onClose={() => setReceiptData(null)}
        />
      )}
    </>
  );
}

export function InlineHandleClaimCard({
  suggestedHandle,
}: {
  suggestedHandle?: string;
}) {
  const { address, email, authMode, connectWithPrivy } = useTekPayWallet();
  const [handle, setHandle] = useState(suggestedHandle || '');
  const [meInput, setMeInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimed, setClaimed] = useState<{
    handle: string;
    verified: boolean;
    verifiedNetwork: string | null;
    meId: string | null;
    note?: string | null;
  } | null>(null);

  async function submitClaim() {
    setError(null);
    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }
    const clean = handle.trim().replace(/^@+/, '').toLowerCase();
    if (!clean) {
      setError('Enter a handle like dimka or ada.');
      return;
    }
    setBusy(true);
    try {
      const meVal = meInput.trim();
      const res = await fetch('/api/handles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          handle: clean,
          displayName: email ? email.split('@')[0] : `@${clean}`,
          meAddress: meVal.startsWith('me1') ? meVal : undefined,
          meId: meVal && !meVal.startsWith('me1') ? meVal : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not claim handle.');
      }
      setClaimed({
        handle: data.record.handle,
        verified: Boolean(data.record.verified),
        verifiedNetwork: data.record.verifiedNetwork,
        meId: data.record.meIdMasked || null,
        note: data.verificationNote || null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register handle.');
    } finally {
      setBusy(false);
    }
  }

  if (claimed) {
    return (
      <div className="mt-3 rounded-2xl border border-[#e5e9f0] bg-white px-5 py-4 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#0f172a]">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>@{claimed.handle} is linked to your wallet</span>
        </div>
        <p className="text-xs text-[#525d6d]">
          {claimed.verified
            ? `Verified ME ID${claimed.meId ? ` (${claimed.meId})` : ''} confirmed live on ME Network ${claimed.verifiedNetwork === 'mainnet' ? 'Mainnet' : 'Testnet'}. Anyone can now pay @${claimed.handle} directly.`
            : claimed.note ||
              `Anyone on TekPay can now type "Send 5 tUSDT to @${claimed.handle}". Bind your 0x wallet as a ME Pass sub-account on ME Hub to earn the green verified badge.`}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-2xl border border-[#e5e9f0] bg-white p-5 space-y-3.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="inline-claim-handle"
            className="block text-xs font-semibold text-[#525d6d]"
          >
            Your TekPay @tag
          </label>
          <div className="relative mt-1.5">
            <AtSign className="h-3.5 w-3.5 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="inline-claim-handle"
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="yourname"
              className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] pl-8 pr-3 py-2 text-xs font-medium text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
            />
          </div>
        </div>
        <div>
          <label
            htmlFor="inline-claim-meid"
            className="block text-xs font-semibold text-[#525d6d]"
          >
            ME Pass address or ME ID (optional)
          </label>
          <input
            id="inline-claim-meid"
            type="text"
            value={meInput}
            onChange={(e) => setMeInput(e.target.value)}
            placeholder="me1… or 13-digit ME ID"
            className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-2 text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-[#991b1b]">
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] text-[#64748b]">
          Verified live against ME Network Mainnet &amp; Testnet Hub.
        </span>
        <button
          type="button"
          disabled={busy}
          aria-busy={busy}
          onClick={() => void submitClaim()}
          className="rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
        >
          {busy
            ? 'Verifying…'
            : !address || authMode === 'guest'
              ? 'Sign in to claim'
              : 'Claim @tag'}
        </button>
      </div>
    </div>
  );
}
