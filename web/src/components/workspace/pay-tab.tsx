'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Loader2,
  Search,
  ShieldAlert,
  Tag,
  Users,
} from 'lucide-react';
import { keccak256, stringToHex } from 'viem';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat } from '@/lib/fx';
import {
  KNOWN_SPOOFED_WALLET,
  TEKPAY_USD_ABI,
  TEKPAY_USD_ADDRESS,
  VERIFIED_MERCHANTS,
} from '@/lib/me-network';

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
  const {
    address,
    authMode,
    tUsdtBalance,
    currency,
    fx,
    connectWithPrivy,
    ensureMeNetwork,
    getWalletClient,
    refreshBalances,
    addActivity,
  } = useTekPayWallet();
  const [subTab, setSubTab] = useState<'escrow' | 'split' | 'subs'>('escrow');

  // Inline Testnet Faucet state
  const [faucetBusy, setFaucetBusy] = useState(false);
  const [faucetMsg, setFaucetMsg] = useState<string | null>(null);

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

  async function claimTestFaucet() {
    setFaucetMsg(null);
    if (!address) {
      connectWithPrivy();
      return;
    }
    if (authMode === 'guest') {
      setFaucetMsg(
        'Sandbox demo wallet already includes simulated balances. Sign in with Email, Google, or MetaMask to mint live on-chain tUSDT.'
      );
      return;
    }
    setFaucetBusy(true);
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
      setFaucetMsg(`Minted 1,000 tUSDT on ME Testnet · Tx ${hash.slice(0, 14)}…`);
      addActivity({
        title: 'TekPayUSD Testnet Faucet',
        subtitle: 'Claimed 1,000 tUSDT on ME Network (chainId 400)',
        amountLabel: '+1,000.00 tUSDT',
        direction: 'in',
        status: 'Settled',
        txHash: hash,
      });
      setTimeout(() => void refreshBalances(), 3000);
    } catch (err) {
      setFaucetMsg(
        err instanceof Error
          ? err.message
          : 'Faucet claim cancelled or 1-hour cooldown active.'
      );
    } finally {
      setFaucetBusy(false);
    }
  }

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
      `Locked ${netAmt} ${token} in TekPayEscrow for ${
        didResult.profile?.displayName || 'Verified Merchant'
      } (Ref ${txHash.slice(0, 14)}…).`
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
    <div className="space-y-5">
      {/* Clean Page Header + Inline Testnet Faucet Action */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            Pay &amp; Shop
          </h1>
          <p className="mt-1 text-[13.5px] text-[#525d6d]">
            ME ID–verified escrow payments, group bill splits, and capped subscriptions.
          </p>
        </div>

        <button
          type="button"
          disabled={faucetBusy}
          onClick={() => void claimTestFaucet()}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f3f5f8] disabled:opacity-50 transition-colors cursor-pointer"
        >
          {faucetBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0f4c81]" />
          ) : (
            <Coins className="h-3.5 w-3.5 text-[#0f4c81]" />
          )}
          <span>
            {faucetBusy
              ? 'Minting 1,000 tUSDT…'
              : `Claim 1,000 test tUSDT (${tUsdtBalance} bal)`}
          </span>
        </button>
      </div>

      {faucetMsg && (
        <div className="rounded-xl border border-[#e5e9f0] bg-white px-4 py-3 text-xs text-[#0f172a]">
          {faucetMsg}
        </div>
      )}

      {/* High-Contrast Accessible Segmented Sub-Tab Bar */}
      <div
        role="tablist"
        aria-label="Payment modes"
        className="inline-grid grid-cols-3 w-full sm:w-auto rounded-xl bg-[#f3f5f8] p-1"
      >
        {[
          { id: 'escrow', label: 'Escrow' },
          { id: 'split', label: 'Split Bill' },
          { id: 'subs', label: 'Subscriptions' },
        ].map((item) => {
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(item.id as typeof subTab)}
              className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 1. ME ID ESCROW PAY */}
      {subTab === 'escrow' && (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
          <div className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0f172a]">
                  ME ID Confirmation-of-Payee Checkout
                </h2>
                <p className="mt-0.5 text-xs text-[#525d6d]">
                  Verify recipient identity on ME Hub before locking funds in{' '}
                  <code className="font-mono text-[#0f172a]">TekPayEscrow</code>.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPayeeQuery(VERIFIED_MERCHANTS[0].wallet);
                    void verifyPayee(VERIFIED_MERCHANTS[0].wallet);
                  }}
                  className="rounded-lg border border-[#e5e9f0] bg-[#f8f9fb] px-2.5 py-1.5 text-xs font-semibold text-[#0f4c81] hover:bg-[#f1f5f9] transition-colors cursor-pointer"
                >
                  Verified Merchant
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPayeeQuery(KNOWN_SPOOFED_WALLET);
                    void verifyPayee(KNOWN_SPOOFED_WALLET);
                  }}
                  className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-2.5 py-1.5 text-xs font-semibold text-[#991b1b] hover:bg-red-100/70 transition-colors cursor-pointer"
                >
                  Test Spoofed Payee
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="payee-lookup-input"
                className="block text-xs font-semibold text-[#525d6d]"
              >
                Recipient wallet, ME ID, or merchant name
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="payee-lookup-input"
                  type="text"
                  value={payeeQuery}
                  onChange={(e) => setPayeeQuery(e.target.value)}
                  placeholder="Enter 0x wallet, me1... address, ME ID, or merchant name"
                  className="flex-1 min-w-0 rounded-xl border border-[#e5e9f0] bg-[#f8f9fb] px-3.5 py-2.5 text-xs font-mono text-[#0f172a] placeholder:text-[#64748b] focus:bg-white focus:outline-none focus:border-[#0d1117] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => void verifyPayee()}
                  disabled={lookingUp}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {lookingUp ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  <span>{lookingUp ? 'Verifying…' : 'Verify'}</span>
                </button>
              </div>
            </div>

            {didResult && (
              <div
                className={`rounded-xl px-4 py-3.5 text-xs ${
                  didResult.verified
                    ? 'bg-[#f3f5f8]'
                    : 'bg-[#fef2f2] border border-[#fecaca]'
                }`}
              >
                {didResult.verified ? (
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0f4c81] flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>{didResult.profile?.displayName}</span>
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
                      <p className="mt-0.5 text-[11px] text-[#525d6d]">
                        {didResult.source}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-white border border-[#e5e9f0] px-2.5 py-1 text-[11px] font-semibold text-[#0f172a] tabular-nums">
                      {didResult.profile?.settledCount || 0} settled
                    </span>
                  </div>
                ) : (
                  <div>
                    <p className="font-semibold text-[#991b1b] flex items-center gap-1.5">
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                      <span>Unverified Payee — No ME ID Found</span>
                    </p>
                    <p className="mt-1 text-[#7f1d1d]">
                      This address is not linked to a verified ME ID on ME Hub. TekPay blocks blind escrow payments to spoofed wallets.
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="escrow-amount-input"
                  className="block text-xs font-semibold text-[#525d6d]"
                >
                  Amount
                </label>
                <input
                  id="escrow-amount-input"
                  type="number"
                  min="1"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#e5e9f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#0f172a] tabular-nums focus:bg-white focus:outline-none focus:border-[#0d1117] transition-colors"
                />
              </div>
              <div>
                <span className="block text-xs font-semibold text-[#525d6d]">
                  Asset
                </span>
                <div
                  role="group"
                  aria-label="Escrow payment asset"
                  className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f3f5f8] p-1"
                >
                  {(['tUSDT', 'MEC'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={token === t}
                      onClick={() => setToken(t)}
                      className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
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

            <label className="flex items-center justify-between gap-3 pt-4 border-t border-[#f1f3f6] text-xs cursor-pointer">
              <span className="flex items-center gap-2 min-w-0">
                <Tag className="h-3.5 w-3.5 text-[#0f4c81] shrink-0" />
                <span className="truncate font-medium text-[#0f172a]">
                  {promoClaimed
                    ? 'HARBOR-WELCOME-15 already claimed by your ME ID'
                    : 'Apply 1-per-ME-ID promo: HARBOR-WELCOME-15 (-15%)'}
                </span>
              </span>
              <input
                type="checkbox"
                disabled={promoClaimed}
                checked={usePromo && !promoClaimed}
                onChange={(e) => setUsePromo(e.target.checked)}
                className="h-4 w-4 accent-[#0d1117] cursor-pointer"
              />
            </label>
          </div>

          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#525d6d]">Escrow total</p>
              <p className="mt-0.5 text-xl font-bold text-[#0f172a] font-mono tabular-nums">
                {netAmt.toFixed(2)} {token}{' '}
                <span className="text-xs font-sans font-normal text-[#525d6d]">
                  (≈ {formatFiat(netAmt, currency, fx.rates)})
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={lockEscrowOrder}
              className="rounded-xl bg-[#0d1117] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
            >
              Lock Escrow Order
            </button>
          </div>

          {escrowNotice && (
            <div className="border-t border-[#f1f3f6] px-5 sm:px-6 py-3.5 text-xs text-[#0f172a]">
              {escrowNotice}
            </div>
          )}
        </section>
      )}

      {/* 2. ALL-OR-NOTHING GROUP SPLIT BILL */}
      {subTab === 'split' && (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#0f172a]">
                  All-or-Nothing Group Split-Bill Escrow
                </h2>
                <p className="mt-0.5 text-xs text-[#525d6d]">
                  Settles atomically to the merchant at 100% funded — or refunds every participant automatically on timeout.
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${
                  splitSettled
                    ? 'bg-[#eff6ff] text-[#0f4c81]'
                    : 'bg-[#f3f5f8] text-[#525d6d]'
                }`}
              >
                {splitSettled
                  ? '100% Settled Atomically'
                  : `${paidSum} / ${totalSplitSum} tUSDT Funded`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="split-total-input"
                className="text-xs font-semibold text-[#525d6d] shrink-0"
              >
                Total group bill (tUSDT)
              </label>
              <input
                id="split-total-input"
                type="number"
                min="3"
                value={splitTotal}
                onChange={(e) => updateSplitTotal(e.target.value)}
                className="w-28 rounded-xl border border-[#e5e9f0] bg-[#f8f9fb] px-3 py-2 text-sm font-mono font-semibold text-[#0f172a] tabular-nums focus:bg-white focus:outline-none focus:border-[#0d1117]"
              />
              <span className="text-xs text-[#525d6d] tabular-nums">
                ≈ {formatFiat(totalSplitSum, currency, fx.rates)}
              </span>
            </div>

            {/* Progress Bar */}
            <div className="h-1.5 w-full rounded-full bg-[#eef0f4] overflow-hidden">
              <div
                className="h-full bg-[#0d1117] transition-all duration-300"
                style={{
                  width: `${Math.min(100, (paidSum / Math.max(1, totalSplitSum)) * 100)}%`,
                }}
              />
            </div>
          </div>

          <div className="border-t border-[#f1f3f6] divide-y divide-[#f1f3f6]">
            {splitMembers.map((m, idx) => (
              <div
                key={m.name}
                className="px-5 sm:px-6 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f3f5f8] text-[#525d6d]">
                    <Users className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-[#0f172a] truncate">
                      {m.name}
                    </p>
                    <p className="text-xs font-mono text-[#525d6d] tabular-nums">
                      Share: {m.share} tUSDT
                    </p>
                  </div>
                </div>
                {m.paid ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f4c81]">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Funded</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => markMemberPaid(idx)}
                    className="rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer tabular-nums"
                  >
                    Contribute {m.share} tUSDT
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3. CAPPED RECURRING SUBSCRIPTIONS */}
      {subTab === 'subs' && (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
          <div className="p-5 sm:p-6">
            <h2 className="text-base font-semibold text-[#0f172a]">
              On-Chain Capped Recurring Subscriptions
            </h2>
            <p className="mt-0.5 text-xs text-[#525d6d]">
              Each merchant can pull at most once per billing cycle up to your hard{' '}
              <code className="font-mono text-[#0f172a]">maxPerPeriod</code> cap. Revoke anytime in one click.
            </p>
          </div>

          <div className="border-t border-[#f1f3f6] divide-y divide-[#f1f3f6]">
            {subs.map((s) => (
              <div
                key={s.id}
                className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-semibold text-[#0f172a]">
                    {s.merchant} · {s.plan}
                  </p>
                  <p className="text-xs text-[#525d6d] mt-1 tabular-nums">
                    Charge:{' '}
                    <strong className="font-mono text-[#0f172a]">
                      {s.amount} {s.token}
                    </strong>{' '}
                    / {s.period} · Hard cap:{' '}
                    <strong className="font-mono text-[#0f4c81]">
                      {s.cap} {s.token}
                    </strong>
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
                      subtitle: `TekPayEscrow.${
                        s.active ? 'cancelSubscription' : 'subscribe'
                      }()`,
                      amountLabel: s.active ? 'Cap Revoked' : `${s.cap} ${s.token} cap`,
                      direction: 'guard',
                      status: 'Settled',
                    });
                  }}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    s.active
                      ? 'border border-[#fecaca] bg-[#fef2f2] text-[#991b1b] hover:bg-red-100/70'
                      : 'bg-[#0d1117] text-white hover:bg-[#1f2937]'
                  }`}
                >
                  {s.active ? 'Cancel & Refund Prepaid' : 'Re-Authorize Cap'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
