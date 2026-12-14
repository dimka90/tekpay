'use client';

import { use, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Printer,
  ShieldCheck,
  Tag,
  Wallet,
} from 'lucide-react';
import { keccak256, parseEther, parseUnits, stringToHex, type Address } from 'viem';
import { SiteNav } from '@/components/site-nav';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat } from '@/lib/fx';
import {
  explorerTxUrl,
  isContractsDeployed,
  TEKPAY_ESCROW_ABI,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ADDRESS,
  VERIFIED_MERCHANTS,
  ZERO_ADDRESS,
} from '@/lib/me-network';

export default function HostedPayPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = use(params);
  const search = useSearchParams();
  const isEmbed = search.get('embed') === '1';

  const merchantWallet = (search.get('merchant') ||
    VERIFIED_MERCHANTS[0].wallet) as Address;
  const merchantMeId = search.get('meid') || VERIFIED_MERCHANTS[0].meId;
  const itemName = search.get('item') || 'Merchant Escrow Invoice';
  const rawAmount = Number(search.get('amount') || '25') || 25;
  const initialToken = search.get('token') === 'MEC' ? 'MEC' : 'tUSDT';
  const initialPromo = search.get('promo') || 'HARBOR-WELCOME-15';

  const {
    address,
    currency,
    fx,
    meIdLabel,
    connectInjectedWallet,
    enterGuestDemo,
    getWalletClient,
    addActivity,
  } = useTekPayWallet();

  const [token, setToken] = useState<'MEC' | 'tUSDT'>(initialToken);
  const [applyPromo, setApplyPromo] = useState(Boolean(initialPromo));
  const [promoClaimedLocal, setPromoClaimedLocal] = useState(false);
  const [paying, setPaying] = useState(false);
  const [paidTx, setPaidTx] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const matchedMerchant = useMemo(
    () =>
      VERIFIED_MERCHANTS.find(
        (m) => m.wallet.toLowerCase() === merchantWallet.toLowerCase()
      ) || VERIFIED_MERCHANTS[0],
    [merchantWallet]
  );

  const discountPct = applyPromo && !promoClaimedLocal ? 15 : 0;
  const netAmount = Number((rawAmount * (1 - discountPct / 100)).toFixed(2));

  async function handleLockEscrow() {
    setErrorMsg(null);
    setPaying(true);
    try {
      const walletClient = await getWalletClient();
      if (walletClient && isContractsDeployed() && address) {
        const orderBytes = keccak256(stringToHex(`${orderId}-${Date.now()}`));
        const promoBytes =
          discountPct > 0
            ? keccak256(stringToHex(initialPromo || 'HARBOR-WELCOME-15'))
            : ('0x0000000000000000000000000000000000000000000000000000000000000000' as `0x${string}`);
        const payerHash = keccak256(stringToHex(meIdLabel));
        const receiptRef = keccak256(stringToHex(itemName));
        const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 3600);

        const hash = await walletClient.writeContract({
          address: TEKPAY_ESCROW_ADDRESS,
          abi: TEKPAY_ESCROW_ABI,
          functionName: 'lockEscrow',
          args: [
            orderBytes,
            merchantWallet,
            token === 'MEC' ? ZERO_ADDRESS : TEKPAY_USD_ADDRESS,
            token === 'MEC'
              ? parseEther(String(rawAmount))
              : parseUnits(String(rawAmount), 6),
            expiresAt,
            promoBytes,
            payerHash,
            receiptRef,
          ],
          value: token === 'MEC' ? parseEther(String(netAmount)) : 0n,
          account: address,
          chain: walletClient.chain,
        });
        setPaidTx(hash);
        if (discountPct > 0) setPromoClaimedLocal(true);
        addActivity({
          title: matchedMerchant.name,
          subtitle: `${itemName} · Order ${orderId}`,
          amountLabel: `-${netAmount} ${token}`,
          direction: 'out',
          status: 'Escrow Locked',
          txHash: hash,
        });
      } else {
        // Deterministic preview receipt when testing in Sandbox Guest mode or before broadcast
        const simHash = keccak256(
          stringToHex(`TEKPAY-ESCROW-${orderId}-${netAmount}-${Date.now()}`)
        );
        await new Promise((r) => setTimeout(r, 450));
        setPaidTx(simHash);
        if (discountPct > 0) setPromoClaimedLocal(true);
        addActivity({
          title: matchedMerchant.name,
          subtitle: `${itemName} · Sandbox Escrow Receipt (${orderId})`,
          amountLabel: `-${netAmount} ${token}`,
          direction: 'out',
          status: 'Sandbox Settled',
          txHash: simHash,
        });
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Transaction rejected or failed.'
      );
    } finally {
      setPaying(false);
    }
  }

  function copyHash() {
    if (!paidTx) return;
    void navigator.clipboard.writeText(paidTx);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="min-h-screen bg-[#f7f9fc] flex flex-col">
      {!isEmbed && <SiteNav />}

      <main className="mx-auto w-full max-w-md px-4 py-6 sm:py-10 flex-1">
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5 sm:p-6 shadow-2xs">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#f1f3f5]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#526071]">
                Order #{orderId}
              </p>
              <h1 className="text-base font-semibold text-[#0f172a] mt-0.5">
                {itemName}
              </h1>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                paidTx
                  ? 'bg-[#f1f5f9] text-[#0f4c81] border border-[#d5dee9]'
                  : 'bg-[#f5f6f8] text-[#526071]'
              }`}
            >
              {paidTx ? 'Escrow Locked' : 'Awaiting Payment'}
            </span>
          </div>

          {/* ME ID Confirmation of Payee */}
          <div className="mt-4 rounded-xl border border-[#d5dee9] bg-[#f1f5f9]/70 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0f4c81]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>ME ID Confirmed Payee</span>
            </div>
            <p className="mt-1 text-sm font-semibold text-[#0f172a]">
              {matchedMerchant.name}
            </p>
            <p className="font-mono text-[11px] text-[#334155] truncate">
              {merchantMeId}
            </p>
            <p className="font-mono text-[11px] text-[#526071] truncate">
              {merchantWallet}
            </p>
          </div>

          {/* Token Selector & Promo */}
          {!paidTx && (
            <>
              <div className="mt-4">
                <label className="text-xs font-medium text-[#526071]">
                  Pay with asset on ME Network (chainId: 400)
                </label>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  {(['tUSDT', 'MEC'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setToken(t)}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                        token === t
                          ? 'border-[#0d1117] bg-[#f1f5f9] text-[#0f4c81]'
                          : 'border-[#e6e8ec] bg-white text-[#526071]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {initialPromo && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#e6e8ec] bg-[#f7f9fc] px-3.5 py-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <Tag className="h-3.5 w-3.5 text-[#0f4c81] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0f172a] truncate">
                        {initialPromo} (-15%)
                      </p>
                      <p className="text-[11px] text-[#526071]">
                        1-per-ME-ID Sybil-proof promo
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={applyPromo}
                    onChange={(e) => setApplyPromo(e.target.checked)}
                    className="h-4 w-4 accent-[#0d1117] cursor-pointer"
                  />
                </div>
              )}
            </>
          )}

          {/* Breakdown */}
          <div className="mt-4 rounded-xl border border-[#e6e8ec] bg-[#f7f9fc] p-3.5 space-y-1.5 text-xs">
            <div className="flex justify-between text-[#526071]">
              <span>Subtotal</span>
              <span className="font-mono">
                {rawAmount.toFixed(2)} {token}
              </span>
            </div>
            {discountPct > 0 && (
              <div className="flex justify-between text-[#0f4c81]">
                <span>ME ID Promo ({initialPromo})</span>
                <span className="font-mono">
                  -{(rawAmount - netAmount).toFixed(2)} {token}
                </span>
              </div>
            )}
            <div className="flex justify-between text-sm font-semibold text-[#0f172a] pt-1.5 border-t border-[#e6e8ec]">
              <span>Total in Escrow</span>
              <div className="text-right">
                <p className="font-mono">
                  {netAmount.toFixed(2)} {token}
                </p>
                <p className="text-[11px] font-normal text-[#526071]">
                  ≈ {formatFiat(netAmount, currency, fx.rates)}
                </p>
              </div>
            </div>
          </div>

          {errorMsg && (
            <p className="mt-3 rounded-lg bg-[#fef2f2] border border-[#fecaca] p-2.5 text-xs text-[#991b1b]">
              {errorMsg}
            </p>
          )}

          {/* Action / Receipt */}
          {!paidTx ? (
            <div className="mt-5 space-y-2">
              {address ? (
                <button
                  type="button"
                  disabled={paying}
                  onClick={() => void handleLockEscrow()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {paying
                    ? 'Locking in TekPayEscrow…'
                    : `Lock ${netAmount.toFixed(2)} ${token} in Escrow`}
                </button>
              ) : (
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => void connectInjectedWallet()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] cursor-pointer"
                  >
                    <Wallet className="h-4 w-4" />
                    Connect Wallet to Pay
                  </button>
                  <button
                    type="button"
                    onClick={() => void enterGuestDemo()}
                    className="w-full rounded-xl border border-[#e6e8ec] bg-white px-4 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f5f6f8] cursor-pointer"
                  >
                    Continue with Sandbox Demo Wallet
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              <div className="rounded-xl border border-[#d5dee9] bg-[#f1f5f9] p-3.5 text-xs">
                <p className="font-semibold text-[#0f4c81]">
                  Escrow Receipt Recorded
                </p>
                <p className="mt-1 font-mono text-[11px] text-[#334155] break-all">
                  {paidTx}
                </p>
              </div>
              <div className="no-print flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={copyHash}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e6e8ec] bg-white px-3 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f5f6f8] cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copied ? 'Copied' : 'Copy Ref'}
                </button>
                <a
                  href={explorerTxUrl(paidTx)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e6e8ec] bg-white px-3 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f5f6f8]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  ME Explorer
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0f172a] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1e293b] cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  PDF
                </button>
              </div>
            </div>
          )}

          {!isEmbed && (
            <div className="no-print mt-4 pt-3 border-t border-[#f1f3f5] text-center">
              <Link
                href="/app"
                className="text-xs font-medium text-[#526071] hover:text-[#0f172a]"
              >
                ← Back to TekPay Workspace
              </Link>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
