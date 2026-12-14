'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  Repeat,
  Search,
  ShieldAlert,
  ShieldCheck,
  Split,
  Tag,
  Users,
} from 'lucide-react';
import { keccak256, stringToHex } from 'viem';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat } from '@/lib/fx';
import { KNOWN_SPOOFED_WALLET, VERIFIED_MERCHANTS } from '@/lib/me-network';

interface DidLookupResult {
  verified: boolean;
  source: string;
  profile: {
    displayName: string;
    wallet: string | null;
    meAddress: string | null;
    meId: string;
    kycLevel?: string;
    didStatus?: string;
    settledCount?: number;
  } | null;
}

export function PayTab() {
  const { currency, fx, addActivity } = useTekPayWallet();
  const [subTab, setSubTab] = useState<'escrow' | 'split' | 'subs'>('escrow');

  // Escrow Checkout state
  const [payeeQuery, setPayeeQuery] = useState<string>(VERIFIED_MERCHANTS[0].wallet);
  const [didResult, setDidResult] = useState<DidLookupResult | null>({
    verified: true,
    source: 'TekPayEscrow Verified ME ID Registry',
    profile: {
      displayName: VERIFIED_MERCHANTS[0].name,
      wallet: VERIFIED_MERCHANTS[0].wallet,
      meAddress: VERIFIED_MERCHANTS[0].meAddress,
      meId: VERIFIED_MERCHANTS[0].meId,
      settledCount: VERIFIED_MERCHANTS[0].settledCount,
    },
  });
  const [lookingUp, setLookingUp] = useState(false);
  const [amount, setAmount] = useState('25');
  const [token, setToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [usePromo, setUsePromo] = useState(true);
  const [promoClaimed, setPromoClaimed] = useState(false);
  const [escrowNotice, setEscrowNotice] = useState<string | null>(null);

  // Split-Bill state
  const [splitTotal, setSplitTotal] = useState('90');
  const [splitMembers, setSplitMembers] = useState([
    { name: 'You (Dimka)', share: 30, paid: true },
    { name: 'Shaaibu', share: 30, paid: false },
    { name: 'Amina', share: 30, paid: false },
  ]);

  // Subscriptions state
  const [subs, setSubs] = useState([
    {
      id: 'sub-cloud',
      merchant: 'Lagos Cloud & Dev Tools',
      plan: 'Pro RPC Node',
      amount: 15,
      cap: 20,
      token: 'tUSDT' as const,
      period: '30 days',
      active: true,
    },
    {
      id: 'sub-coffee',
      merchant: 'Kola Commerce Storefront',
      plan: 'Monthly Highland Beans',
      amount: 25,
      cap: 25,
      token: 'tUSDT' as const,
      period: '30 days',
      active: true,
    },
  ]);

  async function verifyPayee(overrideQuery?: string) {
    const q = (overrideQuery ?? payeeQuery).trim();
    if (!q) return;
    setLookingUp(true);
    try {
      const res = await fetch(`/api/me/did?query=${encodeURIComponent(q)}`);
      const data = (await res.json()) as DidLookupResult;
      setDidResult(data);
    } finally {
      setLookingUp(false);
    }
  }

  const numericAmt = Math.max(0, Number(amount) || 0);
  const discount = usePromo && !promoClaimed && didResult?.verified ? 0.15 : 0;
  const netAmt = Number((numericAmt * (1 - discount)).toFixed(2));

  function lockEscrowOrder() {
    if (!didResult?.verified) {
      setEscrowNotice(
        'Blocked: Payee has no verified ME ID binding. Confirm identity or switch to a verified merchant.'
      );
      return;
    }
    const txHash = keccak256(stringToHex(`PAY-${payeeQuery}-${netAmt}-${Date.now()}`));
    if (discount > 0) setPromoClaimed(true);
    setEscrowNotice(
      `Locked ${netAmt} ${token} in TekPayEscrow for ${didResult.profile?.displayName || 'Verified Merchant'} (Ref ${txHash.slice(0, 14)}…).`
    );
    addActivity({
      title: didResult.profile?.displayName || 'Verified Merchant',
      subtitle:
        discount > 0
          ? 'ME ID Escrow + HARBOR-WELCOME-15 (-15%)'
          : 'ME ID Verified Escrow Order',
      amountLabel: `-${netAmt} ${token}`,
      direction: 'out',
      status: 'Escrow Locked',
      txHash,
    });
  }

  const paidSum = splitMembers.filter((m) => m.paid).reduce((s, m) => s + m.share, 0);
  const totalSplitSum = splitMembers.reduce((s, m) => s + m.share, 0);
  const splitSettled = paidSum >= totalSplitSum && totalSplitSum > 0;

  function markMemberPaid(idx: number) {
    setSplitMembers((prev) => {
      const next = prev.map((m, i) => (i === idx ? { ...m, paid: true } : m));
      const nextPaid = next.filter((m) => m.paid).reduce((s, m) => s + m.share, 0);
      if (nextPaid >= totalSplitSum) {
        addActivity({
          title: 'Group Split Bill Settled',
          subtitle: `All ${next.length} shares funded · Atomic release to merchant`,
          amountLabel: `-${totalSplitSum} tUSDT`,
          direction: 'out',
          status: 'Settled',
        });
      }
      return next;
    });
  }

  function updateSplitTotal(val: string) {
    setSplitTotal(val);
    const n = Math.max(3, Number(val) || 90);
    const each = Number((n / splitMembers.length).toFixed(2));
    setSplitMembers((prev) => prev.map((m) => ({ ...m, share: each, paid: false })));
  }

  return (
    <div className="space-y-4">
      {/* Sub-mode switcher */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#e6e8ec] bg-white p-1">
        {[
          { id: 'escrow', label: 'ME ID Pay', icon: ShieldCheck },
          { id: 'split', label: 'Split Bill', icon: Split },
          { id: 'subs', label: 'Capped Subs', icon: Repeat },
        ].map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id as typeof subTab)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0c4b37] text-white'
                  : 'text-[#526071] hover:text-[#0f172a]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. ME ID ESCROW PAY */}
      {subTab === 'escrow' && (
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#0f172a]">
                ME ID Confirmation-of-Payee Checkout
              </h2>
              <p className="text-xs text-[#526071]">
                Verify recipient on ME Hub before locking funds in <code className="font-mono">TekPayEscrow</code>.
              </p>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPayeeQuery(VERIFIED_MERCHANTS[0].wallet);
                  void verifyPayee(VERIFIED_MERCHANTS[0].wallet);
                }}
                className="rounded-lg border border-[#c5e4d7] bg-[#edf7f3] px-2.5 py-1 text-[11px] font-semibold text-[#0c4b37] cursor-pointer"
              >
                Verified Merchant
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayeeQuery(KNOWN_SPOOFED_WALLET);
                  void verifyPayee(KNOWN_SPOOFED_WALLET);
                }}
                className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-2.5 py-1 text-[11px] font-semibold text-[#991b1b] cursor-pointer"
              >
                Test Spoofed Payee
              </button>
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={payeeQuery}
              onChange={(e) => setPayeeQuery(e.target.value)}
              placeholder="Enter 0x wallet, me1... address, ME ID, or merchant name"
              className="flex-1 min-w-0 rounded-xl border border-[#e6e8ec] bg-[#fafaf8] px-3.5 py-2.5 text-xs font-mono text-[#0f172a] focus:outline-none focus:border-[#0c4b37]"
            />
            <button
              type="button"
              onClick={() => void verifyPayee()}
              disabled={lookingUp}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#0f172a] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1e293b] cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              {lookingUp ? 'Checking…' : 'Verify'}
            </button>
          </div>

          {didResult && (
            <div
              className={`rounded-xl border p-3.5 text-xs ${
                didResult.verified
                  ? 'border-[#c5e4d7] bg-[#edf7f3]/70'
                  : 'border-[#fecaca] bg-[#fef2f2]'
              }`}
            >
              {didResult.verified ? (
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0c4b37] flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      {didResult.profile?.displayName}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[#334155] truncate">
                      ME ID #{didResult.profile?.meId}
                      {didResult.profile?.kycLevel
                        ? ` · ${didResult.profile.kycLevel}`
                        : ''}
                      {didResult.profile?.didStatus
                        ? ` · ${didResult.profile.didStatus}`
                        : ''}
                    </p>
                    <p className="text-[11px] text-[#526071] mt-0.5">{didResult.source}</p>
                  </div>
                  <span className="shrink-0 rounded-md bg-white border border-[#c5e4d7] px-2 py-0.5 text-[11px] font-semibold text-[#0c4b37]">
                    {didResult.profile?.settledCount || 0} settled
                  </span>
                </div>
              ) : (
                <div>
                  <p className="font-semibold text-[#991b1b] flex items-center gap-1.5">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    Unverified Payee — No ME ID Found
                  </p>
                  <p className="mt-1 text-[#7f1d1d]">
                    This address is not linked to a verified ME ID on ME Hub. TekPay blocks blind escrow payments to spoofed wallets.
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-[#526071]">Amount</label>
              <input
                type="number"
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#e6e8ec] bg-[#fafaf8] px-3.5 py-2.5 text-sm font-mono text-[#0f172a] focus:outline-none focus:border-[#0c4b37]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[#526071]">Asset</label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {(['tUSDT', 'MEC'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setToken(t)}
                    className={`rounded-xl border py-2.5 text-xs font-semibold cursor-pointer ${
                      token === t
                        ? 'border-[#0c4b37] bg-[#edf7f3] text-[#0c4b37]'
                        : 'border-[#e6e8ec] bg-white text-[#526071]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#e6e8ec] bg-[#fafaf8] px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Tag className="h-3.5 w-3.5 text-[#0c4b37] shrink-0" />
              <span className="truncate font-medium text-[#0f172a]">
                {promoClaimed
                  ? 'HARBOR-WELCOME-15 already claimed by your ME ID'
                  : 'Apply 1-per-ME-ID Promo: HARBOR-WELCOME-15 (-15%)'}
              </span>
            </div>
            <input
              type="checkbox"
              disabled={promoClaimed}
              checked={usePromo && !promoClaimed}
              onChange={(e) => setUsePromo(e.target.checked)}
              className="h-4 w-4 accent-[#0c4b37] cursor-pointer"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div>
              <p className="text-xs text-[#526071]">Escrow total</p>
              <p className="text-lg font-semibold text-[#0f172a] font-mono">
                {netAmt.toFixed(2)} {token}{' '}
                <span className="text-xs font-sans font-normal text-[#526071]">
                  (≈ {formatFiat(netAmt, currency, fx.rates)})
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={lockEscrowOrder}
              className="rounded-xl bg-[#0c4b37] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#083828] cursor-pointer"
            >
              Lock Escrow Order
            </button>
          </div>

          {escrowNotice && (
            <p className="rounded-xl border border-[#e6e8ec] bg-[#fafaf8] p-3 text-xs text-[#0f172a]">
              {escrowNotice}
            </p>
          )}
        </div>
      )}

      {/* 2. ALL-OR-NOTHING GROUP SPLIT BILL */}
      {subTab === 'split' && (
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#0f172a]">
                All-or-Nothing Group Split-Bill Escrow
              </h2>
              <p className="text-xs text-[#526071]">
                Settles atomically to the merchant at 100% funded — or refunds every participant automatically on timeout.
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                splitSettled
                  ? 'bg-[#edf7f3] text-[#0c4b37] border border-[#c5e4d7]'
                  : 'bg-[#f5f6f8] text-[#526071]'
              }`}
            >
              {splitSettled ? '100% Settled Atomically' : `${paidSum}/${totalSplitSum} tUSDT Funded`}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <label className="text-xs font-medium text-[#526071] shrink-0">
              Total Group Bill (tUSDT)
            </label>
            <input
              type="number"
              min="3"
              value={splitTotal}
              onChange={(e) => updateSplitTotal(e.target.value)}
              className="w-28 rounded-xl border border-[#e6e8ec] bg-[#fafaf8] px-3 py-2 text-sm font-mono text-[#0f172a]"
            />
            <span className="text-xs text-[#526071]">
              ≈ {formatFiat(totalSplitSum, currency, fx.rates)}
            </span>
          </div>

          {/* Progress Bar */}
          <div className="h-2 w-full rounded-full bg-[#eef0f3] overflow-hidden">
            <div
              className="h-full bg-[#0c4b37] transition-all"
              style={{
                width: `${Math.min(100, (paidSum / Math.max(1, totalSplitSum)) * 100)}%`,
              }}
            />
          </div>

          <div className="space-y-2">
            {splitMembers.map((m, idx) => (
              <div
                key={m.name}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#e6e8ec] bg-[#fafaf8] px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Users className="h-4 w-4 text-[#526071] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0f172a] truncate">{m.name}</p>
                    <p className="text-[11px] font-mono text-[#526071]">
                      Share: {m.share} tUSDT
                    </p>
                  </div>
                </div>
                {m.paid ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0c4b37]">
                    <CheckCircle2 className="h-4 w-4" />
                    Funded
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => markMemberPaid(idx)}
                    className="rounded-lg bg-[#0f172a] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1e293b] cursor-pointer"
                  >
                    Contribute {m.share} tUSDT
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. CAPPED RECURRING SUBSCRIPTIONS */}
      {subTab === 'subs' && (
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5 space-y-3">
          <div>
            <h2 className="text-base font-semibold text-[#0f172a]">
              On-Chain Capped Recurring Subscriptions
            </h2>
            <p className="text-xs text-[#526071]">
              Each merchant can pull at most once per billing cycle up to your hard <code className="font-mono">maxPerPeriod</code> cap. Revoke anytime in 1 tap.
            </p>
          </div>

          <div className="space-y-2.5">
            {subs.map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-[#e6e8ec] bg-[#fafaf8] p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-semibold text-[#0f172a]">
                    {s.merchant} · {s.plan}
                  </p>
                  <p className="text-xs text-[#526071] mt-0.5">
                    Charge: <strong className="font-mono text-[#0f172a]">{s.amount} {s.token}</strong> / {s.period} ·{' '}
                    Hard cap: <strong className="font-mono text-[#0c4b37]">{s.cap} {s.token}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSubs((prev) =>
                      prev.map((item) =>
                        item.id === s.id ? { ...item, active: !item.active } : item
                      )
                    );
                    addActivity({
                      title: `${s.active ? 'Cancelled' : 'Resumed'} ${s.plan}`,
                      subtitle: `TekPayEscrow.${s.active ? 'cancelSubscription' : 'subscribe'}()`,
                      amountLabel: s.active ? 'Cap Revoked' : `${s.cap} ${s.token} cap`,
                      direction: 'guard',
                      status: 'Settled',
                    });
                  }}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                    s.active
                      ? 'border border-[#fecaca] bg-[#fef2f2] text-[#991b1b] hover:bg-red-100'
                      : 'bg-[#0c4b37] text-white hover:bg-[#083828]'
                  }`}
                >
                  {s.active ? 'Cancel & Refund Prepaid' : 'Re-Authorize Cap'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
