'use client';

import { use, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sparkles,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import {
  createWalletClient,
  custom,
  getAddress,
  keccak256,
  stringToHex,
  type Address,
} from 'viem';
import { SiteNav } from '@/components/site-nav';
import { ReceiptCard } from '@/components/ReceiptCard';
import { useTekPayWallet } from '@/components/wallet-provider';
import { formatFiat } from '@/lib/fx';
import {
  BSC_EXPLORER_URL,
  BSC_MAINNET_CHAIN_ID,
  BSC_MAINNET_RPC_URL,
  BscBridgeTxError,
  bscMainnetChain,
  connectTronLink,
  executeBscToMeBridgeOnChain,
  executeTronToMeBridgeOnChain,
  getTronLinkAddress,
  hexToMeBech32,
  isTronLinkInstalled,
  MIN_BRIDGE_AMOUNT,
  type BridgeChain,
  type BridgeTokenSymbol,
} from '@/lib/me-bridge';
import {
  explorerAddressUrl,
  explorerTxUrl,
  isContractsDeployed,
  VERIFIED_MERCHANTS,
} from '@/lib/me-network';
import { sendP2POnChain } from '@/lib/onchain-p2p';
import { openPaystackInApp } from '@/lib/paystack-inline';
import {
  formatSwitchCurrency,
  getSwitchCountry,
  normalizeMobileMoneyPhone,
  type MobileMoneyNetworkOption,
  type SwitchCountryCode,
} from '@/lib/switch-countries';
import { SwitchCountryPicker } from '@/components/workspace/switch-country-picker';
import { MultichainDepositView } from '@/components/workspace/multichain-deposit-view';
import { signBrowserMsgBankSend } from '@/lib/me-client-wallet';
import {
  isPastExpiry,
  SwitchExpiryCountdown,
} from '@/components/workspace/switch-rails';
import { formatWalletError } from '@/lib/wallet-errors';
import { saveLocalMerchantOrder } from '@/lib/local-orders-cache';
import type {
  ShopOrderMethod,
  ShopOrderRecord,
  ShopOrderStatus,
} from '@/lib/orders';

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

type CheckoutMethod = 'NGN' | 'ANYCHAIN' | 'ME_MAINNET' | 'tUSDT' | 'MEC' | 'CROSSCHAIN';

interface StoredOrderReceipt {
  txHash: string;
  channel: string;
  explorerUrl: string;
  explorerLabel: string;
  pending?: boolean;
}

interface SwitchCheckoutSession {
  reference: string;
  country: SwitchCountryCode;
  currency: string;
  channel: 'BANK' | 'MOBILEMONEY';
  sourceAmount: number;
  expectedUsdt: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
  paymentUrl: string | null;
  note: string[];
  expiresAt: string | null;
  deliveryMode: 'auto-bridge' | 'direct-bsc';
  switchStatus: 'waiting' | 'processing' | 'completed' | 'failed' | 'expired';
  bridgeStatus: 'idle' | 'bridging' | 'submitted' | 'bridged' | 'failed' | 'manual';
  bridgeTxHash: string | null;
  bridgeExplorerUrl: string | null;
}

export default function HostedPayPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = use(params);
  const search = useSearchParams();
  const isEmbed = search.get('embed') === '1';
  const autoSignIn = search.get('signin') === '1';
  const [inIframe, setInIframe] = useState(isEmbed);
  const autoTriggeredSignInRef = useRef(false);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.self !== window.top) {
        setInIframe(true);
      }
    } catch {
      setInIframe(true);
    }
  }, []);

  const rawMerchantParam = (search.get('merchant') || '').trim();
  const rawShopNameParam = (search.get('shopName') || '').trim();
  const rawMeIdParam = (search.get('meid') || '').trim();
  const itemName = search.get('item') || 'Storefront Order';
  const rawAmount = Math.max(0.5, Number(search.get('amount') || '25') || 25);
  const initialMethod: CheckoutMethod =
    search.get('token') === 'MEC'
      ? 'MEC'
      : search.get('token') === 'NGN'
        ? 'NGN'
        : search.get('token') === 'BSC' || search.get('token') === 'TRON'
          ? 'CROSSCHAIN'
          : 'ANYCHAIN';
  const initialCrossChain: BridgeChain =
    search.get('token') === 'TRON' ? 'tron' : 'bsc';
  const rawPromoParam = search.get('promo');
  const isKolaMerchant =
    !rawMerchantParam ||
    rawMerchantParam.toLowerCase() === VERIFIED_MERCHANTS[0].wallet.toLowerCase();
  const initialPromo =
    rawPromoParam === 'none'
      ? ''
      : rawPromoParam || (isKolaMerchant ? 'HARBOR-WELCOME-15' : '');

  const {
    address,
    managedMeAddress,
    managedMeUsdtBalance,
    getBrowserMeWallet,
    authMode,
    email: userEmail,
    currency,
    fx,
    meIdLabel,
    sessionLoading,
    privyConfigured,
    connectWithPrivy,
    connectInjectedWallet,
    ensureMeNetwork,
    ensureBscMainnet,
    getWalletClient,
    getBscWalletClient,
    addActivity,
    refreshBalances,
  } = useTekPayWallet();

  // Auto-open Privy login cleanly once we land in a top-level window from an embedded checkout modal
  useEffect(() => {
    if (
      !autoSignIn ||
      inIframe ||
      sessionLoading ||
      address ||
      !privyConfigured ||
      autoTriggeredSignInRef.current
    ) {
      return;
    }
    autoTriggeredSignInRef.current = true;
    connectWithPrivy();
  }, [autoSignIn, inIframe, sessionLoading, address, privyConfigured, connectWithPrivy]);

  function openTopLevelSignIn() {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('embed');
    url.searchParams.set('signin', '1');
    const target = url.toString();

    try {
      window.parent?.postMessage({ type: 'TEKPAY_OPEN_TOP', url: target }, '*');
    } catch {
      // Ignore postMessage restriction
    }
    try {
      if (window.top && window.top.location.origin === window.location.origin) {
        window.top.location.href = target;
        return;
      }
    } catch {
      // Cross-origin parent storefront — open secure checkout tab
    }
    window.open(target, '_blank', 'noopener,noreferrer');
  }

  const [method, setMethod] = useState<CheckoutMethod>(initialMethod);
  const [lastCryptoMethod, setLastCryptoMethod] = useState<
    Exclude<CheckoutMethod, 'NGN'>
  >(initialMethod === 'NGN' ? 'ANYCHAIN' : initialMethod);
  const [crossChain, setCrossChain] = useState<BridgeChain>(initialCrossChain);
  const [crossToken, setCrossToken] = useState<BridgeTokenSymbol>('USDT');
  const [tronInstalled, setTronInstalled] = useState(false);
  const [tronAddr, setTronAddr] = useState<string | null>(null);
  const [guestEmail, setGuestEmail] = useState('');
  const [applyPromo, setApplyPromo] = useState(Boolean(initialPromo));
  const [promoClaimedLocal, setPromoClaimedLocal] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payingLabel, setPayingLabel] = useState<string | null>(null);
  const [paidTx, setPaidTx] = useState<string | null>(null);
  const [paidChannel, setPaidChannel] = useState<string | null>(null);
  const [paidExplorerUrl, setPaidExplorerUrl] = useState<string | null>(null);
  const [paidExplorerLabel, setPaidExplorerLabel] = useState<string>('Explorer');
  const [paidPending, setPaidPending] = useState(false);
  const [paidTimestampIso, setPaidTimestampIso] = useState<string>(() =>
    new Date().toISOString()
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorTxUrl, setErrorTxUrl] = useState<string | null>(null);

  // Pan-African Live Switch Fiat Checkout (10 African countries) + Nigeria Paystack Testnet
  const [switchEnabled, setSwitchEnabled] = useState(false);
  const [fiatMode, setFiatMode] = useState<'live' | 'testnet'>('live');
  const [fiatCountry, setFiatCountry] = useState<SwitchCountryCode>('NG');
  const fiatCountryCfg = useMemo(
    () => getSwitchCountry(fiatCountry),
    [fiatCountry]
  );
  const useLiveSwitchFiat =
    switchEnabled && (fiatCountry !== 'NG' || fiatMode === 'live');
  const [switchQuote, setSwitchQuote] = useState<{
    sourceAmount: number;
    sourceCurrency: string;
    rate: number;
    settlement: string;
  } | null>(null);
  const [switchQuoteLoading, setSwitchQuoteLoading] = useState(false);
  const [switchQuoteError, setSwitchQuoteError] = useState<string | null>(null);
  const [switchSession, setSwitchSession] =
    useState<SwitchCheckoutSession | null>(null);
  const [switchPolling, setSwitchPolling] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [momoProviders, setMomoProviders] = useState<MobileMoneyNetworkOption[]>([]);
  const [momoNetwork, setMomoNetwork] = useState('');
  const [momoPhone, setMomoPhone] = useState('');
  const switchSettledRef = useRef(false);

  useEffect(() => {
    if (fiatCountryCfg.channel !== 'MOBILEMONEY') {
      setMomoProviders([]);
      setMomoNetwork('');
      return;
    }
    let active = true;
    const defaults = [...fiatCountryCfg.defaultNetworks];
    setMomoProviders(defaults);
    setMomoNetwork((prev) =>
      defaults.some((d) => d.code === prev) ? prev : defaults[0]?.code || ''
    );
    fetch(`/api/switch/providers?country=${encodeURIComponent(fiatCountryCfg.code)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!active || !d.ok || !Array.isArray(d.providers) || d.providers.length === 0) return;
        const live = d.providers as MobileMoneyNetworkOption[];
        setMomoProviders(live);
        setMomoNetwork((prev) =>
          live.some((p) => p.code === prev) ? prev : live[0]?.code || ''
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [fiatCountryCfg]);

  useEffect(() => {
    fetch('/api/switch/config', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (data?.ok && data.configured) setSwitchEnabled(true);
      })
      .catch(() => {});
  }, []);

  // Restore any active Switch checkout session on refresh — auto-clear stale unpaid/expired ones
  useEffect(() => {
    if (typeof window === 'undefined' || !orderId) return;
    try {
      const raw = window.sessionStorage.getItem(`tekpay.pay.switch.${orderId}`);
      if (!raw) return;
      const saved = JSON.parse(raw) as SwitchCheckoutSession;
      if (!saved?.reference) return;
      const unpaidWaiting =
        saved.switchStatus === 'waiting' &&
        saved.bridgeStatus !== 'bridging' &&
        saved.bridgeStatus !== 'submitted' &&
        saved.bridgeStatus !== 'bridged';
      if (
        saved.switchStatus === 'expired' ||
        saved.switchStatus === 'failed' ||
        (unpaidWaiting && isPastExpiry(saved.expiresAt))
      ) {
        window.sessionStorage.removeItem(`tekpay.pay.switch.${orderId}`);
        return;
      }
      setSwitchSession(saved);
      setMethod('NGN');
      setFiatCountry(saved.country);
    } catch {
      // Ignore storage errors
    }
  }, [orderId]);

  // Fetch exact local currency quote for this item's USD price when Live Switch is selected
  useEffect(() => {
    if (method !== 'NGN' || !useLiveSwitchFiat || paidTx || switchSession) {
      return;
    }
    if (rawAmount < fiatCountryCfg.minUsdExact) {
      setSwitchQuote(null);
      setSwitchQuoteError(
        `Minimum for ${fiatCountryCfg.name} (${fiatCountryCfg.channelLabel}) is $${fiatCountryCfg.minUsdExact}. Use Nigeria, BNB / TRON, or tUSDT for smaller orders.`
      );
      return;
    }

    let cancelled = false;
    setSwitchQuoteLoading(true);
    setSwitchQuoteError(null);
    fetch('/api/switch/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        direction: 'onramp',
        country: fiatCountryCfg.code,
        amount: rawAmount,
        exactOutput: true,
      }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (!data?.ok || !data.quote) {
          setSwitchQuote(null);
          setSwitchQuoteError(
            data?.error || 'Could not load live conversion quote right now.'
          );
        } else {
          setSwitchQuote({
            sourceAmount: Number(data.quote.sourceAmount || 0),
            sourceCurrency: String(
              data.quote.sourceCurrency || fiatCountryCfg.currency
            ),
            rate: Number(data.quote.rate || 0),
            settlement: String(data.quote.settlement || '30–120 seconds'),
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSwitchQuote(null);
          setSwitchQuoteError('Could not load live conversion quote.');
        }
      })
      .finally(() => {
        if (!cancelled) setSwitchQuoteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [method, useLiveSwitchFiat, fiatCountryCfg, rawAmount, paidTx, switchSession]);

  // Detect TronLink availability on client
  useEffect(() => {
    setTronInstalled(isTronLinkInstalled());
    setTronAddr(getTronLinkAddress());
  }, [method, crossChain]);

  // Restore any already-submitted order receipt on refresh so shoppers never pay twice
  useEffect(() => {
    if (typeof window === 'undefined' || !orderId) return;
    try {
      const raw = window.sessionStorage.getItem(`tekpay.pay.order.${orderId}`);
      if (!raw) return;
      const saved = JSON.parse(raw) as StoredOrderReceipt;
      if (saved?.txHash) {
        setPaidTx(saved.txHash);
        setPaidChannel(saved.channel || null);
        setPaidExplorerUrl(saved.explorerUrl || null);
        setPaidExplorerLabel(saved.explorerLabel || 'Explorer');
        setPaidPending(Boolean(saved.pending));
      }
    } catch {
      // Ignore storage errors
    }
  }, [orderId]);

  function persistOrderReceipt(rec: StoredOrderReceipt) {
    if (typeof window === 'undefined' || !orderId) return;
    try {
      window.sessionStorage.setItem(
        `tekpay.pay.order.${orderId}`,
        JSON.stringify(rec)
      );
    } catch {
      // Ignore storage errors
    }
  }

  async function recordOrderForMerchant(params: {
    amountUsd: number;
    amountLabel: string;
    method: ShopOrderMethod;
    channel: string;
    txHash?: string | null;
    explorerUrl?: string | null;
    explorerLabel?: string | null;
    status: ShopOrderStatus;
    payerWallet?: string | null;
  }) {
    const localRec: ShopOrderRecord = {
      id: `ord_${Date.now().toString(36)}`,
      orderId,
      merchantWallet,
      shopName: matchedMerchant.name,
      itemName,
      amountUsd: Number(params.amountUsd.toFixed(2)),
      amountLabel: params.amountLabel,
      method: params.method,
      channel: params.channel,
      payerWallet: params.payerWallet || address || null,
      txHash: params.txHash || null,
      explorerUrl: params.explorerUrl || null,
      explorerLabel: params.explorerLabel || null,
      status: params.status,
      createdAt: new Date().toISOString(),
      source: 'recorded',
    };
    saveLocalMerchantOrder(localRec);
    try {
      await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(localRec),
      });
    } catch {
      // Local mirror still preserved
    }
    void refreshBalances();
  }

  const matchedMerchant = useMemo(() => {
    const q = rawMerchantParam.toLowerCase();
    const found = VERIFIED_MERCHANTS.find(
      (m) =>
        (q && m.wallet.toLowerCase() === q) ||
        (q && m.name.toLowerCase() === q) ||
        (rawMeIdParam && m.meId === rawMeIdParam)
    );
    if (found) return found;
    if (EVM_ADDRESS_RE.test(rawMerchantParam)) {
      return {
        ...VERIFIED_MERCHANTS[0],
        id: 'custom-merchant',
        handle: '',
        name: rawShopNameParam || 'TekPay Merchant',
        wallet: rawMerchantParam as Address,
        meId: rawMeIdParam || '',
        verified: false,
      };
    }
    return VERIFIED_MERCHANTS[0];
  }, [rawMerchantParam, rawShopNameParam, rawMeIdParam]);

  const merchantWallet: Address = EVM_ADDRESS_RE.test(rawMerchantParam)
    ? (rawMerchantParam as Address)
    : matchedMerchant.wallet;
  const shortMerchantWallet = `${merchantWallet.slice(0, 6)}…${merchantWallet.slice(-4)}`;

  // Live ME ID verification check for custom merchant storefronts
  const [liveVerified, setLiveVerified] = useState<boolean>(
    Boolean(matchedMerchant.verified)
  );
  const [liveMeId, setLiveMeId] = useState<string | null>(
    matchedMerchant.verified && matchedMerchant.meId ? matchedMerchant.meId : null
  );

  useEffect(() => {
    if (matchedMerchant.verified && matchedMerchant.meId) {
      setLiveVerified(true);
      setLiveMeId(matchedMerchant.meId);
      return;
    }
    let alive = true;
    fetch(`/api/me/did?query=${encodeURIComponent(merchantWallet)}`, {
      cache: 'no-store',
    })
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        if (data?.verified && data.profile?.meId) {
          setLiveVerified(true);
          setLiveMeId(String(data.profile.meId));
        } else {
          setLiveVerified(false);
          setLiveMeId(null);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [merchantWallet, matchedMerchant.verified, matchedMerchant.meId]);

  const isMeWalletMethod = method === 'tUSDT' || method === 'MEC';
  const discountPct =
    isMeWalletMethod && applyPromo && Boolean(initialPromo) && !promoClaimedLocal
      ? 15
      : 0;
  const netAmount = Number((rawAmount * (1 - discountPct / 100)).toFixed(2));
  const ngnPerUsd = Number((fx.rates.NGN || 1380).toFixed(2));
  const amountNgn = Math.max(100, Math.round(rawAmount * ngnPerUsd));
  const crossChainBelowMin = rawAmount < MIN_BRIDGE_AMOUNT;

  function persistSwitchSession(sess: SwitchCheckoutSession | null) {
    if (typeof window === 'undefined' || !orderId) return;
    try {
      if (sess === null) {
        window.sessionStorage.removeItem(`tekpay.pay.switch.${orderId}`);
      } else {
        window.sessionStorage.setItem(
          `tekpay.pay.switch.${orderId}`,
          JSON.stringify(sess)
        );
      }
    } catch {
      // Ignore storage errors
    }
  }

  async function pollSwitchCheckout(refToPoll: string) {
    const currentSess = switchSession;
    if (!currentSess || currentSess.reference !== refToPoll) return;
    setSwitchPolling(true);
    try {
      const res = await fetch(
        `/api/switch/onramp/status?reference=${encodeURIComponent(refToPoll)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) return;

      const ord = data.order as Partial<SwitchCheckoutSession> | null;
      const rawNextSwitch =
        (data.status?.normalized as SwitchCheckoutSession['switchStatus']) ||
        currentSess.switchStatus;
      const nextSwitch: SwitchCheckoutSession['switchStatus'] =
        rawNextSwitch === 'waiting' && isPastExpiry(currentSess.expiresAt)
          ? 'expired'
          : rawNextSwitch;
      const next: SwitchCheckoutSession = {
        ...currentSess,
        switchStatus: nextSwitch,
        bridgeStatus: ord?.bridgeStatus ?? currentSess.bridgeStatus,
        bridgeTxHash: ord?.bridgeTxHash ?? currentSess.bridgeTxHash,
        bridgeExplorerUrl:
          ord?.bridgeExplorerUrl ?? currentSess.bridgeExplorerUrl,
      };

      const done =
        next.bridgeStatus === 'bridged' ||
        (next.deliveryMode === 'direct-bsc' && next.switchStatus === 'completed');

      if (done && !switchSettledRef.current) {
        switchSettledRef.current = true;
        const cfg = getSwitchCountry(next.country);
        const localLabel = formatSwitchCurrency(next.sourceAmount, cfg);
        const merchantMeAddr = hexToMeBech32(merchantWallet) || merchantWallet;
        const meExplorerUrl = explorerAddressUrl(merchantMeAddr, 'mainnet');
        const txRef = next.reference;
        const rec: StoredOrderReceipt = {
          txHash: txRef,
          channel: `${cfg.name} ${cfg.channelLabel} (${localLabel}) · ME Network`,
          explorerUrl: meExplorerUrl,
          explorerLabel: 'ME Explorer',
        };
        persistOrderReceipt(rec);
        persistSwitchSession(null);
        setSwitchSession(null);
        setPaidTx(rec.txHash);
        setPaidChannel(rec.channel);
        setPaidExplorerUrl(meExplorerUrl);
        setPaidExplorerLabel('ME Explorer');
        addActivity({
          title: matchedMerchant.name,
          subtitle: `${itemName} · Paid ${localLabel} (${cfg.name})`,
          amountLabel: localLabel,
          direction: 'out',
          status: 'Settled',
          txHash: txRef,
          explorerUrl: meExplorerUrl,
          explorerLabel: 'ME Explorer',
        });
        await recordOrderForMerchant({
          amountUsd: rawAmount,
          amountLabel: localLabel,
          method: cfg.channel === 'MOBILEMONEY' ? 'Mobile Money' : 'Naira',
          channel: `${cfg.name} ${cfg.channelLabel}`,
          txHash: txRef,
          explorerUrl: meExplorerUrl,
          explorerLabel: 'ME Explorer',
          status: 'Paid',
        });
        return;
      }

      if (next.switchStatus === 'expired' || next.switchStatus === 'failed') {
        persistSwitchSession(null);
      } else {
        persistSwitchSession(next);
      }
      setSwitchSession(next);
    } catch {
      // Retry on next poll
    } finally {
      setSwitchPolling(false);
    }
  }

  useEffect(() => {
    if (!switchSession || paidTx) return;
    if (
      switchSession.switchStatus === 'failed' ||
      switchSession.switchStatus === 'expired' ||
      (switchSession.switchStatus === 'waiting' &&
        isPastExpiry(switchSession.expiresAt))
    ) {
      return;
    }
    const timer = setInterval(() => {
      void pollSwitchCheckout(switchSession.reference);
    }, 8_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [switchSession, paidTx]);

  async function handlePayWithSwitchFiat() {
    setErrorMsg(null);
    if (rawAmount < fiatCountryCfg.minUsdExact) {
      setErrorMsg(
        `Minimum for ${fiatCountryCfg.name} (${fiatCountryCfg.channelLabel}) is $${fiatCountryCfg.minUsdExact}.`
      );
      return;
    }
    let normalizedPhone: string | undefined;
    if (fiatCountryCfg.channel === 'MOBILEMONEY') {
      const checked = normalizeMobileMoneyPhone(fiatCountryCfg.code, momoPhone);
      if (!checked.ok) {
        setErrorMsg(checked.error);
        return;
      }
      normalizedPhone = checked.phone;
    }
    setPaying(true);
    setPayingLabel(`Preparing ${fiatCountryCfg.name} payment…`);
    try {
      const holderName = guestEmail.includes('@')
        ? guestEmail.split('@')[0]
        : guestEmail.trim() || 'TekPay Shopper';
      const res = await fetch('/api/switch/onramp/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: rawAmount,
          exactOutput: true,
          country: fiatCountryCfg.code,
          destinationInput: merchantWallet,
          holderName,
          ...(fiatCountryCfg.channel === 'MOBILEMONEY'
            ? {
                mobileNetwork: momoNetwork || momoProviders[0]?.code || 'MTN',
                mobileNumber: normalizedPhone,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.order) {
        throw new Error(
          data.error || `Could not start ${fiatCountryCfg.name} payment right now.`
        );
      }
      const sess: SwitchCheckoutSession = {
        reference: data.order.reference,
        country: data.order.country || fiatCountryCfg.code,
        currency: data.order.currency || fiatCountryCfg.currency,
        channel: data.order.channel || fiatCountryCfg.channel,
        sourceAmount: Number(data.order.sourceAmount || data.order.amountNgn || 0),
        expectedUsdt: Number(data.order.expectedUsdt || rawAmount),
        bankName: data.order.bankName || fiatCountryCfg.channelLabel,
        accountNumber: data.order.accountNumber || '',
        accountName: data.order.accountName || 'TekPay Escrow',
        paymentUrl: data.order.paymentUrl || null,
        note: Array.isArray(data.order.note) ? data.order.note : [],
        expiresAt:
          data.order.expiresAt ||
          new Date(Date.now() + 30 * 60_000).toISOString(),
        deliveryMode: data.order.deliveryMode || 'direct-bsc',
        switchStatus: data.order.switchStatus || 'waiting',
        bridgeStatus: data.order.bridgeStatus || 'idle',
        bridgeTxHash: data.order.bridgeTxHash || null,
        bridgeExplorerUrl: data.order.bridgeExplorerUrl || null,
      };
      setSwitchSession(sess);
      persistSwitchSession(sess);
    } catch (err) {
      setErrorMsg(
        formatWalletError(
          err,
          `${fiatCountryCfg.name} payment could not be initialized.`
        )
      );
    } finally {
      setPaying(false);
      setPayingLabel(null);
    }
  }

  async function copyCheckoutField(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  }

  // 1. Guest-friendly Naira checkout (Card / Bank Transfer / USSD / OPay via Paystack)
  async function handlePayWithNaira() {
    setErrorMsg(null);
    setPaying(true);
    setPayingLabel('Opening Paystack checkout…');
    try {
      const receiptEmail =
        guestEmail.trim() || userEmail || 'customer@tekpay.app';
      const initRes = await fetch('/api/paystack/deposit/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountNgn,
          token: 'tUSDT',
          walletAddress: merchantWallet,
          email: receiptEmail,
          returnPath: `/pay/${encodeURIComponent(orderId)}`,
        }),
      });
      const initData = await initRes.json();
      if (!initRes.ok || !initData.ok || !initData.accessCode) {
        throw new Error(
          initData.error || 'Could not start Naira checkout right now.'
        );
      }

      setPayingLabel('Complete payment in Paystack…');

      await new Promise<void>((resolve, reject) => {
        void openPaystackInApp({
          accessCode: initData.accessCode,
          fallbackUrl: initData.authorizationUrl,
          onSuccess: async (reference) => {
            try {
              setPayingLabel('Settling on ME Network…');
              const verifyRes = await fetch('/api/paystack/deposit/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  reference,
                  walletAddress: merchantWallet,
                  token: 'tUSDT',
                }),
              });
              const verifyData = await verifyRes.json();
              if (!verifyRes.ok || !verifyData.ok) {
                reject(
                  new Error(
                    verifyData.error ||
                      'Payment received, but settlement confirmation timed out.'
                  )
                );
                return;
              }
              const txRef =
                verifyData.mintTxHash ||
                keccak256(stringToHex(`PAYSTACK-${reference}`));
              const expUrl = verifyData.mintTxHash
                ? explorerTxUrl(verifyData.mintTxHash)
                : null;
              setPaidTx(txRef);
              setPaidChannel(
                `Naira (${verifyData.channel || 'Paystack'}) → ME Network`
              );
              setPaidExplorerUrl(expUrl);
              setPaidExplorerLabel('ME Explorer');
              addActivity({
                title: matchedMerchant.name,
                subtitle: `${itemName} · Paid ₦${amountNgn.toLocaleString('en-US')}`,
                amountLabel: `₦${amountNgn.toLocaleString('en-US')}`,
                direction: 'out',
                status: 'Settled',
                txHash: verifyData.mintTxHash,
              });
              await recordOrderForMerchant({
                amountUsd: rawAmount,
                amountLabel: `₦${amountNgn.toLocaleString('en-US')}`,
                method: 'Naira',
                channel: `Paystack (${verifyData.channel || 'card'})`,
                txHash: verifyData.mintTxHash || reference,
                explorerUrl: expUrl,
                explorerLabel: expUrl ? 'ME Explorer' : null,
                status: 'Paid',
              });
              resolve();
            } catch (err) {
              reject(err);
            }
          },
          onCancel: () => {
            reject(new Error('Payment cancelled. Nothing was charged.'));
          },
          onError: (msg) => {
            reject(new Error(msg || 'Paystack checkout could not be completed.'));
          },
        }).catch(reject);
      });
    } catch (err) {
      setErrorMsg(
        formatWalletError(err, 'Naira payment could not be completed.')
      );
    } finally {
      setPaying(false);
      setPayingLabel(null);
    }
  }

  // 2. Direct ME Network wallet checkout (tUSDT or MEC)
  async function handlePayWithWallet() {
    setErrorMsg(null);
    setPaying(true);
    const activeToken: 'tUSDT' | 'MEC' = method === 'MEC' ? 'MEC' : 'tUSDT';
    setPayingLabel(`Confirm ${netAmount.toFixed(2)} ${activeToken} in wallet…`);
    try {
      const canSignOnChain = Boolean(
        address && (authMode === 'wallet' || authMode === 'privy') && isContractsDeployed()
      );
      if (canSignOnChain) {
        const onMe = await ensureMeNetwork();
        if (!onMe) {
          throw new Error(
            'Please switch your wallet to ME Network to complete this payment.'
          );
        }
      }
      const walletClient = await getWalletClient();
      if (walletClient && isContractsDeployed() && address) {
        const useEscrow = discountPct > 0;
        const res = await sendP2POnChain({
          walletClient,
          account: address,
          recipient: merchantWallet,
          token: activeToken,
          amount: rawAmount,
          netAmount,
          mode: useEscrow ? 'escrow' : 'direct',
          promoCode: discountPct > 0 ? initialPromo : undefined,
          payerMeId: meIdLabel,
          memo: `${orderId}:${itemName}`,
        });
        const expUrl = explorerTxUrl(res.txHash);
        setPaidTx(res.txHash);
        setPaidChannel(
          useEscrow
            ? `${activeToken} on ME Network (Buyer Protected)`
            : `${activeToken} on ME Network (Instant)`
        );
        setPaidExplorerUrl(expUrl);
        setPaidExplorerLabel('ME Explorer');
        if (discountPct > 0) setPromoClaimedLocal(true);
        addActivity({
          title: matchedMerchant.name,
          subtitle: `${itemName} · Order ${orderId}`,
          amountLabel: `-${netAmount} ${activeToken}`,
          direction: 'out',
          status: 'Settled',
          txHash: res.txHash,
        });
        await recordOrderForMerchant({
          amountUsd: netAmount,
          amountLabel: `${netAmount.toFixed(2)} ${activeToken}`,
          method: activeToken,
          channel: useEscrow ? 'ME Network (Escrow)' : 'ME Network (Direct)',
          txHash: res.txHash,
          explorerUrl: expUrl,
          explorerLabel: 'ME Explorer',
          status: useEscrow ? 'Escrow Protected' : 'Paid',
          payerWallet: address,
        });
      } else {
        const simHash = keccak256(
          stringToHex(`TEKPAY-PAY-${orderId}-${netAmount}-${Date.now()}`)
        );
        await new Promise((r) => setTimeout(r, 450));
        setPaidTx(simHash);
        setPaidChannel(`${activeToken} Sandbox Settlement`);
        if (discountPct > 0) setPromoClaimedLocal(true);
        addActivity({
          title: matchedMerchant.name,
          subtitle: `${itemName} · Order ${orderId}`,
          amountLabel: `-${netAmount} ${activeToken}`,
          direction: 'out',
          status: 'Sandbox Settled',
          txHash: simHash,
        });
        await recordOrderForMerchant({
          amountUsd: netAmount,
          amountLabel: `${netAmount.toFixed(2)} ${activeToken}`,
          method: activeToken,
          channel: 'Sandbox Preview',
          txHash: simHash,
          status: 'Sandbox',
          payerWallet: address,
        });
      }
    } catch (err) {
      setErrorMsg(
        formatWalletError(err, 'Payment could not be completed.')
      );
    } finally {
      setPaying(false);
      setPayingLabel(null);
    }
  }

  // 3. Direct BNB Chain (BEP-20) or TRON (TRC-20) USDT / USDC checkout -> Merchant ME Mainnet wallet
  async function handlePayWithCrossChain() {
    setErrorMsg(null);
    setErrorTxUrl(null);
    if (crossChainBelowMin) {
      setErrorMsg(
        `Minimum order for BNB Chain / TRON is $${MIN_BRIDGE_AMOUNT.toFixed(2)}. Use Naira or ME Wallet for smaller amounts.`
      );
      return;
    }

    setPaying(true);
    try {
      if (crossChain === 'tron') {
        setPayingLabel('Connecting TronLink…');
        const conn = await connectTronLink();
        if (!conn.ok) {
          throw new Error(conn.error);
        }
        setTronAddr(conn.address);
        const res = await executeTronToMeBridgeOnChain({
          token: crossToken,
          amount: rawAmount.toFixed(2),
          destinationInput: merchantWallet,
          onStatus: (s) => setPayingLabel(s),
          onSubmitted: (txHash, explorerUrl) => {
            persistOrderReceipt({
              txHash,
              channel: `${crossToken} on TRON → ME Mainnet`,
              explorerUrl,
              explorerLabel: 'TronScan',
              pending: true,
            });
          },
        });
        const rec: StoredOrderReceipt = {
          txHash: res.txHash,
          channel: `${res.symbol} on TRON → ME Mainnet`,
          explorerUrl: res.explorerUrl,
          explorerLabel: 'TronScan',
          pending: res.status === 'pending',
        };
        persistOrderReceipt(rec);
        setPaidTx(rec.txHash);
        setPaidChannel(rec.channel);
        setPaidExplorerUrl(rec.explorerUrl);
        setPaidExplorerLabel(rec.explorerLabel);
        setPaidPending(Boolean(rec.pending));
        addActivity({
          title: matchedMerchant.name,
          subtitle: `${itemName} · Paid via TRON`,
          amountLabel: `-${res.amountDisplay} ${res.symbol} (Mainnet)`,
          direction: 'out',
          status: 'Deposit Submitted',
          txHash: res.txHash,
          explorerUrl: res.explorerUrl,
          explorerLabel: 'TronScan',
        });
        await recordOrderForMerchant({
          amountUsd: rawAmount,
          amountLabel: `${res.amountDisplay} ${res.symbol} (TRON)`,
          method: 'TRON',
          channel: `TRON TRC-20 (${res.symbol})`,
          txHash: res.txHash,
          explorerUrl: res.explorerUrl,
          explorerLabel: 'TronScan',
          status: res.status === 'pending' ? 'Pending' : 'Paid',
        });
        return;
      }

      // BNB Smart Chain (BEP-20): works with logged-in wallet OR guest MetaMask
      setPayingLabel('Switching wallet to BNB Chain…');
      let bscWalletClient =
        address && (authMode === 'wallet' || authMode === 'privy')
          ? await (async () => {
              const ok = await ensureBscMainnet();
              if (!ok) {
                throw new Error(
                  'Approve switching to BNB Chain (Chain ID 56) to pay.'
                );
              }
              return getBscWalletClient();
            })()
          : null;
      let payerAccount: Address | null =
        bscWalletClient && address ? address : null;

      if (!bscWalletClient) {
        const eth =
          typeof window !== 'undefined'
            ? (
                window as unknown as {
                  ethereum?: {
                    request: (a: {
                      method: string;
                      params?: unknown[];
                    }) => Promise<unknown>;
                  };
                }
              ).ethereum
            : undefined;
        if (!eth) {
          throw new Error(
            'Install MetaMask (or switch to Naira / TRON) to pay from BNB Chain.'
          );
        }
        const accounts = (await eth.request({
          method: 'eth_requestAccounts',
        })) as string[];
        if (!accounts?.[0]) {
          throw new Error('Connect MetaMask to continue.');
        }
        payerAccount = getAddress(accounts[0]);
        const bscHex = `0x${BSC_MAINNET_CHAIN_ID.toString(16)}`;
        try {
          await eth.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: bscHex }],
          });
        } catch (switchErr) {
          const code = (switchErr as { code?: number })?.code;
          const msg = String((switchErr as { message?: string })?.message || '');
          if (code === 4902 || /unrecognized chain|not been added/i.test(msg)) {
            await eth.request({
              method: 'wallet_addEthereumChain',
              params: [
                {
                  chainId: bscHex,
                  chainName: 'BNB Smart Chain',
                  nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
                  rpcUrls: [BSC_MAINNET_RPC_URL],
                  blockExplorerUrls: [BSC_EXPLORER_URL],
                },
              ],
            });
          } else {
            throw switchErr;
          }
        }
        bscWalletClient = createWalletClient({
          account: payerAccount,
          chain: bscMainnetChain,
          transport: custom(eth),
        });
      }

      if (!payerAccount || !bscWalletClient) {
        throw new Error('Could not connect a BNB Chain wallet.');
      }

      const res = await executeBscToMeBridgeOnChain({
        walletClient: bscWalletClient,
        account: payerAccount,
        token: crossToken,
        amount: rawAmount.toFixed(2),
        destinationInput: merchantWallet,
        onStatus: (s) => setPayingLabel(s),
        onSubmitted: (txHash, explorerUrl) => {
          persistOrderReceipt({
            txHash,
            channel: `${crossToken} on BNB Chain → ME Mainnet`,
            explorerUrl,
            explorerLabel: 'BscScan',
            pending: true,
          });
        },
      });
      const rec: StoredOrderReceipt = {
        txHash: res.txHash,
        channel: `${res.symbol} on BNB Chain → ME Mainnet`,
        explorerUrl: res.explorerUrl,
        explorerLabel: 'BscScan',
        pending: res.status === 'pending',
      };
      persistOrderReceipt(rec);
      setPaidTx(rec.txHash);
      setPaidChannel(rec.channel);
      setPaidExplorerUrl(rec.explorerUrl);
      setPaidExplorerLabel(rec.explorerLabel);
      setPaidPending(Boolean(rec.pending));
      addActivity({
        title: matchedMerchant.name,
        subtitle: `${itemName} · Paid via BNB Chain`,
        amountLabel: `-${res.amountDisplay} ${res.symbol} (Mainnet)`,
        direction: 'out',
        status: 'Deposit Submitted',
        txHash: res.txHash,
        explorerUrl: res.explorerUrl,
        explorerLabel: 'BscScan',
      });
      await recordOrderForMerchant({
        amountUsd: rawAmount,
        amountLabel: `${res.amountDisplay} ${res.symbol} (BNB)`,
        method: 'BNB',
        channel: `BNB Chain BEP-20 (${res.symbol})`,
        txHash: res.txHash,
        explorerUrl: res.explorerUrl,
        explorerLabel: 'BscScan',
        status: res.status === 'pending' ? 'Pending' : 'Paid',
        payerWallet: payerAccount,
      });
    } catch (err) {
      if (err instanceof BscBridgeTxError) {
        setErrorMsg(err.message);
        setErrorTxUrl(err.explorerUrl || null);
      } else {
        setErrorMsg(
          formatWalletError(err, 'Payment could not be completed.')
        );
      }
    } finally {
      setPaying(false);
      setPayingLabel(null);
    }
  }

  useEffect(() => {
    if (paidTx) {
      setPaidTimestampIso(new Date().toISOString());
    }
  }, [paidTx]);

  const receiptTokenSymbol: 'MEC' | 'tUSDT' | 'USDT' | 'USDC' =
    method === 'MEC'
      ? 'MEC'
      : method === 'CROSSCHAIN'
        ? crossToken
        : method === 'NGN'
          ? 'USDT'
          : 'tUSDT';
  const discountUsd = Number((rawAmount - netAmount).toFixed(2));

  return (
    <div className="min-h-screen bg-[#f8f9fb] flex flex-col">
      {!isEmbed && <SiteNav />}

      <main
        id="main-content"
        className="mx-auto w-full max-w-[460px] px-4 py-8 sm:py-12 flex-1"
      >
        {paidTx ? (
          <div className="space-y-4">
            <ReceiptCard
              orderId={orderId}
              status={paidPending ? 'Locked' : 'Released'}
              merchantName={matchedMerchant.name}
              merchantWallet={merchantWallet}
              merchantMeId={liveMeId || matchedMerchant.meId || ''}
              merchantVerified={liveVerified}
              payerWallet={
                address || guestEmail.trim() || userEmail || 'Guest checkout'
              }
              tokenSymbol={receiptTokenSymbol}
              grossAmount={rawAmount.toFixed(2)}
              discountApplied={discountUsd > 0 ? discountUsd.toFixed(2) : undefined}
              netAmount={netAmount.toFixed(2)}
              fiatEquivalent={formatFiat(netAmount, currency, fx.rates)}
              channelLabel={paidChannel || itemName}
              txHash={paidTx}
              explorerUrlOverride={paidExplorerUrl || explorerTxUrl(paidTx)}
              explorerLabel={
                paidExplorerLabel === 'Explorer'
                  ? 'View on ME Explorer'
                  : `View on ${paidExplorerLabel}`
              }
              timestampIso={paidTimestampIso}
            />
            {!isEmbed && (
              <div className="no-print text-center">
                <Link
                  href="/app"
                  className="text-xs font-medium text-[#525d6d] hover:text-[#0f172a] transition-colors"
                >
                  ← Back to TekPay
                </Link>
              </div>
            )}
          </div>
        ) : (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
          {/* Header */}
          <div className="px-6 py-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-mono text-[#525d6d]">Order {orderId}</p>
              <h1 className="mt-1 text-lg font-bold tracking-tight text-[#0f172a] leading-snug">
                {itemName}
              </h1>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                paidTx
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-[#f3f5f8] text-[#525d6d]'
              }`}
            >
              {paidTx ? 'Paid' : 'Awaiting payment'}
            </span>
          </div>

          {/* Merchant Payee Summary */}
          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-6 py-4">
            <div className="flex items-center justify-between gap-2">
              {liveVerified ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>ME ID Verified Merchant</span>
                </span>
              ) : (
                <span className="text-xs font-semibold text-[#525d6d]">
                  Paying merchant
                </span>
              )}
              {liveVerified && liveMeId && (
                <span className="font-mono text-[11px] text-[#525d6d]">
                  ME ID #{liveMeId}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-sm font-semibold text-[#0f172a]">
              {matchedMerchant.name}
            </p>
            <p className="mt-0.5 font-mono text-xs text-[#525d6d]">
              {shortMerchantWallet} · ME Network
            </p>
          </div>

          {/* Payment Method Switcher */}
          {!paidTx && (
            <div className="border-t border-[#f1f3f6] px-6 py-4 space-y-4">
              <div>
                <span className="block text-xs font-semibold text-[#525d6d]">
                  Pay with
                </span>
                <div
                  role="group"
                  aria-label="Payment method"
                  className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-[#f3f5f8] p-1"
                >
                  <button
                    type="button"
                    aria-pressed={method === 'NGN'}
                    onClick={() => {
                      if (method !== 'NGN') {
                        setLastCryptoMethod(method);
                      }
                      setMethod('NGN');
                      setErrorMsg(null);
                      setErrorTxUrl(null);
                    }}
                    className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      method === 'NGN'
                        ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                        : 'text-[#525d6d] hover:text-[#0f172a]'
                    }`}
                  >
                    {switchEnabled ? 'Bank & MoMo' : 'Naira (₦)'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={method !== 'NGN'}
                    onClick={() => {
                      if (method === 'NGN') {
                        setMethod(lastCryptoMethod);
                      }
                      setErrorMsg(null);
                      setErrorTxUrl(null);
                    }}
                    className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      method !== 'NGN'
                        ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                        : 'text-[#525d6d] hover:text-[#0f172a]'
                    }`}
                  >
                    Crypto Wallet
                  </button>
                </div>
              </div>

              {method !== 'NGN' && (
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-[#525d6d]">
                    Choose network &amp; token
                  </span>
                  <div className="rounded-xl bg-[#f8f9fb] divide-y divide-[#eaedf2]">
                    {/* Option 0: Any Chain (Mainnet — Base, Arbitrum, Polygon, Ethereum, BNB, TRON) */}
                    <div
                      className={`px-3.5 py-3 flex items-center justify-between gap-3 transition-colors first:rounded-t-xl ${
                        method === 'ANYCHAIN' ? 'bg-white' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMethod('ANYCHAIN');
                          setLastCryptoMethod('ANYCHAIN');
                          setErrorMsg(null);
                          setErrorTxUrl(null);
                        }}
                        className="flex items-start gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                            method === 'ANYCHAIN'
                              ? 'border-[#0d1117]'
                              : 'border-[#cbd5e1]'
                          }`}
                        >
                          {method === 'ANYCHAIN' && (
                            <span className="h-2 w-2 rounded-full bg-[#0d1117]" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-[#0f172a]">
                              Any Chain (QR / Deposit Address)
                            </span>
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Mainnet
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#64748b] truncate">
                            Base, Arbitrum, Polygon, Ethereum, BNB, TRON · USDC or USDT
                          </p>
                        </div>
                      </button>
                    </div>

                    {/* Option 0b: ME Network Mainnet (Self-Custodial ME Wallet) */}
                    {managedMeAddress && (
                      <div
                        className={`px-3.5 py-3 flex items-center justify-between gap-3 transition-colors ${
                          method === 'ME_MAINNET' ? 'bg-white' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setMethod('ME_MAINNET');
                            setLastCryptoMethod('ME_MAINNET');
                            setErrorMsg(null);
                            setErrorTxUrl(null);
                          }}
                          className="flex items-start gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <span
                            aria-hidden="true"
                            className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                              method === 'ME_MAINNET'
                                ? 'border-[#0d1117]'
                                : 'border-[#cbd5e1]'
                            }`}
                          >
                            {method === 'ME_MAINNET' && (
                              <span className="h-2 w-2 rounded-full bg-[#0d1117]" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-[#0f172a]">
                                ME Network
                              </span>
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                Mainnet
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#64748b] truncate">
                              Pay with USDT from your TekPay ME Wallet ({managedMeUsdtBalance} USDT available)
                            </p>
                          </div>
                        </button>
                      </div>
                    )}

                    {/* Option 1: BNB Chain (Mainnet) */}
                    <div
                      className={`px-3.5 py-3 flex items-center justify-between gap-3 transition-colors ${
                        method === 'CROSSCHAIN' && crossChain === 'bsc'
                          ? 'bg-white'
                          : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMethod('CROSSCHAIN');
                          setLastCryptoMethod('CROSSCHAIN');
                          setCrossChain('bsc');
                          setErrorMsg(null);
                          setErrorTxUrl(null);
                        }}
                        className="flex items-start gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                            method === 'CROSSCHAIN' && crossChain === 'bsc'
                              ? 'border-[#0d1117]'
                              : 'border-[#cbd5e1]'
                          }`}
                        >
                          {method === 'CROSSCHAIN' && crossChain === 'bsc' && (
                            <span className="h-2 w-2 rounded-full bg-[#0d1117]" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-[#0f172a]">
                              BNB Chain
                            </span>
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Mainnet
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#64748b] truncate">
                            USDT or USDC (BEP-20)
                          </p>
                        </div>
                      </button>

                      {method === 'CROSSCHAIN' && crossChain === 'bsc' && (
                        <div
                          role="group"
                          aria-label="BNB Chain token"
                          className="inline-grid grid-cols-2 rounded-lg bg-[#eef1f5] p-0.5 shrink-0"
                        >
                          {(['USDT', 'USDC'] as const).map((sym) => (
                            <button
                              key={sym}
                              type="button"
                              aria-pressed={crossToken === sym}
                              onClick={() => {
                                setCrossToken(sym);
                                setErrorMsg(null);
                                setErrorTxUrl(null);
                              }}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                crossToken === sym
                                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                                  : 'text-[#525d6d] hover:text-[#0f172a]'
                              }`}
                            >
                              {sym}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Option 2: TRON (Mainnet) */}
                    <div
                      className={`px-3.5 py-3 flex items-center justify-between gap-3 transition-colors ${
                        method === 'CROSSCHAIN' && crossChain === 'tron'
                          ? 'bg-white'
                          : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMethod('CROSSCHAIN');
                          setLastCryptoMethod('CROSSCHAIN');
                          setCrossChain('tron');
                          setErrorMsg(null);
                          setErrorTxUrl(null);
                        }}
                        className="flex items-start gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                            method === 'CROSSCHAIN' && crossChain === 'tron'
                              ? 'border-[#0d1117]'
                              : 'border-[#cbd5e1]'
                          }`}
                        >
                          {method === 'CROSSCHAIN' && crossChain === 'tron' && (
                            <span className="h-2 w-2 rounded-full bg-[#0d1117]" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-[#0f172a]">
                              TRON
                            </span>
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Mainnet
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#64748b] truncate">
                            USDT or USDC (TRC-20)
                          </p>
                        </div>
                      </button>

                      {method === 'CROSSCHAIN' && crossChain === 'tron' && (
                        <div
                          role="group"
                          aria-label="TRON token"
                          className="inline-grid grid-cols-2 rounded-lg bg-[#eef1f5] p-0.5 shrink-0"
                        >
                          {(['USDT', 'USDC'] as const).map((sym) => (
                            <button
                              key={sym}
                              type="button"
                              aria-pressed={crossToken === sym}
                              onClick={() => {
                                setCrossToken(sym);
                                setErrorMsg(null);
                                setErrorTxUrl(null);
                              }}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                crossToken === sym
                                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                                  : 'text-[#525d6d] hover:text-[#0f172a]'
                              }`}
                            >
                              {sym}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Option 3: ME Wallet (Testnet) */}
                    <div
                      className={`px-3.5 py-3 flex items-center justify-between gap-3 transition-colors last:rounded-b-xl ${
                        method === 'tUSDT' || method === 'MEC'
                          ? 'bg-white'
                          : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const nextMeToken =
                            method === 'MEC' ? 'MEC' : 'tUSDT';
                          setMethod(nextMeToken);
                          setLastCryptoMethod(nextMeToken);
                          setErrorMsg(null);
                          setErrorTxUrl(null);
                        }}
                        className="flex items-start gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                            method === 'tUSDT' || method === 'MEC'
                              ? 'border-[#0d1117]'
                              : 'border-[#cbd5e1]'
                          }`}
                        >
                          {(method === 'tUSDT' || method === 'MEC') && (
                            <span className="h-2 w-2 rounded-full bg-[#0d1117]" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-[#0f172a]">
                              ME Wallet
                            </span>
                            <span className="rounded bg-[#eef1f5] px-1.5 py-0.5 text-[10px] font-semibold text-[#525d6d]">
                              Testnet
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#64748b] truncate">
                            tUSDT or MEC · Direct ME Network
                          </p>
                        </div>
                      </button>

                      {(method === 'tUSDT' || method === 'MEC') && (
                        <div
                          role="group"
                          aria-label="ME Wallet token"
                          className="inline-grid grid-cols-2 rounded-lg bg-[#eef1f5] p-0.5 shrink-0"
                        >
                          {(['tUSDT', 'MEC'] as const).map((sym) => (
                            <button
                              key={sym}
                              type="button"
                              aria-pressed={method === sym}
                              onClick={() => {
                                setMethod(sym);
                                setLastCryptoMethod(sym);
                                setErrorMsg(null);
                                setErrorTxUrl(null);
                              }}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                method === sym
                                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                                  : 'text-[#525d6d] hover:text-[#0f172a]'
                              }`}
                            >
                              {sym}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {method === 'NGN' && !switchSession && (
                <div className="space-y-3">
                  {switchEnabled && (
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="checkout-country-select"
                          className="text-xs font-semibold text-[#525d6d]"
                        >
                          Country
                        </label>
                        {fiatCountry === 'NG' && (
                          <div
                            role="group"
                            aria-label="Nigeria checkout mode"
                            className="inline-grid grid-cols-2 rounded-md bg-[#eef1f5] p-0.5 text-[11px]"
                          >
                            <button
                              type="button"
                              aria-pressed={fiatMode === 'live'}
                              onClick={() => {
                                setFiatMode('live');
                                setErrorMsg(null);
                              }}
                              className={`rounded px-2 py-0.5 font-semibold cursor-pointer ${
                                fiatMode === 'live'
                                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                                  : 'text-[#525d6d]'
                              }`}
                            >
                              Live
                            </button>
                            <button
                              type="button"
                              aria-pressed={fiatMode === 'testnet'}
                              onClick={() => {
                                setFiatMode('testnet');
                                setErrorMsg(null);
                              }}
                              className={`rounded px-2 py-0.5 font-semibold cursor-pointer ${
                                fiatMode === 'testnet'
                                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                                  : 'text-[#525d6d]'
                              }`}
                            >
                              Testnet
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="mt-1.5">
                        <SwitchCountryPicker
                          id="checkout-country-select"
                          value={fiatCountry}
                          onChange={(nextCode) => {
                            setFiatCountry(nextCode);
                            setMomoPhone('');
                            setErrorMsg(null);
                          }}
                          compact
                        />
                      </div>

                      {useLiveSwitchFiat && fiatCountryCfg.channel === 'MOBILEMONEY' && (
                        <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label
                              htmlFor="checkout-momo-network"
                              className="block text-[11px] font-semibold text-[#525d6d] mb-1"
                            >
                              Mobile Money network
                            </label>
                            <select
                              id="checkout-momo-network"
                              value={momoNetwork}
                              onChange={(e) => {
                                setMomoNetwork(e.target.value);
                                setErrorMsg(null);
                              }}
                              className="w-full h-[38px] rounded-xl border border-[#e2e8f0] bg-white px-2.5 text-xs font-medium text-[#0f172a] focus:border-[#0d1117] focus:outline-none"
                            >
                              {momoProviders.map((p) => (
                                <option key={p.code} value={p.code}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor="checkout-momo-phone"
                              className="block text-[11px] font-semibold text-[#525d6d] mb-1"
                            >
                              Phone number
                            </label>
                            <input
                              id="checkout-momo-phone"
                              type="tel"
                              inputMode="tel"
                              value={momoPhone}
                              onChange={(e) => {
                                setMomoPhone(e.target.value);
                                setErrorMsg(null);
                              }}
                              placeholder={fiatCountryCfg.phonePlaceholder}
                              className="w-full h-[38px] rounded-xl border border-[#e2e8f0] bg-white px-3 text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#0d1117] focus:outline-none"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="guest-receipt-email"
                      className="block text-xs font-semibold text-[#525d6d]"
                    >
                      {useLiveSwitchFiat ? 'Your name or email' : 'Receipt email'}{' '}
                      <span className="font-normal text-[#94a3b8]">
                        (optional — no account needed)
                      </span>
                    </label>
                    <input
                      id="guest-receipt-email"
                      type="text"
                      value={guestEmail}
                      onChange={(e) => setGuestEmail(e.target.value)}
                      placeholder={
                        useLiveSwitchFiat
                          ? 'Your name or email'
                          : userEmail || 'you@example.com'
                      }
                      className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {isMeWalletMethod && initialPromo && (
                <label className="flex items-center justify-between gap-3 pt-3 border-t border-[#f1f3f6] cursor-pointer">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Tag className="h-4 w-4 text-[#0f4c81] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0f172a] truncate">
                        {initialPromo} (-15%)
                      </p>
                      <p className="text-[11px] text-[#525d6d]">
                        1-per-ME-ID welcome discount
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={applyPromo}
                    onChange={(e) => setApplyPromo(e.target.checked)}
                    className="h-4 w-4 accent-[#0d1117] cursor-pointer"
                  />
                </label>
              )}
            </div>
          )}

          {/* Price Breakdown */}
          <div className="border-t border-[#f1f3f6] px-6 py-3.5 space-y-2 text-xs">
            {discountPct > 0 && (
              <>
                <div className="flex items-center justify-between text-[#525d6d]">
                  <span>Subtotal</span>
                  <span className="font-sans font-medium text-[#0f172a] tabular-nums">
                    {method === 'NGN'
                      ? useLiveSwitchFiat
                        ? switchQuoteLoading
                          ? 'Calculating…'
                          : switchQuote
                            ? formatSwitchCurrency(
                                switchQuote.sourceAmount,
                                fiatCountryCfg
                              )
                            : `$${rawAmount.toFixed(2)}`
                        : `₦${amountNgn.toLocaleString('en-US')}`
                      : method === 'CROSSCHAIN'
                        ? `${rawAmount.toFixed(2)} ${crossToken}`
                        : `${rawAmount.toFixed(2)} ${method}`}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#0f4c81]">
                  <span>ME ID promo ({initialPromo})</span>
                  <span className="font-sans font-medium tabular-nums">
                    -{(rawAmount - netAmount).toFixed(2)} {method}
                  </span>
                </div>
              </>
            )}
            <div
              className={`flex items-baseline justify-between gap-3 ${
                discountPct > 0 ? 'pt-2.5 border-t border-[#f1f3f6]' : ''
              }`}
            >
              <span className="text-sm font-semibold text-[#0f172a] whitespace-nowrap shrink-0">
                Total to pay
              </span>
              <div className="text-right">
                {method === 'NGN' ? (
                  useLiveSwitchFiat ? (
                    <>
                      <p className="text-lg font-bold font-sans text-[#0f172a] tabular-nums">
                        {switchSession
                          ? formatSwitchCurrency(
                              switchSession.sourceAmount,
                              getSwitchCountry(switchSession.country)
                            )
                          : switchQuoteLoading
                            ? 'Fetching rate…'
                            : switchQuote
                              ? formatSwitchCurrency(
                                  switchQuote.sourceAmount,
                                  fiatCountryCfg
                                )
                              : '—'}
                      </p>
                      <p className="text-xs text-[#525d6d] tabular-nums">
                        Exact ${rawAmount.toFixed(2)} USDT · {fiatCountryCfg.name} {fiatCountryCfg.channelLabel}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-lg font-bold font-sans text-[#0f172a] tabular-nums">
                        ₦{amountNgn.toLocaleString('en-US')}
                      </p>
                      <p className="text-xs text-[#525d6d] tabular-nums">
                        ≈ ${rawAmount.toFixed(2)} · Settles on ME Network
                      </p>
                    </>
                  )
                ) : method === 'ANYCHAIN' || method === 'ME_MAINNET' ? (
                  <>
                    <p className="text-lg font-bold font-sans text-[#0f172a] tabular-nums">
                      {rawAmount.toFixed(2)} USDT
                    </p>
                    <p className="text-xs text-[#525d6d] tabular-nums">
                      {method === 'ANYCHAIN'
                        ? 'Any Chain · Mainnet'
                        : 'ME Network · Mainnet'}
                    </p>
                  </>
                ) : method === 'CROSSCHAIN' ? (
                  <>
                    <p className="text-lg font-bold font-sans text-[#0f172a] tabular-nums">
                      {rawAmount.toFixed(2)} {crossToken}
                    </p>
                    <p className="text-xs text-[#525d6d] tabular-nums">
                      {crossChain === 'tron' ? 'TRON (TRC-20)' : 'BNB Chain (BEP-20)'} · Mainnet
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-lg font-bold font-sans text-[#0f172a] tabular-nums">
                      {netAmount.toFixed(2)} {method}
                    </p>
                    <p className="text-xs text-[#525d6d] tabular-nums">
                      ≈ {formatFiat(netAmount, currency, fx.rates)}
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="px-6 pb-2">
              <div
                role="alert"
                className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-xs text-[#991b1b] flex items-start justify-between gap-2"
              >
                <div className="space-y-1">
                  <p>{errorMsg}</p>
                  {errorTxUrl && (
                    <a
                      href={errorTxUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
                    >
                      <span>View transaction</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setErrorTxUrl(null);
                  }}
                  aria-label="Dismiss error"
                  className="shrink-0 inline-flex h-5 w-5 items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Action or Receipt */}
          <div className="border-t border-[#f1f3f6] px-6 py-5">
            {!paidTx ? (
              method === 'NGN' ? (
                switchSession ? (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0f172a]">
                        Complete {getSwitchCountry(switchSession.country).name} payment
                      </span>
                      {(switchSession.switchStatus === 'waiting' ||
                        switchSession.switchStatus === 'failed' ||
                        switchSession.switchStatus === 'expired') &&
                        switchSession.bridgeStatus !== 'bridging' &&
                        switchSession.bridgeStatus !== 'submitted' &&
                        switchSession.bridgeStatus !== 'bridged' && (
                          <button
                            type="button"
                            onClick={() => {
                              setSwitchSession(null);
                              persistSwitchSession(null);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#525d6d] hover:border-[#fecaca] hover:bg-[#fef2f2] hover:text-[#991b1b] transition-colors cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                            <span>Cancel</span>
                          </button>
                        )}
                    </div>

                    {switchSession.paymentUrl && (
                      <a
                        href={switchSession.paymentUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors"
                      >
                        <span>
                          Open {getSwitchCountry(switchSession.country).channelLabel} Checkout
                        </span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}

                    <div className="rounded-xl bg-[#f8f9fb] divide-y divide-[#e8ecf2]">
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-[#525d6d]">Amount</span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-sans font-bold text-[#0f172a] tabular-nums">
                            {formatSwitchCurrency(
                              switchSession.sourceAmount,
                              getSwitchCountry(switchSession.country)
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void copyCheckoutField(
                                'amt',
                                String(switchSession.sourceAmount)
                              )
                            }
                            className="rounded-md border border-[#e2e8f0] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0f172a] cursor-pointer"
                          >
                            {copiedField === 'amt' ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      </div>
                      {switchSession.bankName && (
                        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                          <span className="text-[#525d6d]">
                            {switchSession.channel === 'MOBILEMONEY'
                              ? 'Provider'
                              : 'Bank'}
                          </span>
                          <span className="font-semibold text-[#0f172a] text-right">
                            {switchSession.bankName}
                          </span>
                        </div>
                      )}
                      {switchSession.accountNumber && (
                        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                          <span className="text-[#525d6d]">
                            {switchSession.channel === 'MOBILEMONEY'
                              ? 'Paybill / Number'
                              : 'Account'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-[#0f172a]">
                              {switchSession.accountNumber}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                void copyCheckoutField(
                                  'acct',
                                  switchSession.accountNumber
                                )
                              }
                              className="rounded-md border border-[#e2e8f0] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0f172a] cursor-pointer"
                            >
                              {copiedField === 'acct' ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        </div>
                      )}
                      {switchSession.accountName && (
                        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                          <span className="text-[#525d6d]">Name</span>
                          <span className="font-semibold text-[#0f172a] text-right">
                            {switchSession.accountName}
                          </span>
                        </div>
                      )}
                      {switchSession.note.length > 0 && (
                        <div className="px-3.5 py-2.5 space-y-1">
                          <span className="block text-[#525d6d]">Steps</span>
                          {switchSession.note.map((n, i) => (
                            <p key={i} className="text-[#0f172a]">
                              {n}
                            </p>
                          ))}
                        </div>
                      )}
                      {switchSession.switchStatus === 'waiting' &&
                        switchSession.bridgeStatus !== 'bridging' &&
                        switchSession.bridgeStatus !== 'submitted' &&
                        switchSession.bridgeStatus !== 'bridged' &&
                        switchSession.expiresAt && (
                          <SwitchExpiryCountdown
                            expiresAt={switchSession.expiresAt}
                            compact
                            onExpired={() => {
                              persistSwitchSession(null);
                              setSwitchSession((prev) =>
                                prev && prev.switchStatus === 'waiting'
                                  ? { ...prev, switchStatus: 'expired' }
                                  : prev
                              );
                              void pollSwitchCheckout(switchSession.reference);
                            }}
                          />
                        )}
                    </div>

                    {switchSession.switchStatus === 'expired' ||
                    switchSession.switchStatus === 'failed' ||
                    (switchSession.switchStatus === 'waiting' &&
                      isPastExpiry(switchSession.expiresAt)) ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-[#991b1b]">
                        <span className="font-medium">
                          {switchSession.switchStatus === 'failed'
                            ? 'Payment could not be completed.'
                            : 'Payment window expired — do not transfer to this account.'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSwitchSession(null);
                            persistSwitchSession(null);
                          }}
                          className="rounded-lg bg-[#0d1117] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1f2937] cursor-pointer"
                        >
                          Start again
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f3f5f8] px-3.5 py-2.5 text-[#334155]">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0f4c81] shrink-0" />
                          <span>
                            {switchSession.bridgeStatus === 'submitted' ||
                            switchSession.switchStatus === 'completed'
                              ? 'Payment received — settling to merchant…'
                              : switchSession.switchStatus === 'processing'
                                ? 'Payment detected…'
                                : 'Waiting for your transfer…'}
                          </span>
                        </span>
                        <button
                          type="button"
                          disabled={switchPolling}
                          onClick={() =>
                            void pollSwitchCheckout(switchSession.reference)
                          }
                          className={
                            switchSession.switchStatus === 'waiting'
                              ? 'inline-flex items-center gap-1.5 rounded-lg bg-[#0d1117] px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer'
                              : 'inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline cursor-pointer'
                          }
                        >
                          {switchPolling && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          <span>
                            {switchPolling
                              ? 'Checking…'
                              : switchSession.switchStatus === 'waiting'
                                ? 'I have sent it'
                                : 'Refresh'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : useLiveSwitchFiat ? (
                  <div className="space-y-2.5">
                    {switchQuoteError && (
                      <p className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2 text-xs text-[#991b1b]">
                        {switchQuoteError}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={paying || switchQuoteLoading || !switchQuote}
                      onClick={() => void handlePayWithSwitchFiat()}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
                    >
                      {paying ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CreditCard className="h-4 w-4" />
                      )}
                      <span>
                        {paying
                          ? payingLabel || 'Preparing…'
                          : switchQuote
                            ? `Pay ${formatSwitchCurrency(switchQuote.sourceAmount, fiatCountryCfg)}`
                            : `Pay via ${fiatCountryCfg.channelLabel}`}
                      </span>
                    </button>
                    <p className="text-center text-[11.5px] text-[#64748b]">
                      Live {fiatCountryCfg.name} {fiatCountryCfg.channelLabel} ({fiatCountryCfg.providers}) · No TekPay login required.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={paying}
                      onClick={() => void handlePayWithNaira()}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {paying ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CreditCard className="h-4 w-4" />
                      )}
                      <span>
                        {paying
                          ? payingLabel || 'Processing…'
                          : `Pay ₦${amountNgn.toLocaleString('en-US')}`}
                      </span>
                    </button>
                    <p className="text-center text-[11.5px] text-[#64748b]">
                      Pay by Card, Bank Transfer, USSD, or OPay · No TekPay login required.
                    </p>
                  </div>
                )
              ) : method === 'ANYCHAIN' ? (
                <MultichainDepositView
                  lockedAmountUsd={rawAmount}
                  lockedDestination={
                    hexToMeBech32(matchedMerchant.wallet) || matchedMerchant.wallet
                  }
                  onSettled={({ txHash, chain, token }) => {
                    setPaidTx(txHash);
                    setPaidChannel(`${chain} (${token}) → ME Mainnet`);
                    setPaidExplorerUrl(explorerTxUrl(txHash, 'mainnet'));
                    setPaidExplorerLabel('ME Explorer');
                    setPaidPending(false);
                    setPaidTimestampIso(new Date().toISOString());
                  }}
                />
              ) : method === 'ME_MAINNET' ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={paying || (Number(managedMeUsdtBalance) || 0) < rawAmount}
                    onClick={async () => {
                      setErrorMsg(null);
                      setPaying(true);
                      setPayingLabel('Signing ME Network payment…');
                      try {
                        const browserWallet = await getBrowserMeWallet();
                        if (!browserWallet) {
                          throw new Error('Sign in to pay from your TekPay ME Wallet.');
                        }
                        const destMe = hexToMeBech32(matchedMerchant.wallet);
                        if (!destMe) throw new Error('Invalid merchant ME address.');
                        const prepRes = await fetch('/api/me/tx/prepare', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            senderMeAddress: browserWallet.meAddress,
                            kind: 'send',
                            sponsorGas: true,
                          }),
                        });
                        const prep = await prepRes.json();
                        if (!prepRes.ok || !prep.ok) {
                          throw new Error(prep.error || 'Could not prepare ME Network payment.');
                        }
                        const txBytesBase64 = await signBrowserMsgBankSend({
                          wallet: browserWallet,
                          toMeAddress: destMe,
                          denom: 'uusdt',
                          amountUnits: String(Math.round(rawAmount * 1e6)),
                          accountNumber: BigInt(prep.accountNumber),
                          sequence: BigInt(prep.sequence),
                          memo: `TekPay Order ${orderId.slice(0, 12)}`,
                        });
                        const bcRes = await fetch('/api/me/tx/broadcast', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ txBytesBase64 }),
                        });
                        const bc = await bcRes.json();
                        if (!bcRes.ok || !bc.ok || !bc.txHash) {
                          throw new Error(bc.error || 'ME Network payment failed.');
                        }
                        setPaidTx(bc.txHash);
                        setPaidChannel('ME Network Mainnet (USDT)');
                        setPaidExplorerUrl(explorerTxUrl(bc.txHash, 'mainnet'));
                        setPaidExplorerLabel('ME Explorer');
                        setPaidPending(false);
                        setPaidTimestampIso(new Date().toISOString());
                        void refreshBalances();
                      } catch (err) {
                        setErrorMsg(
                          err instanceof Error ? err.message : 'ME Network payment failed.'
                        );
                      } finally {
                        setPaying(false);
                        setPayingLabel(null);
                      }
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
                  >
                    {paying ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" />
                    )}
                    <span>
                      {paying
                        ? payingLabel || 'Processing payment…'
                        : `Pay ${rawAmount.toFixed(2)} USDT`}
                    </span>
                  </button>
                  <p className="text-center text-[11.5px] text-[#64748b]">
                    {(Number(managedMeUsdtBalance) || 0) < rawAmount
                      ? `Available: ${managedMeUsdtBalance} USDT (need ${rawAmount.toFixed(2)} USDT). Use Any Chain or Bank & MoMo instead.`
                      : `Direct ME Network Mainnet USDT transfer to ${matchedMerchant.name}.`}
                  </p>
                </div>
              ) : method === 'CROSSCHAIN' ? (
                <div className="space-y-2.5">
                  {crossChain === 'tron' && !tronInstalled && !tronAddr ? (
                    <a
                      href="https://www.tronlink.org/"
                      target="_blank"
                      rel="noreferrer"
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] transition-colors"
                    >
                      <span>Install TronLink to pay</span>
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={paying || crossChainBelowMin}
                      onClick={() => void handlePayWithCrossChain()}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
                    >
                      {paying ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Wallet className="h-4 w-4" />
                      )}
                      <span>
                        {paying
                          ? payingLabel || 'Processing…'
                          : `Pay ${rawAmount.toFixed(2)} ${crossToken} · ${crossChain === 'tron' ? 'TRON' : 'BNB Chain'}`}
                      </span>
                    </button>
                  )}
                  <p className="text-center text-[11.5px] text-[#64748b]">
                    {crossChainBelowMin
                      ? `Minimum for BNB / TRON is $${MIN_BRIDGE_AMOUNT.toFixed(2)}. Use Naira or ME Wallet for smaller orders.`
                      : `Real mainnet ${crossToken} · Settles straight to ${matchedMerchant.name} on ME Mainnet (~1–2 min).`}
                  </p>
                </div>
              ) : address ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={paying}
                    onClick={() => void handlePayWithWallet()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {paying ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" />
                    )}
                    <span>
                      {paying
                        ? payingLabel || 'Processing payment…'
                        : `Pay ${netAmount.toFixed(2)} ${method}`}
                    </span>
                  </button>
                  <p className="text-center text-[11.5px] text-[#64748b]">
                    {discountPct > 0
                      ? 'Includes 1-per-ME-ID promo & buyer protection (60-min escrow).'
                      : `Settles directly to ${matchedMerchant.name} on ME Network.`}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (inIframe) {
                        openTopLevelSignIn();
                      } else if (privyConfigured) {
                        connectWithPrivy();
                      } else {
                        void connectInjectedWallet();
                      }
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>Connect wallet to pay with {method}</span>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (inIframe) {
                          openTopLevelSignIn();
                        } else {
                          void connectInjectedWallet();
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                    >
                      <Wallet className="h-3.5 w-3.5 text-[#525d6d]" />
                      <span>MetaMask</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMethod('NGN')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3 py-2 text-xs font-semibold text-[#0f4c81] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      <span>{switchEnabled ? 'Bank / MoMo' : 'Pay with Naira'}</span>
                    </button>
                  </div>
                  <p className="text-center text-[11px] text-[#64748b]">
                    No crypto wallet? Tap{' '}
                    <button
                      type="button"
                      onClick={() => setMethod('NGN')}
                      className="font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                    >
                      {switchEnabled ? 'Bank / MoMo' : 'Pay with Naira'}
                    </button>{' '}
                    to check out as a guest.
                  </p>
                </div>
              )
            ) : null}
          </div>

          {!isEmbed && (
            <div className="no-print border-t border-[#f1f3f6] rounded-b-2xl px-6 py-3.5 bg-[#fafbfc] text-center">
              <Link
                href="/app"
                className="text-xs font-medium text-[#525d6d] hover:text-[#0f172a] transition-colors"
              >
                ← Back to TekPay
              </Link>
            </div>
          )}
        </section>
        )}
      </main>
    </div>
  );
}
