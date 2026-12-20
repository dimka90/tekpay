'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  AtSign,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Plus,
  Repeat,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { Address } from 'viem';
import { useTekPayWallet } from '@/components/wallet-provider';
import {
  ReceiptModal,
  type ReceiptModalData,
} from '@/components/receipt-modal';
import { formatFiat } from '@/lib/fx';
import {
  explorerAddressUrl,
  explorerTxUrl,
  KNOWN_SPOOFED_WALLET,
  TEKPAY_USD_ABI,
  TEKPAY_USD_ADDRESS,
  VERIFIED_MERCHANTS,
} from '@/lib/me-network';
import {
  executeBscToMeBridgeOnChain,
  MIN_BRIDGE_AMOUNT,
} from '@/lib/me-bridge';
import {
  sendMeMainnetMecOnChain,
  sendP2POnChain,
  type P2PExecutionMode,
} from '@/lib/onchain-p2p';
import {
  findLocalContact,
  loadLocalContacts,
  saveLocalContact,
} from '@/lib/local-contacts';
import { formatWalletError } from '@/lib/wallet-errors';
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

interface DidLookupResult {
  query?: string;
  verified: boolean;
  verifiedNetwork?: 'mainnet' | 'testnet' | 'registry' | null;
  source: string;
  profile: {
    displayName: string;
    handle?: string | null;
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
    email,
    authMode,
    meIdLabel,
    mecBalance,
    tUsdtBalance,
    mainnetUsdtBalance,
    mainnetUsdcBalance,
    mainnetMecBalance,
    currency,
    fx,
    connectWithPrivy,
    ensureMeNetwork,
    ensureMeMainnet,
    ensureBscMainnet,
    getWalletClient,
    getMeMainnetWalletClient,
    getBscWalletClient,
    refreshBalances,
    addActivity,
  } = useTekPayWallet();

  const [payNetwork, setPayNetwork] = useState<'live' | 'testnet'>('live');
  const [liveToken, setLiveToken] = useState<'MEC' | 'USDT' | 'USDC'>('MEC');
  const [subTab, setSubTab] = useState<'send' | 'split' | 'subs'>('send');

  // Inline Testnet Faucet state (dismissible & auto-cleared on tab switch)
  const [faucetBusy, setFaucetBusy] = useState(false);
  const [faucetNotice, setFaucetNotice] = useState<{
    tone: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  // User's own TekPay @handle state
  const [myHandle, setMyHandle] = useState<string | null>(null);
  const [myHandleVerified, setMyHandleVerified] = useState(false);
  const [claimPanelOpen, setClaimPanelOpen] = useState(false);
  const [claimHandleInput, setClaimHandleInput] = useState('');
  const [claimMeIdInput, setClaimMeIdInput] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimErr, setClaimErr] = useState<string | null>(null);
  const [claimJustSaved, setClaimJustSaved] = useState(false);
  const [claimSavedNote, setClaimSavedNote] = useState<string | null>(null);
  const [copiedHandle, setCopiedHandle] = useState(false);

  // Send & Escrow Checkout state (starts clean — never pre-filled)
  const [payeeQuery, setPayeeQuery] = useState<string>('');
  const [didResult, setDidResult] = useState<DidLookupResult | null>(null);
  const [searchMatches, setSearchMatches] = useState<
    Array<{
      handle: string;
      displayName: string;
      wallet: string | null;
      verified: boolean;
      source: 'contact' | 'directory';
    }>
  >([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const lookupSeqRef = useRef(0);
  const [lookingUp, setLookingUp] = useState(false);
  const [sendMode, setSendMode] = useState<P2PExecutionMode>('direct');
  const [trustUnverified, setTrustUnverified] = useState(false);
  const [amount, setAmount] = useState('10');
  const [token, setToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [usePromo, setUsePromo] = useState(true);
  const [promoClaimed, setPromoClaimed] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [sendStep, setSendStep] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);
  const [lastTxNetwork, setLastTxNetwork] = useState<'mainnet' | 'testnet'>('mainnet');
  const [lastTxExplorerUrl, setLastTxExplorerUrl] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<ReceiptModalData | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);

  // Save untagged recipient as @handle after sending
  const [postSendAlias, setPostSendAlias] = useState('');
  const [postSendSaving, setPostSendSaving] = useState(false);
  const [postSendSavedTag, setPostSendSavedTag] = useState<string | null>(null);
  const [postSendErr, setPostSendErr] = useState<string | null>(null);

  // Split-Bill state (dynamic friends, shareable pay links, live on-chain share settlement)
  const [splitTotal, setSplitTotal] = useState('90');
  const [splitRecipientWallet, setSplitRecipientWallet] = useState<string>(
    VERIFIED_MERCHANTS[0].wallet
  );
  const [splitRecipientLabel, setSplitRecipientLabel] = useState<string>(
    VERIFIED_MERCHANTS[0].name
  );
  const [splitMembers, setSplitMembers] = useState<
    Array<{ id: string; name: string; share: number; paid: boolean; isSelf?: boolean }>
  >([
    { id: 'me', name: 'You', share: 30, paid: false, isSelf: true },
    { id: 'f-1', name: '@shaaibu', share: 30, paid: false },
    { id: 'f-2', name: '@amina', share: 30, paid: false },
  ]);
  const [newFriendInput, setNewFriendInput] = useState('');
  const [splitAddError, setSplitAddError] = useState<string | null>(null);
  const [splitPayBusyId, setSplitPayBusyId] = useState<string | null>(null);
  const [splitPayError, setSplitPayError] = useState<string | null>(null);
  const [copiedSplitId, setCopiedSplitId] = useState<string | null>(null);

  // Real On-Chain Capped Recurring Payments state
  const [schedules, setSchedules] = useState<RecurringSchedule[]>([]);
  const [newSubOpen, setNewSubOpen] = useState(false);
  const [newSubQuery, setNewSubQuery] = useState('');
  const [newSubLabel, setNewSubLabel] = useState('Monthly plan');
  const [newSubAmount, setNewSubAmount] = useState('15');
  const [newSubCap, setNewSubCap] = useState('20');
  const [newSubToken, setNewSubToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [newSubFreq, setNewSubFreq] = useState<RecurringFrequency>('monthly');
  const [subBusyId, setSubBusyId] = useState<string | null>(null);
  const [subStep, setSubStep] = useState<string | null>(null);
  const [subError, setSubError] = useState<string | null>(null);

  // Support deep-linking straight to the focused Claim @tag view (?tab=pay&claim=tag)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('claim') === 'tag') {
      setClaimPanelOpen(true);
    }
  }, []);

  // Load user's @handle & recurring schedules when wallet changes
  useEffect(() => {
    setSchedules(loadRecurringSchedules(address));
    if (!address) {
      setMyHandle(null);
      setMyHandleVerified(false);
      return;
    }
    let alive = true;
    fetch(`/api/handles?wallet=${encodeURIComponent(address)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        if (data?.found && data.record?.handle) {
          setMyHandle(data.record.handle);
          setMyHandleVerified(Boolean(data.record.verified));
        } else {
          setMyHandle(null);
          setMyHandleVerified(false);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [address]);

  function updateSchedules(
    updater: RecurringSchedule[] | ((prev: RecurringSchedule[]) => RecurringSchedule[])
  ) {
    setSchedules((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveRecurringSchedules(address, next);
      return next;
    });
  }

  function openClaimView() {
    setClaimErr(null);
    setClaimJustSaved(false);
    setClaimSavedNote(null);
    setFaucetNotice(null);
    setClaimHandleInput(myHandle || '');
    setClaimPanelOpen(true);
  }

  function closeClaimView() {
    setClaimErr(null);
    setClaimJustSaved(false);
    setClaimSavedNote(null);
    setClaimPanelOpen(false);
  }

  async function claimMyHandle() {
    setClaimErr(null);
    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }
    const clean = claimHandleInput.trim().replace(/^@+/, '').toLowerCase();
    if (!clean) {
      setClaimErr('Enter a @tag like dimka or ada.');
      return;
    }
    setClaimBusy(true);
    try {
      const meVal = claimMeIdInput.trim();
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
        throw new Error(data.error || 'Could not reserve @tag.');
      }
      setMyHandle(data.record.handle);
      setMyHandleVerified(Boolean(data.record.verified));
      setClaimSavedNote(
        typeof data.verificationNote === 'string' ? data.verificationNote : null
      );
      setClaimJustSaved(true);
      setClaimHandleInput('');
      setClaimMeIdInput('');
    } catch (err) {
      setClaimErr(err instanceof Error ? err.message : 'Unable to reserve @tag.');
    } finally {
      setClaimBusy(false);
    }
  }

  async function copyMyHandle() {
    if (!myHandle) return;
    try {
      await navigator.clipboard.writeText(`@${myHandle}`);
      setCopiedHandle(true);
      setTimeout(() => setCopiedHandle(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  }

  // Close live recipient search dropdown on outside click
  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      if (
        searchWrapRef.current &&
        !searchWrapRef.current.contains(e.target as Node)
      ) {
        setSearchOpen(false);
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  // Live search-as-you-type autocomplete across private contacts & TekPay @tag directory
  useEffect(() => {
    const raw = payeeQuery.trim();
    const clean = raw.replace(/^@+/, '').toLowerCase();

    // Hide autocomplete once recipient is verified or if pasting a raw 0x/me1 address
    if (
      !raw ||
      didResult ||
      raw.toLowerCase().startsWith('0x') ||
      raw.toLowerCase().startsWith('me1') ||
      /^\d{6,}$/.test(raw)
    ) {
      setSearchMatches([]);
      setSearchOpen(false);
      return;
    }

    // Immediate match against user's own private saved contacts (even on 1 char)
    const localHits = loadLocalContacts(address)
      .filter(
        (c) =>
          !clean ||
          c.alias.includes(clean) ||
          c.displayName.toLowerCase().includes(clean)
      )
      .slice(0, 4)
      .map((c) => ({
        handle: c.alias,
        displayName: c.displayName,
        wallet: c.wallet,
        verified: Boolean(c.meId),
        source: 'contact' as const,
      }));

    if (clean.length < 2) {
      setSearchMatches(localHits);
      setSearchOpen(localHits.length > 0);
      return;
    }

    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/handles?search=${encodeURIComponent(clean)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (!alive) return;
        const dirHits = Array.isArray(data?.results)
          ? (data.results as Array<{
              handle: string;
              displayName: string;
              wallet: string | null;
              verified: boolean;
            }>).map((r) => ({
              handle: r.handle,
              displayName: r.displayName,
              wallet: r.wallet,
              verified: Boolean(r.verified),
              source: 'directory' as const,
            }))
          : [];

        const seen = new Set<string>();
        const merged = [...localHits, ...dirHits]
          .filter((item) => {
            const key = item.handle.toLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .slice(0, 6);

        setSearchMatches(merged);
        setSearchOpen(merged.length > 0);
      } catch {
        if (!alive) return;
        setSearchMatches(localHits);
        setSearchOpen(localHits.length > 0);
      }
    }, 150);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [payeeQuery, didResult, address]);

  // Auto-dismiss transient faucet cancellation/info notices after 6 seconds
  useEffect(() => {
    if (!faucetNotice || faucetNotice.tone === 'success') return;
    const timer = setTimeout(() => setFaucetNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [faucetNotice]);

  function switchSubTab(nextTab: 'send' | 'split' | 'subs') {
    setSubTab(nextTab);
    // Never let errors or notices leak across tabs
    setFaucetNotice(null);
    setSendError(null);
    setSubError(null);
    setSplitPayError(null);
    setSplitAddError(null);
  }

  async function claimTestFaucet() {
    setFaucetNotice(null);
    if (!address) {
      connectWithPrivy();
      return;
    }
    if (authMode === 'guest') {
      setFaucetNotice({
        tone: 'info',
        text: 'Sandbox demo already has simulated balances. Sign in with Email, Google, or MetaMask to mint live testnet tUSDT.',
      });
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
      setFaucetNotice({
        tone: 'success',
        text: `Minted 1,000 tUSDT on ME Testnet · Tx ${hash.slice(0, 14)}…`,
      });
      addActivity({
        title: 'TekPayUSD Testnet Faucet',
        subtitle: 'Claimed 1,000 tUSDT on ME Network',
        amountLabel: '+1,000.00 tUSDT',
        direction: 'in',
        status: 'Settled',
        txHash: hash,
      });
      setTimeout(() => void refreshBalances(), 3000);
    } catch (err) {
      const friendly = formatWalletError(
        err,
        'Faucet claim could not be completed. Try again in 1 hour.'
      );
      setFaucetNotice({
        tone: /cancelled/i.test(friendly) ? 'info' : 'error',
        text: friendly,
      });
    } finally {
      setFaucetBusy(false);
    }
  }

  async function verifyPayee(overrideQuery?: string) {
    const q = (overrideQuery ?? payeeQuery).trim();
    if (!q) return;
    const seq = ++lookupSeqRef.current;
    setLookingUp(true);
    setSendError(null);
    setTrustUnverified(false);
    setPostSendSavedTag(null);
    try {
      // Check caller's private local contacts if input looks like an alias not in global directory
      const localContact = q.startsWith('@') ? findLocalContact(address, q) : null;
      const queryTarget = localContact ? localContact.wallet : q;
      const res = await fetch(`/api/me/did?query=${encodeURIComponent(queryTarget)}`);
      const data = (await res.json()) as DidLookupResult;
      if (seq !== lookupSeqRef.current) return;
      if (!res.ok) {
        setDidResult({
          query: q,
          verified: false,
          source: data.source || 'Lookup error',
          profile: null,
        });
        return;
      }
      if (localContact) {
        setDidResult({
          ...data,
          query: q,
          source: data.verified ? data.source : 'Your Saved Contact (Unverified ME ID)',
          profile: {
            displayName: data.verified
              ? data.profile?.displayName || localContact.displayName
              : localContact.displayName,
            handle: localContact.alias,
            wallet: localContact.wallet,
            meAddress: data.profile?.meAddress || localContact.meAddress || null,
            meId: data.profile?.meId || '',
            verified: data.verified,
          } as DidLookupResult['profile'],
        });
      } else {
        setDidResult({ ...data, query: q });
      }
    } finally {
      if (seq === lookupSeqRef.current) {
        setLookingUp(false);
      }
    }
  }

  // Only trust didResult when it matches the CURRENT payeeQuery text (prevents stale destination sends!)
  const freshDidResult =
    didResult && didResult.query === payeeQuery.trim() ? didResult : null;

  const resolvedWallet =
    freshDidResult?.profile?.wallet ||
    (/^0x[a-fA-F0-9]{40}$/.test(payeeQuery.trim()) ? payeeQuery.trim() : null);

  const isKnownSpoof = Boolean(
    resolvedWallet &&
      (resolvedWallet.toLowerCase() === KNOWN_SPOOFED_WALLET.toLowerCase() ||
        /^0x(dead|0000000)/i.test(resolvedWallet))
  );

  const activeAsset: 'MEC' | 'USDT' | 'USDC' | 'tUSDT' =
    payNetwork === 'live' ? liveToken : token;
  const availableBalanceLabel =
    payNetwork === 'live'
      ? liveToken === 'MEC'
        ? `${mainnetMecBalance} MEC`
        : liveToken === 'USDC'
          ? `${mainnetUsdcBalance} USDC`
          : `${mainnetUsdtBalance} USDT`
      : token === 'MEC'
        ? `${mecBalance} MEC`
        : `${tUsdtBalance} tUSDT`;

  const isMerchantPromoEligible = Boolean(
    payNetwork === 'testnet' &&
      sendMode === 'escrow' &&
      freshDidResult?.verified &&
      resolvedWallet &&
      resolvedWallet.toLowerCase() === VERIFIED_MERCHANTS[0].wallet.toLowerCase()
  );

  const numericAmt = Math.max(0, Number(amount) || 0);
  const discount =
    isMerchantPromoEligible && usePromo && !promoClaimed ? 0.15 : 0;
  const netAmt = Number(
    (numericAmt * (1 - discount)).toFixed(activeAsset === 'MEC' ? 4 : 2)
  );

  async function executeSendOrEscrow() {
    setSendError(null);
    setLastTxHash(null);
    setLastTxExplorerUrl(null);

    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }

    if (!freshDidResult) {
      setSendError('Click Verify first to confirm this recipient on ME Hub before sending.');
      return;
    }

    if (!resolvedWallet || !/^0x[a-fA-F0-9]{40}$/.test(resolvedWallet)) {
      setSendError(
        'Enter a valid @tag, verified ME ID with bound 0x wallet, or 0x wallet address and click Verify.'
      );
      return;
    }

    if (isKnownSpoof) {
      setSendError(
        'Blocked by TekPay Scam Guard: known spoofed / burner wallet pattern detected.'
      );
      return;
    }

    if (!freshDidResult.verified && !trustUnverified) {
      setSendError(
        'This address has no verified ME ID. Tick the Confirmation-of-Payee checkbox below to send manually.'
      );
      return;
    }

    if (numericAmt <= 0) {
      setSendError('Enter an amount greater than zero.');
      return;
    }

    const displayTarget = freshDidResult.profile?.handle
      ? `@${freshDidResult.profile.handle} (${freshDidResult.profile.displayName})`
      : freshDidResult.profile?.displayName ||
        `${resolvedWallet.slice(0, 8)}…${resolvedWallet.slice(-6)}`;

    // LIVE MAINNET FLOW (ME Network Mainnet · Chain ID 2404 or Mainnet USDT/USDC -> ME Mainnet)
    if (payNetwork === 'live') {
      if (liveToken !== 'MEC' && numericAmt < MIN_BRIDGE_AMOUNT) {
        setSendError(
          `Minimum live ${liveToken} transfer is ${MIN_BRIDGE_AMOUNT} ${liveToken}.`
        );
        return;
      }

      setSendBusy(true);
      try {
        if (liveToken === 'MEC') {
          setSendStep('Switching to ME Network Mainnet…');
          const switched = await ensureMeMainnet();
          if (!switched) {
            throw new Error(
              'Switch your wallet to ME Network Mainnet (Chain ID 2404) to send live MEC.'
            );
          }
          const wc = await getMeMainnetWalletClient();
          if (!wc) throw new Error('Wallet client unavailable.');

          const res = await sendMeMainnetMecOnChain({
            walletClient: wc,
            account: address,
            recipient: resolvedWallet as Address,
            amount: numericAmt,
            onStatus: (step) => setSendStep(step),
          });

          const mainnetUrl = explorerTxUrl(res.txHash, 'mainnet');
          setLastTxHash(res.txHash);
          setLastTxNetwork('mainnet');
          setLastTxExplorerUrl(mainnetUrl);

          const receiptPayload: ReceiptModalData = {
            kind: 'p2p',
            network: 'mainnet',
            title: 'ME Network Transfer',
            statusLabel: 'Confirmed',
            tokenAmount: numericAmt.toFixed(4),
            token: 'MEC',
            reference: `P2P-${res.txHash.slice(2, 10).toUpperCase()}`,
            timestampIso: new Date().toISOString(),
            counterparty: displayTarget,
            channel: 'Direct ME Network Mainnet Transfer',
            walletAddress: resolvedWallet,
            txHash: res.txHash,
          };
          setLastReceipt(receiptPayload);
          setReceiptModalOpen(true);

          addActivity({
            title: displayTarget,
            subtitle: 'Direct MEC transfer · ME Network Mainnet',
            amountLabel: `-${numericAmt.toFixed(4)} MEC`,
            direction: 'out',
            status: 'Settled',
            txHash: res.txHash,
            explorerUrl: mainnetUrl,
            explorerLabel: 'ME Explorer',
          });
        } else {
          setSendStep('Preparing live transfer…');
          const switched = await ensureBscMainnet();
          if (!switched) {
            throw new Error(
              `Approve network switch in your wallet to send live ${liveToken}.`
            );
          }
          const wc = await getBscWalletClient();
          if (!wc) throw new Error('Wallet client unavailable.');

          const destInput = freshDidResult.profile?.meAddress || resolvedWallet;
          const res = await executeBscToMeBridgeOnChain({
            walletClient: wc,
            account: address,
            token: liveToken,
            amount: numericAmt.toFixed(6).replace(/\.?0+$/, ''),
            destinationInput: destInput,
            onStatus: (step) => setSendStep(step),
          });

          const recipientExplorerUrl = explorerAddressUrl(
            res.destination.meAddress,
            'mainnet'
          );
          setLastTxHash(res.txHash);
          setLastTxNetwork('mainnet');
          setLastTxExplorerUrl(recipientExplorerUrl);

          const receiptPayload: ReceiptModalData = {
            kind: 'p2p',
            network: 'mainnet',
            title: 'ME Network Transfer',
            statusLabel: res.status === 'pending' ? 'Submitted' : 'Confirmed',
            tokenAmount: Number(res.amountDisplay).toFixed(2),
            token: liveToken,
            reference: `P2P-${res.txHash.slice(2, 10).toUpperCase()}`,
            timestampIso: new Date().toISOString(),
            counterparty: displayTarget,
            channel: `ME Network Mainnet (${liveToken})`,
            walletAddress: res.destination.meAddress,
            txHash: res.txHash,
          };
          setLastReceipt(receiptPayload);
          setReceiptModalOpen(true);

          addActivity({
            title: displayTarget,
            subtitle: `Sent ${liveToken} to ME Network Mainnet`,
            amountLabel: `-${res.amountDisplay} ${liveToken}`,
            direction: 'out',
            status: res.status === 'pending' ? 'Deposit Submitted' : 'Settled',
            txHash: res.txHash,
            explorerUrl: recipientExplorerUrl,
            explorerLabel: 'ME Explorer',
          });
        }

        setTimeout(() => void refreshBalances(), 2500);
      } catch (err) {
        setSendError(
          formatWalletError(
            err,
            'Mainnet transfer could not be completed.',
            liveToken === 'MEC'
              ? { chainName: 'ME Network Mainnet (Chain ID 2404)', gasSymbol: 'MEC' }
              : { chainName: 'BNB Smart Chain (Chain ID 56)', gasSymbol: 'BNB' }
          )
        );
      } finally {
        setSendBusy(false);
        setSendStep(null);
      }
      return;
    }

    // TESTNET FLOW (ME Network Testnet · Chain ID 400 — P2P & TekPayEscrow)
    setSendBusy(true);
    setSendStep('Switching to ME Network Testnet…');
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const res = await sendP2POnChain({
        walletClient: wc,
        account: address,
        recipient: resolvedWallet as Address,
        token,
        amount: sendMode === 'escrow' ? numericAmt : netAmt,
        netAmount: netAmt,
        mode: sendMode,
        promoCode:
          discount > 0 ? VERIFIED_MERCHANTS[0].promoCode : undefined,
        payerMeId: meIdLabel,
        memo: `pay:${freshDidResult.profile?.handle || resolvedWallet}`,
        onStatus: (step) => setSendStep(step),
      });

      if (discount > 0) setPromoClaimed(true);
      setLastTxHash(res.txHash);
      setLastTxNetwork('testnet');
      setLastTxExplorerUrl(explorerTxUrl(res.txHash, 'testnet'));

      const receiptPayload: ReceiptModalData = {
        kind: sendMode === 'escrow' ? 'escrow' : 'p2p',
        network: 'testnet',
        title:
          sendMode === 'escrow'
            ? 'Escrow Payment Locked'
            : 'ME Network Transfer',
        statusLabel: sendMode === 'escrow' ? 'Escrow Locked' : 'Confirmed',
        tokenAmount: netAmt.toFixed(token === 'MEC' ? 4 : 2),
        token,
        reference: res.orderId
          ? `${res.orderId.slice(0, 14)}…`
          : `P2P-${res.txHash.slice(2, 10).toUpperCase()}`,
        timestampIso: new Date().toISOString(),
        counterparty: displayTarget,
        channel:
          sendMode === 'escrow'
            ? 'TekPayEscrow Smart Contract'
            : 'Direct ME Network Transfer',
        walletAddress: resolvedWallet,
        txHash: res.txHash,
      };
      setLastReceipt(receiptPayload);
      setReceiptModalOpen(true);

      addActivity({
        title: displayTarget,
        subtitle:
          sendMode === 'escrow'
            ? discount > 0
              ? 'ME ID Escrow + HARBOR-WELCOME-15 (-15%)'
              : 'TekPayEscrow Protected Order'
            : `Direct ${token} transfer · ME Network Testnet`,
        amountLabel: `-${netAmt} ${token}`,
        direction: 'out',
        status: sendMode === 'escrow' ? 'Escrow Locked' : 'Settled',
        txHash: res.txHash,
      });

      setTimeout(() => void refreshBalances(), 2500);
    } catch (err) {
      setSendError(
        formatWalletError(err, 'On-chain transfer could not be completed.')
      );
    } finally {
      setSendBusy(false);
      setSendStep(null);
    }
  }

  function saveRecipientAlias() {
    if (!resolvedWallet) return;
    const clean = postSendAlias.trim().replace(/^@+/, '').toLowerCase();
    if (!clean) return;
    setPostSendErr(null);
    setPostSendSaving(true);
    try {
      const saved = saveLocalContact(address, {
        alias: clean,
        displayName:
          freshDidResult?.profile?.displayName &&
          freshDidResult.profile.displayName !== 'Unverified Address'
            ? freshDidResult.profile.displayName
            : `@${clean}`,
        wallet: resolvedWallet,
        meAddress: freshDidResult?.profile?.meAddress || null,
        meId: freshDidResult?.profile?.meId || null,
      });
      if (!saved.ok) {
        setPostSendErr(saved.error);
        return;
      }
      setPostSendSavedTag(saved.contact.alias);
      setPostSendAlias('');
    } finally {
      setPostSendSaving(false);
    }
  }

  // Create + Authorize a new on-chain capped recurring schedule
  async function createRecurringSchedule() {
    setSubError(null);
    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }

    const amt = Number(newSubAmount);
    const cap = Math.max(amt, Number(newSubCap) || amt);
    if (!Number.isFinite(amt) || amt <= 0) {
      setSubError('Enter a valid recurring amount greater than zero.');
      return;
    }

    setSubBusyId('new');
    setSubStep('Resolving recipient…');
    try {
      const lookupRes = await fetch(
        `/api/me/did?query=${encodeURIComponent(newSubQuery.trim())}`
      );
      const lookup = (await lookupRes.json()) as DidLookupResult;
      const targetWallet =
        lookup?.profile?.wallet ||
        (/^0x[a-fA-F0-9]{40}$/.test(newSubQuery.trim())
          ? newSubQuery.trim()
          : null);

      if (!targetWallet || !/^0x[a-fA-F0-9]{40}$/.test(targetWallet)) {
        throw new Error(
          'Recipient could not be resolved to a 0x wallet. Enter a registered @tag or 0x wallet.'
        );
      }

      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const authRes = await authorizeRecurringCapOnChain({
        walletClient: wc,
        account: address,
        token: newSubToken,
        capPerCycle: cap,
        requireVerifiedMeId: Boolean(lookup?.verified),
        onStatus: (s) => setSubStep(s),
      });

      const created: RecurringSchedule = {
        id: `rec_${Date.now().toString(36)}`,
        recipientName: lookup?.profile?.displayName || newSubQuery.trim(),
        recipientHandle: lookup?.profile?.handle || null,
        recipientWallet: targetWallet as Address,
        recipientVerified: Boolean(lookup?.verified),
        planLabel: newSubLabel.trim() || `${FREQUENCY_LABELS[newSubFreq]} payment`,
        amount: amt,
        cap,
        token: newSubToken,
        frequency: newSubFreq,
        active: true,
        onChainAuthorized: true,
        authorizedTxHash: authRes.txHash,
        nextChargeAt: new Date(Date.now() + 86_400_000).toISOString(),
        chargeCount: 0,
      };

      updateSchedules((prev) => [created, ...prev]);
      setNewSubOpen(false);
      addActivity({
        title: `Recurring cap · ${created.recipientHandle ? `@${created.recipientHandle}` : created.recipientName}`,
        subtitle: `${amt} ${newSubToken} ${FREQUENCY_LABELS[newSubFreq].toLowerCase()} · Max cap ${cap} ${newSubToken}`,
        amountLabel: `${cap} ${newSubToken} cap`,
        direction: 'guard',
        status: 'Settled',
        txHash: authRes.txHash,
      });
    } catch (err) {
      setSubError(
        formatWalletError(err, 'Unable to authorize recurring payment.')
      );
    } finally {
      setSubBusyId(null);
      setSubStep(null);
    }
  }

  async function handleAuthorizeExisting(sched: RecurringSchedule) {
    setSubError(null);
    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }
    setSubBusyId(sched.id);
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const res = await authorizeRecurringCapOnChain({
        walletClient: wc,
        account: address,
        token: sched.token,
        capPerCycle: sched.cap,
        requireVerifiedMeId: sched.recipientVerified,
        onStatus: (s) => setSubStep(s),
      });

      updateSchedules((prev) =>
        prev.map((s) =>
          s.id === sched.id
            ? {
                ...s,
                active: true,
                onChainAuthorized: true,
                authorizedTxHash: res.txHash,
              }
            : s
        )
      );
      addActivity({
        title: `Authorized ${sched.planLabel}`,
        subtitle: `TekPayEscrow cap: ${sched.cap} ${sched.token}/cycle`,
        amountLabel: `${sched.cap} ${sched.token} cap`,
        direction: 'guard',
        status: 'Settled',
        txHash: res.txHash,
      });
    } catch (err) {
      setSubError(formatWalletError(err, 'Authorization could not be completed.'));
    } finally {
      setSubBusyId(null);
      setSubStep(null);
    }
  }

  async function handleRunCycle(sched: RecurringSchedule) {
    setSubError(null);
    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }
    setSubBusyId(sched.id);
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const res = await executeRecurringCycleOnChain({
        walletClient: wc,
        account: address,
        schedule: sched,
        onStatus: (s) => setSubStep(s),
      });

      const nextCount = sched.chargeCount + 1;
      updateSchedules((prev) =>
        prev.map((s) =>
          s.id === sched.id
            ? {
                ...s,
                chargeCount: nextCount,
                lastChargeTxHash: res.txHash,
                lastChargedAt: new Date().toISOString(),
              }
            : s
        )
      );

      setLastReceipt({
        kind: 'recurring',
        network: 'testnet',
        title: 'Recurring Payment Settled',
        statusLabel: 'Confirmed',
        tokenAmount: sched.amount.toFixed(sched.token === 'MEC' ? 4 : 2),
        token: sched.token,
        reference: `CYCLE-${nextCount}-${sched.id.slice(-4).toUpperCase()}`,
        timestampIso: new Date().toISOString(),
        counterparty: sched.recipientHandle
          ? `@${sched.recipientHandle} (${sched.recipientName})`
          : sched.recipientName,
        channel: res.viaContract
          ? 'TekPayEscrow Capped Auto-Pay'
          : 'Direct ME Network Recurring',
        walletAddress: sched.recipientWallet,
        txHash: res.txHash,
      });
      setReceiptModalOpen(true);

      addActivity({
        title: `${sched.planLabel} · Cycle #${nextCount}`,
        subtitle: res.viaContract
          ? 'TekPayEscrow.agentPay() capped settlement'
          : 'Recurring schedule payment',
        amountLabel: `-${sched.amount} ${sched.token}`,
        direction: 'out',
        status: 'Settled',
        txHash: res.txHash,
      });
      setTimeout(() => void refreshBalances(), 2500);
    } catch (err) {
      setSubError(formatWalletError(err, 'Could not complete recurring cycle.'));
    } finally {
      setSubBusyId(null);
      setSubStep(null);
    }
  }

  async function handleRevokeSchedule(sched: RecurringSchedule) {
    setSubError(null);
    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }
    setSubBusyId(sched.id);
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const res = await revokeRecurringCapOnChain({
        walletClient: wc,
        account: address,
        token: sched.token,
        onStatus: (s) => setSubStep(s),
      });

      // Because on-chain allowance/policy is shared per token in TekPayEscrow,
      // reflect the revocation accurately across all schedules using that token.
      updateSchedules((prev) =>
        prev.map((s) =>
          s.token === sched.token
            ? { ...s, active: false, onChainAuthorized: false }
            : s
        )
      );

      addActivity({
        title: `Revoked ${sched.token} recurring cap`,
        subtitle: `Shared TekPayEscrow ${sched.token} allowance zeroed`,
        amountLabel: 'Cap Revoked',
        direction: 'guard',
        status: 'Settled',
        txHash: res.txHash,
      });
    } catch (err) {
      setSubError(formatWalletError(err, 'Could not revoke recurring cap.'));
    } finally {
      setSubBusyId(null);
      setSubStep(null);
    }
  }

  const paidSum = Number(
    splitMembers
      .filter((m) => m.paid)
      .reduce((s, m) => s + m.share, 0)
      .toFixed(2)
  );
  const totalSplitSum = Number(
    splitMembers.reduce((s, m) => s + m.share, 0).toFixed(2)
  );
  const splitSettled = paidSum >= totalSplitSum && totalSplitSum > 0;

  function distributeEvenly(
    total: number,
    members: Array<{ id: string; name: string; share: number; paid: boolean; isSelf?: boolean }>
  ) {
    const count = Math.max(1, members.length);
    const base = Math.floor((total / count) * 100) / 100;
    const remainder = Number((total - base * count).toFixed(2));
    return members.map((m, idx) => ({
      ...m,
      share: Number((idx === 0 ? base + remainder : base).toFixed(2)),
    }));
  }

  function updateSplitTotal(val: string) {
    setSplitTotal(val);
    const n = Math.max(1, Number(val) || 0);
    if (n <= 0) return;
    setSplitMembers((prev) =>
      distributeEvenly(
        n,
        prev.map((m) => ({ ...m, paid: false }))
      )
    );
  }

  function addSplitFriend() {
    setSplitAddError(null);
    const label = newFriendInput.trim();
    if (!label) {
      setSplitAddError('Enter a friend’s @tag, name, or 0x wallet.');
      return;
    }
    if (splitMembers.length >= 10) {
      setSplitAddError('Up to 10 participants per split bill.');
      return;
    }
    if (
      splitMembers.some(
        (m) => m.name.toLowerCase() === label.toLowerCase()
      )
    ) {
      setSplitAddError(`${label} is already in this split.`);
      return;
    }
    const targetTotal = Math.max(1, Number(splitTotal) || totalSplitSum || 90);
    setSplitMembers((prev) =>
      distributeEvenly(targetTotal, [
        ...prev,
        {
          id: `f_${Date.now().toString(36)}`,
          name: label,
          share: 0,
          paid: false,
        },
      ])
    );
    setNewFriendInput('');
  }

  function removeSplitFriend(id: string) {
    if (splitMembers.length <= 2) return;
    const targetTotal = Math.max(1, Number(splitTotal) || totalSplitSum || 90);
    setSplitMembers((prev) =>
      distributeEvenly(
        targetTotal,
        prev.filter((m) => m.id !== id)
      )
    );
  }

  function updateMemberShare(id: string, rawVal: string) {
    const val = Math.max(0, Number(rawVal) || 0);
    setSplitMembers((prev) => {
      const next = prev.map((m) => (m.id === id ? { ...m, share: val } : m));
      const nextSum = Number(next.reduce((s, m) => s + m.share, 0).toFixed(2));
      setSplitTotal(String(nextSum));
      return next;
    });
  }

  function splitEvenlyNow() {
    const targetTotal = Math.max(1, Number(splitTotal) || totalSplitSum || 90);
    setSplitMembers((prev) => distributeEvenly(targetTotal, prev));
  }

  async function copyFriendPayLink(member: { id: string; name: string; share: number }) {
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://usetekpay.xyz';
    const orderId = `SPLIT-${Date.now().toString(36).slice(-5).toUpperCase()}`;
    const q = new URLSearchParams({
      merchant: splitRecipientWallet,
      shopName: splitRecipientLabel,
      amount: member.share.toFixed(2),
      token: 'tUSDT',
      promo: 'none',
      item: `Split bill share (${member.name})`,
    });
    const url = `${origin}/pay/${orderId}?${q.toString()}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSplitId(member.id);
      setTimeout(() => setCopiedSplitId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  async function payOwnSplitShare(member: { id: string; name: string; share: number }) {
    setSplitPayError(null);
    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }
    if (member.share <= 0) {
      setSplitPayError('Your share must be greater than zero.');
      return;
    }
    setSplitPayBusyId(member.id);
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const res = await sendP2POnChain({
        walletClient: wc,
        account: address,
        recipient: splitRecipientWallet as Address,
        token: 'tUSDT',
        amount: member.share,
        netAmount: member.share,
        mode: 'escrow',
        payerMeId: meIdLabel,
        memo: `split:${splitRecipientLabel}:${member.name}`,
      });

      setSplitMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, paid: true } : m))
      );

      setLastReceipt({
        kind: 'escrow',
        network: 'testnet',
        title: 'Split Bill Share Paid',
        statusLabel: 'Escrow Locked',
        tokenAmount: member.share.toFixed(2),
        token: 'tUSDT',
        reference: res.orderId
          ? `${res.orderId.slice(0, 14)}…`
          : `SPLIT-${res.txHash.slice(2, 10).toUpperCase()}`,
        timestampIso: new Date().toISOString(),
        counterparty: splitRecipientLabel,
        channel: 'TekPayEscrow Group Split Share',
        walletAddress: splitRecipientWallet,
        txHash: res.txHash,
      });
      setReceiptModalOpen(true);

      addActivity({
        title: `Split bill share · ${splitRecipientLabel}`,
        subtitle: `Locked your ${member.share} tUSDT share on ME Network`,
        amountLabel: `-${member.share.toFixed(2)} tUSDT`,
        direction: 'out',
        status: 'Escrow Locked',
        txHash: res.txHash,
      });
      setTimeout(() => void refreshBalances(), 2500);
    } catch (err) {
      setSplitPayError(
        formatWalletError(err, 'Could not submit your split bill payment.')
      );
    } finally {
      setSplitPayBusyId(null);
    }
  }

  function markMemberPaid(id: string) {
    setSplitMembers((prev) => {
      const next = prev.map((m) => (m.id === id ? { ...m, paid: true } : m));
      const nextPaid = next
        .filter((m) => m.paid)
        .reduce((s, m) => s + m.share, 0);
      const nextTotal = next.reduce((s, m) => s + m.share, 0);
      if (nextPaid >= nextTotal && nextTotal > 0) {
        addActivity({
          title: `Group Split Settled · ${splitRecipientLabel}`,
          subtitle: `All ${next.length} shares funded`,
          amountLabel: `-${nextTotal.toFixed(2)} tUSDT`,
          direction: 'out',
          status: 'Settled',
        });
      }
      return next;
    });
  }

  // Dedicated, distraction-free Claim @tag view (no Send form clutter underneath)
  if (claimPanelOpen) {
    const cleanPreview = claimHandleInput
      .trim()
      .replace(/^@+/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 20);
    const previewTag = cleanPreview || myHandle || 'yourname';
    const suggestedHandle = email
      ? email
          .split('@')[0]
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '')
          .slice(0, 16)
      : '';

    return (
      <div className="max-w-[560px] mx-auto space-y-5">
        <button
          type="button"
          onClick={closeClaimView}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Pay &amp; Send</span>
        </button>

        {claimJustSaved && myHandle ? (
          <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] p-7 sm:p-8 text-center space-y-5">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mx-auto">
              <CheckCircle2 className="h-6 w-6" />
            </span>

            <div className="space-y-1.5">
              <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
                @{myHandle} is yours
              </h1>
              <p className="text-sm text-[#525d6d] max-w-[40ch] mx-auto">
                Friends and customers can now send you money simply by typing{' '}
                <span className="font-semibold text-[#0f172a]">@{myHandle}</span>{' '}
                instead of pasting a wallet address.
              </p>
            </div>

            <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-xl bg-[#f8f9fb] px-4 py-2.5 text-xs">
              <span className="font-mono font-bold text-[#0f172a]">@{myHandle}</span>
              {myHandleVerified && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>ME ID Verified</span>
                </span>
              )}
              {address && (
                <span className="font-mono text-[#64748b]">
                  · {address.slice(0, 6)}…{address.slice(-4)}
                </span>
              )}
            </div>

            {claimSavedNote && (
              <p className="text-xs text-[#64748b] max-w-[44ch] mx-auto">
                {claimSavedNote}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void copyMyHandle()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
              >
                {copiedHandle ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-[#64748b]" />
                )}
                <span>{copiedHandle ? 'Copied' : `Copy @${myHandle}`}</span>
              </button>
              <button
                type="button"
                onClick={closeClaimView}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
              >
                <span>Back to Pay &amp; Send</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>
        ) : (
          <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
            {/* Header */}
            <div className="p-6 sm:p-7 space-y-3">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#f3f5f8] text-[#0f4c81]">
                <AtSign className="h-5 w-5" />
              </span>
              <div className="space-y-1">
                <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
                  {myHandle ? 'Update your TekPay @tag' : 'Claim your TekPay @tag'}
                </h1>
                <p className="text-sm text-[#525d6d]">
                  Pick a short name so anyone can pay you without copying long wallet addresses.
                </p>
              </div>
            </div>

            {/* Live Preview Strip */}
            <div className="border-y border-[#f1f3f6] bg-[#f8f9fb] px-6 sm:px-7 py-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono font-bold text-[#0f172a] text-sm">
                @{previewTag}
              </span>
              <span className="text-[#64748b]">
                Anyone can type{' '}
                <span className="font-medium text-[#0f172a]">
                  &ldquo;Send 10 tUSDT to @{previewTag}&rdquo;
                </span>
              </span>
            </div>

            {/* Focused Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void claimMyHandle();
              }}
              className="p-6 sm:p-7 space-y-5"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="pay-claim-handle-input"
                    className="block text-xs font-semibold text-[#0f172a]"
                  >
                    Choose your @tag
                  </label>
                  {suggestedHandle.length >= 3 && !claimHandleInput && (
                    <button
                      type="button"
                      onClick={() => setClaimHandleInput(suggestedHandle)}
                      className="text-[11.5px] font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                    >
                      Try @{suggestedHandle}
                    </button>
                  )}
                </div>
                <div className="relative mt-1.5">
                  <AtSign className="h-4 w-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="pay-claim-handle-input"
                    type="text"
                    autoFocus
                    value={claimHandleInput}
                    onChange={(e) => {
                      setClaimHandleInput(e.target.value);
                      setClaimErr(null);
                    }}
                    placeholder="dimka"
                    aria-describedby="claim-handle-help"
                    className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] pl-9 pr-3.5 py-2.5 text-sm font-medium text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                  />
                </div>
                <p id="claim-handle-help" className="mt-1.5 text-[11.5px] text-[#64748b]">
                  Use 3–20 lowercase letters, numbers, or underscores.
                </p>
              </div>

              <div>
                <label
                  htmlFor="pay-claim-meid-input"
                  className="block text-xs font-semibold text-[#0f172a]"
                >
                  ME Pass address or ME ID{' '}
                  <span className="font-normal text-[#64748b]">(optional)</span>
                </label>
                <input
                  id="pay-claim-meid-input"
                  type="text"
                  value={claimMeIdInput}
                  onChange={(e) => {
                    setClaimMeIdInput(e.target.value);
                    setClaimErr(null);
                  }}
                  placeholder="me1… or 13-digit ME ID number"
                  className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
                <p className="mt-1.5 text-[11.5px] text-[#64748b]">
                  Checked live on ME Network Mainnet &amp; Testnet to display a green Verified ME ID badge on your tag.
                </p>
              </div>

              {claimErr && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-xs text-[#991b1b] flex items-center justify-between gap-2"
                >
                  <span>{claimErr}</span>
                  <button
                    type="button"
                    onClick={() => setClaimErr(null)}
                    aria-label="Dismiss error"
                    className="shrink-0 inline-flex h-5 w-5 items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={closeClaimView}
                  className="rounded-xl border border-[#e2e8f0] bg-white px-4 py-2.5 text-xs font-semibold text-[#525d6d] hover:text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={claimBusy}
                  aria-busy={claimBusy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {claimBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>
                    {claimBusy
                      ? 'Verifying on ME Hub…'
                      : !address || authMode === 'guest'
                        ? 'Sign in to claim @tag'
                        : cleanPreview
                          ? `Claim @${cleanPreview}`
                          : myHandle
                            ? 'Save @tag'
                            : 'Claim @tag'}
                  </span>
                </button>
              </div>
            </form>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Bar + Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            Pay &amp; Send
          </h1>

          <div
            role="group"
            aria-label="Pay and send network"
            className="inline-flex items-center rounded-lg bg-[#f3f5f8] p-0.5"
          >
            {(
              [
                { id: 'live', label: 'Live' },
                { id: 'testnet', label: 'Testnet' },
              ] as const
            ).map((net) => {
              const active = payNetwork === net.id;
              return (
                <button
                  key={net.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setPayNetwork(net.id);
                    if (net.id === 'live') {
                      setSendMode('direct');
                    }
                    setSendError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                      : 'text-[#64748b] hover:text-[#0f172a]'
                  }`}
                >
                  {net.id === 'live' && active && (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                      aria-hidden="true"
                    />
                  )}
                  <span>{net.label}</span>
                </button>
              );
            })}
          </div>

          {payNetwork === 'testnet' && (
            <button
              type="button"
              disabled={faucetBusy}
              onClick={() => void claimTestFaucet()}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0f4c81] hover:underline disabled:opacity-50 cursor-pointer"
            >
              {faucetBusy ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Coins className="h-3 w-3" />
              )}
              <span>{faucetBusy ? 'Minting…' : 'Claim 1,000 test tUSDT'}</span>
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Payment modes"
          className="inline-grid grid-cols-3 w-full sm:w-auto rounded-xl bg-[#f3f5f8] p-1"
        >
          {[
            { id: 'send', label: 'Send & Escrow' },
            { id: 'subs', label: 'Recurring' },
            { id: 'split', label: 'Split Bill' },
          ].map((item) => {
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => switchSubTab(item.id as typeof subTab)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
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
      </div>

      {/* TekPay @tag Identity Bar (opens dedicated claim view) */}
      <div className="rounded-2xl border border-[#e8ecf2] bg-white px-4 sm:px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#f3f5f8] text-[#0f4c81]">
              <AtSign className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              {myHandle ? (
                <p className="text-xs font-semibold text-[#0f172a] flex items-center gap-1.5">
                  <span>Your TekPay tag: @{myHandle}</span>
                  {myHandleVerified && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                      ME ID Verified
                    </span>
                  )}
                </p>
              ) : (
                <p className="text-xs font-semibold text-[#0f172a]">
                  Reserve your TekPay @tag
                </p>
              )}
              <p className="text-[11.5px] text-[#64748b] truncate">
                {myHandle
                  ? `Friends can type "Send 10 ${payNetwork === 'live' ? 'USDT' : 'tUSDT'} to @${myHandle}" instead of pasting your address.`
                  : 'Link a short name like @dimka to your wallet & ME ID so people can pay you by name.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {myHandle ? (
              <button
                type="button"
                onClick={() => void copyMyHandle()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
              >
                {copiedHandle ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-[#64748b]" />
                )}
                <span>{copiedHandle ? 'Copied' : `Copy @${myHandle}`}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={openClaimView}
              className="rounded-xl bg-[#0d1117] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
            >
              {myHandle ? 'Edit @tag' : 'Claim @tag'}
            </button>
          </div>
        </div>
      </div>

      {faucetNotice && (
        <div
          role={faucetNotice.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            faucetNotice.tone === 'error'
              ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
              : faucetNotice.tone === 'success'
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                : 'border-[#e5e9f0] bg-white text-[#334155]'
          }`}
        >
          <span>{faucetNotice.text}</span>
          <button
            type="button"
            onClick={() => setFaucetNotice(null)}
            aria-label="Dismiss notice"
            className="shrink-0 inline-flex h-6 w-6 items-center justify-center rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 1. P2P SEND & ME ID ESCROW */}
      {subTab === 'send' && (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
          <div className="p-5 sm:p-6 space-y-5">
            {/* Recipient Lookup with Live @tag Search Autocomplete */}
            <div ref={searchWrapRef} className="relative">
              <label
                htmlFor="payee-lookup-input"
                className="block text-xs font-semibold text-[#525d6d]"
              >
                Recipient (@tag, ME Pass me1…, ME ID, or 0x wallet)
              </label>

              <div className="mt-1.5 flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <input
                    id="payee-lookup-input"
                    type="text"
                    autoComplete="off"
                    value={payeeQuery}
                    onFocus={() => {
                      if (searchMatches.length > 0 && !didResult) {
                        setSearchOpen(true);
                      }
                    }}
                    onChange={(e) => {
                      setPayeeQuery(e.target.value);
                      // Invalidate previous verified lookup immediately so stale payee is never sent
                      setDidResult(null);
                      setTrustUnverified(false);
                      setSendError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setSearchOpen(false);
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        setSearchOpen(false);
                        void verifyPayee();
                      }
                    }}
                    placeholder="@tag, ME ID, me1… or 0x…"
                    className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] pl-3.5 pr-8 py-2.5 text-sm sm:text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                  />
                  {payeeQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayeeQuery('');
                        setDidResult(null);
                        setSearchMatches([]);
                        setSearchOpen(false);
                        setSendError(null);
                      }}
                      aria-label="Clear recipient"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-5 w-5 items-center justify-center rounded-md text-[#94a3b8] hover:text-[#0f172a] hover:bg-black/5 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen(false);
                    void verifyPayee();
                  }}
                  disabled={lookingUp || !payeeQuery.trim()}
                  aria-busy={lookingUp}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  {lookingUp ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  <span>{lookingUp ? 'Checking…' : 'Verify'}</span>
                </button>
              </div>

              {/* Live Matching @tag Dropdown (scales cleanly to 100s+ tags) */}
              {searchOpen && searchMatches.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Matching TekPay recipients"
                  className="absolute left-0 right-0 z-30 mt-1.5 rounded-xl border border-[#e2e8f0] bg-white shadow-[0_10px_28px_rgba(15,23,42,0.08)] overflow-hidden divide-y divide-[#f1f3f6]"
                >
                  {searchMatches.map((match) => (
                    <button
                      key={`${match.source}-${match.handle}`}
                      type="button"
                      role="option"
                      aria-selected={false}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        const chosen = `@${match.handle}`;
                        setPayeeQuery(chosen);
                        setSearchOpen(false);
                        void verifyPayee(chosen);
                      }}
                      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0f172a] flex items-center gap-1.5">
                          <span className="font-mono">@{match.handle}</span>
                          {match.verified && (
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#0f4c81] shrink-0" />
                          )}
                          {match.source === 'contact' && (
                            <span className="rounded-full bg-[#f3f5f8] px-2 py-0.5 text-[10px] font-medium text-[#525d6d]">
                              Saved contact
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-[#64748b] truncate">
                          {match.displayName}
                        </p>
                      </div>
                      {match.wallet && (
                        <span className="text-[11px] font-mono text-[#64748b] shrink-0">
                          {match.wallet.slice(0, 6)}…{match.wallet.slice(-4)}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Confirmation of Payee Banner (persistent live region) */}
            <div role="status" aria-live="polite" aria-atomic="true">
              {freshDidResult ? (
                <div
                  className={`rounded-xl px-4 py-3 text-xs ${
                    freshDidResult.verified
                      ? 'bg-[#f3f5f8]'
                      : isKnownSpoof
                        ? 'bg-[#fef2f2] border border-[#fecaca]'
                        : 'bg-amber-50/90 border border-amber-200'
                  }`}
                >
                  {freshDidResult.verified ? (
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#0f172a] flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4 text-[#0f4c81] shrink-0" />
                          <span className="truncate">
                            {freshDidResult.profile?.handle
                              ? `@${freshDidResult.profile.handle} · ${freshDidResult.profile.displayName}`
                              : freshDidResult.profile?.displayName}
                          </span>
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#525d6d] truncate">
                          ME ID {freshDidResult.profile?.meId || 'Verified'}
                          {freshDidResult.verifiedNetwork === 'mainnet'
                            ? ' · ME Network Mainnet'
                            : ' · ME Network'}
                          {freshDidResult.profile?.wallet
                            ? ` · ${freshDidResult.profile.wallet.slice(0, 8)}…${freshDidResult.profile.wallet.slice(-4)}`
                            : ''}
                        </p>
                      </div>
                      {typeof freshDidResult.profile?.settledCount === 'number' && (
                        <span className="shrink-0 text-[11px] font-semibold text-[#525d6d] tabular-nums">
                          {freshDidResult.profile.settledCount} settled
                        </span>
                      )}
                    </div>
                  ) : isKnownSpoof ? (
                    <div>
                      <p className="font-semibold text-[#991b1b] flex items-center gap-1.5">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span>Spoofed payee — blocked by Scam Guard</span>
                      </p>
                      <p className="mt-0.5 text-[#7f1d1d]">
                        Known vanity spoof address detected with no verified ME ID on ME Hub.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold text-amber-950">
                            Unverified address — no ME ID found on ME Hub
                          </p>
                          <p className="mt-0.5 text-amber-900">
                            AI auto-pay is blocked for unverified addresses. Double-check the address if you still want to send manually.
                          </p>
                        </div>
                      </div>
                      {resolvedWallet && (
                        <label className="flex items-center gap-2 font-medium text-amber-950 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={trustUnverified}
                            onChange={(e) => setTrustUnverified(e.target.checked)}
                            className="h-4 w-4 accent-[#0d1117] cursor-pointer"
                          />
                          <span>I trust this unverified wallet and want to send manually</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              ) : payeeQuery.trim() ? (
                <div className="rounded-xl bg-[#f8f9fb] px-4 py-2.5 text-xs text-[#64748b]">
                  Tap <strong className="text-[#0f172a]">Verify</strong> or pick a match to check ME ID status before sending.
                </div>
              ) : null}
            </div>

            {/* Step 2: Unified Amount + Asset Input */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="escrow-amount-input"
                  className="text-xs font-semibold text-[#525d6d]"
                >
                  Amount to send
                </label>
                <div className="flex items-center gap-2.5 text-xs text-[#64748b] tabular-nums">
                  {address && (
                    <span>
                      Available:{' '}
                      <strong className="font-sans font-semibold text-[#0f172a]">
                        {availableBalanceLabel}
                      </strong>
                    </span>
                  )}
                  <span>
                    ≈{' '}
                    {formatFiat(
                      activeAsset === 'MEC'
                        ? numericAmt * fx.mecUsdPrice
                        : numericAmt,
                      currency,
                      fx.rates
                    )}
                  </span>
                </div>
              </div>
              <div className="flex items-center rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] p-1.5 focus-within:bg-white focus-within:border-[#0d1117] focus-within:ring-[3px] focus-within:ring-[#0d1117]/[0.07] transition-[border-color,box-shadow,background-color] duration-150">
                <input
                  id="escrow-amount-input"
                  type="number"
                  min={payNetwork === 'live' && liveToken !== 'MEC' ? MIN_BRIDGE_AMOUNT : 0.0001}
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="flex-1 min-w-0 border-0 bg-transparent px-2.5 py-1.5 text-base font-sans font-bold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums focus:outline-none"
                />
                {payNetwork === 'live' ? (
                  <div
                    role="group"
                    aria-label="Mainnet payment asset"
                    className="inline-grid grid-cols-3 rounded-lg bg-[#e9edf3] p-0.5 shrink-0"
                  >
                    {(['MEC', 'USDT', 'USDC'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={liveToken === t}
                        onClick={() => {
                          setLiveToken(t);
                          setSendError(null);
                        }}
                        className={`rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          liveToken === t
                            ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                            : 'text-[#525d6d] hover:text-[#0f172a]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div
                    role="group"
                    aria-label="Testnet payment asset"
                    className="inline-grid grid-cols-2 rounded-lg bg-[#e9edf3] p-0.5 shrink-0"
                  >
                    {(['tUSDT', 'MEC'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={token === t}
                        onClick={() => {
                          setToken(t);
                          setSendError(null);
                        }}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          token === t
                            ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                            : 'text-[#525d6d] hover:text-[#0f172a]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Step 3: Delivery Mode (clear plain-English choices) */}
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-[#525d6d]">
                How should this arrive?
              </span>
              <div
                role="radiogroup"
                aria-label="Transfer delivery mode"
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
              >
                {[
                  {
                    id: 'direct' as const,
                    title: 'Instant send',
                    badge: payNetwork === 'live' ? 'Mainnet' : null,
                    desc:
                      payNetwork === 'live'
                        ? liveToken === 'MEC'
                          ? 'Sends real MEC on ME Network Mainnet in seconds.'
                          : `Sends real ${liveToken} straight to their ME Network wallet (min ${MIN_BRIDGE_AMOUNT} ${liveToken}).`
                        : 'Arrives straight in their wallet in seconds.',
                  },
                  {
                    id: 'escrow' as const,
                    title: 'Escrow protection',
                    badge: payNetwork === 'live' ? 'Testnet' : null,
                    desc:
                      payNetwork === 'live'
                        ? '60-min escrow smart contract — click to switch to Testnet.'
                        : 'Held safely until confirmed (60-min auto-refund).',
                  },
                ].map((opt) => {
                  const selected =
                    payNetwork === 'live'
                      ? opt.id === 'direct'
                      : sendMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        if (payNetwork === 'live' && opt.id === 'escrow') {
                          setPayNetwork('testnet');
                          setSendMode('escrow');
                          setSendError(null);
                          return;
                        }
                        setSendMode(opt.id);
                      }}
                      className={`rounded-xl border px-4 py-3 text-left transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                        selected
                          ? 'border-[#0d1117] bg-white ring-1 ring-[#0d1117]'
                          : 'border-[#e5e9f0] bg-[#fafbfc] hover:bg-white hover:border-[#cfd7e3]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-semibold text-[#0f172a]">
                            {opt.title}
                          </p>
                          {opt.badge && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                opt.badge === 'Mainnet'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-[#eef1f5] text-[#525d6d]'
                              }`}
                            >
                              {opt.badge}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-[#64748b] leading-snug">
                          {opt.desc}
                        </p>
                      </div>
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                          selected
                            ? 'border-[#0d1117] bg-[#0d1117]'
                            : 'border-[#cbd5e1] bg-white'
                        }`}
                      >
                        {selected && (
                          <span className="h-1.5 w-1.5 rounded-full bg-white" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {isMerchantPromoEligible && (
              <label className="flex items-center justify-between gap-3 pt-4 border-t border-[#f1f3f6] text-xs cursor-pointer">
                <span className="flex items-center gap-2 min-w-0">
                  <Tag className="h-3.5 w-3.5 text-[#0f4c81] shrink-0" />
                  <span className="truncate font-medium text-[#0f172a]">
                    {promoClaimed
                      ? 'HARBOR-WELCOME-15 claimed'
                      : 'HARBOR-WELCOME-15 (-15% · 1 per ME ID)'}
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
            )}
          </div>

          <div className="rounded-b-2xl border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#525d6d]">
                {payNetwork === 'live'
                  ? 'ME Network Mainnet · Transfer total'
                  : sendMode === 'escrow'
                    ? 'ME Network Testnet · Escrow total'
                    : 'ME Network Testnet · Transfer total'}
              </p>
              <p className="mt-0.5 text-xl font-bold text-[#0f172a] font-sans tabular-nums">
                {netAmt.toFixed(activeAsset === 'MEC' ? 4 : 2)} {activeAsset}{' '}
                <span className="text-xs font-sans font-normal text-[#525d6d]">
                  (≈{' '}
                  {formatFiat(
                    activeAsset === 'MEC' ? netAmt * fx.mecUsdPrice : netAmt,
                    currency,
                    fx.rates
                  )}
                  )
                </span>
              </p>
            </div>
            <button
              type="button"
              disabled={sendBusy || isKnownSpoof}
              aria-busy={sendBusy}
              onClick={() => void executeSendOrEscrow()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
            >
              {sendBusy && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {sendBusy
                  ? sendStep || 'Submitting…'
                  : !address || authMode === 'guest'
                    ? 'Sign in to send'
                    : payNetwork === 'testnet' && sendMode === 'escrow'
                      ? 'Lock in Escrow'
                      : `Send ${activeAsset}`}
              </span>
            </button>
          </div>

          {sendError && (
            <div
              role="alert"
              className="border-t border-[#fecaca] bg-[#fef2f2] px-5 sm:px-6 py-3.5 text-xs text-[#991b1b]"
            >
              {sendError}
            </div>
          )}

          {lastTxHash && (
            <div className="border-t border-[#f1f3f6] px-5 sm:px-6 py-4 space-y-3 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    Confirmed on{' '}
                    {lastTxNetwork === 'mainnet'
                      ? 'ME Network Mainnet'
                      : 'ME Network Testnet'}
                  </span>
                </span>
                <div className="flex items-center gap-3">
                  {lastReceipt && (
                    <button
                      type="button"
                      onClick={() => setReceiptModalOpen(true)}
                      className="font-semibold text-[#0f172a] hover:underline cursor-pointer"
                    >
                      View receipt
                    </button>
                  )}
                  <a
                    href={
                      lastTxExplorerUrl ||
                      explorerTxUrl(lastTxHash, lastTxNetwork)
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
                  >
                    <span>ME Explorer</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              {/* Save recipient as private @tag if untagged */}
              {!freshDidResult?.profile?.handle && !postSendSavedTag && resolvedWallet && (
                <div className="pt-3 border-t border-[#f1f3f6] space-y-2">
                  <label
                    htmlFor="post-send-alias-input"
                    className="block text-xs font-medium text-[#525d6d]"
                  >
                    Save <span className="font-mono text-[#0f172a]">{resolvedWallet.slice(0, 8)}…</span> in your contacts as a @tag:
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1 min-w-0">
                      <AtSign className="h-3.5 w-3.5 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="post-send-alias-input"
                        type="text"
                        value={postSendAlias}
                        onChange={(e) => setPostSendAlias(e.target.value)}
                        placeholder="friendname"
                        className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] pl-8 pr-3 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={postSendSaving || !postSendAlias.trim()}
                      onClick={() => saveRecipientAlias()}
                      className="rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {postSendSaving ? 'Saving…' : 'Save @tag'}
                    </button>
                  </div>
                  {postSendErr && (
                    <p role="alert" className="text-xs text-[#991b1b]">
                      {postSendErr}
                    </p>
                  )}
                </div>
              )}

              {postSendSavedTag && (
                <p className="text-xs text-emerald-700 font-medium">
                  Saved as @{postSendSavedTag}. Next time just type @{postSendSavedTag} in Ask TekPay or Pay &amp; Send.
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* 2. REAL ON-CHAIN CAPPED RECURRING PAYMENTS */}
      {subTab === 'subs' && (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-[#f1f3f6] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#0f172a]">
                Capped Recurring Payments
              </h2>
              <p className="text-xs text-[#64748b] mt-0.5">
                Shared per-asset on-chain cap in TekPayEscrow. Verified tUSDT payees settle through on-chain policy; revoking zeroes that token&apos;s cap.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setNewSubOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{newSubOpen ? 'Close form' : 'New recurring payment'}</span>
            </button>
          </div>

          {newSubOpen && (
            <div className="px-5 sm:px-6 py-5 border-b border-[#f1f3f6] bg-[#fafbfc] space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="rec-recipient-input"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Recipient (@tag or 0x wallet)
                  </label>
                  <input
                    id="rec-recipient-input"
                    type="text"
                    value={newSubQuery}
                    onChange={(e) => setNewSubQuery(e.target.value)}
                    placeholder="@lagoscloud, @dimka, or 0x…"
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-mono text-[#0f172a] focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="rec-label-input"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Schedule name
                  </label>
                  <input
                    id="rec-label-input"
                    type="text"
                    value={newSubLabel}
                    onChange={(e) => setNewSubLabel(e.target.value)}
                    placeholder="Monthly savings / Rent / Cloud"
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label
                    htmlFor="rec-amount-input"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Amount / cycle
                  </label>
                  <input
                    id="rec-amount-input"
                    type="number"
                    min="0.001"
                    step="any"
                    value={newSubAmount}
                    onChange={(e) => setNewSubAmount(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-mono font-semibold text-[#0f172a] tabular-nums focus:border-[#0d1117] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="rec-cap-input"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Hard max cap
                  </label>
                  <input
                    id="rec-cap-input"
                    type="number"
                    min="0.001"
                    step="any"
                    value={newSubCap}
                    onChange={(e) => setNewSubCap(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-mono font-semibold text-[#0f172a] tabular-nums focus:border-[#0d1117] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="rec-token-select"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Asset
                  </label>
                  <select
                    id="rec-token-select"
                    value={newSubToken}
                    onChange={(e) =>
                      setNewSubToken(e.target.value as 'tUSDT' | 'MEC')
                    }
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-semibold text-[#0f172a] focus:border-[#0d1117] focus:outline-none"
                  >
                    <option value="tUSDT">tUSDT</option>
                    <option value="MEC">MEC</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="rec-freq-select"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Frequency
                  </label>
                  <select
                    id="rec-freq-select"
                    value={newSubFreq}
                    onChange={(e) =>
                      setNewSubFreq(e.target.value as RecurringFrequency)
                    }
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-semibold text-[#0f172a] focus:border-[#0d1117] focus:outline-none"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={subBusyId === 'new'}
                  aria-busy={subBusyId === 'new'}
                  onClick={() => void createRecurringSchedule()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {subBusyId === 'new' && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>
                    {subBusyId === 'new'
                      ? subStep || 'Authorizing…'
                      : 'Authorize cap on-chain'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {subError && (
            <div
              role="alert"
              className="border-b border-[#fecaca] bg-[#fef2f2] px-5 sm:px-6 py-3 text-xs text-[#991b1b]"
            >
              {subError}
            </div>
          )}

          <div className="divide-y divide-[#f1f3f6]">
            {schedules.map((s) => {
              const rowBusy = subBusyId === s.id;
              const anySubBusy = subBusyId !== null;
              return (
                <div
                  key={s.id}
                  className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0f172a] flex flex-wrap items-center gap-2">
                      <Repeat className="h-3.5 w-3.5 text-[#0f4c81] shrink-0" />
                      <span>
                        {s.recipientHandle
                          ? `@${s.recipientHandle}`
                          : s.recipientName}{' '}
                        · {s.planLabel}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          s.active && s.onChainAuthorized
                            ? 'bg-emerald-50 text-emerald-700'
                            : s.active
                              ? 'bg-[#f3f5f8] text-[#525d6d]'
                              : 'bg-[#fef2f2] text-[#991b1b]'
                        }`}
                      >
                        {s.active && s.onChainAuthorized
                          ? 'On-chain cap active'
                          : s.active
                            ? 'Ready to authorize'
                            : 'Revoked'}
                      </span>
                    </p>
                    <p className="text-xs text-[#525d6d] mt-1 tabular-nums">
                      <strong className="font-mono text-[#0f172a]">
                        {s.amount} {s.token}
                      </strong>{' '}
                      · {FREQUENCY_LABELS[s.frequency]} · Max cap{' '}
                      <strong className="font-mono text-[#0f4c81]">
                        {s.cap} {s.token}
                      </strong>
                      {s.chargeCount > 0 ? ` · ${s.chargeCount} settled` : ''}
                    </p>
                    {s.lastChargeTxHash && (
                      <a
                        href={explorerTxUrl(s.lastChargeTxHash)}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#0f4c81] hover:underline"
                      >
                        <span>Last cycle on ME Explorer</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!s.onChainAuthorized ? (
                      <button
                        type="button"
                        disabled={anySubBusy}
                        aria-busy={rowBusy}
                        onClick={() => void handleAuthorizeExisting(s)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {rowBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>
                          {rowBusy ? subStep || 'Signing…' : 'Authorize on-chain'}
                        </span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={anySubBusy}
                          aria-busy={rowBusy}
                          onClick={() => void handleRunCycle(s)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          {rowBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                          <span>
                            {rowBusy ? subStep || 'Paying…' : 'Run cycle now'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={anySubBusy}
                          onClick={() => void handleRevokeSchedule(s)}
                          className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2 text-xs font-semibold text-[#991b1b] hover:bg-red-100/70 disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          Revoke {s.token} cap
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. ALL-OR-NOTHING GROUP SPLIT BILL (ADD / REMOVE FRIENDS + PAY LINKS) */}
      {subTab === 'split' && (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label
                  htmlFor="split-total-input"
                  className="text-xs font-semibold text-[#525d6d] shrink-0"
                >
                  Group total (tUSDT)
                </label>
                <input
                  id="split-total-input"
                  type="number"
                  min="1"
                  step="any"
                  value={splitTotal}
                  onChange={(e) => updateSplitTotal(e.target.value)}
                  className="w-24 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3 py-1.5 text-sm font-mono font-semibold text-[#0f172a] tabular-nums hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
                <span className="text-xs text-[#525d6d] tabular-nums">
                  ≈ {formatFiat(totalSplitSum, currency, fx.rates)}
                </span>
                <button
                  type="button"
                  onClick={splitEvenlyNow}
                  className="text-xs font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                >
                  Split evenly
                </button>
              </div>
              <span className="text-xs font-semibold text-[#0f4c81] tabular-nums">
                {splitSettled
                  ? '100% Settled'
                  : `${paidSum.toFixed(2)} / ${totalSplitSum.toFixed(2)} tUSDT funded`}
              </span>
            </div>

            {/* Recipient selector */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#525d6d]">
                Paying to:{' '}
                <strong className="text-[#0f172a]">{splitRecipientLabel}</strong>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {VERIFIED_MERCHANTS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSplitRecipientWallet(m.wallet);
                      setSplitRecipientLabel(m.name);
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      splitRecipientWallet.toLowerCase() === m.wallet.toLowerCase()
                        ? 'bg-[#0d1117] text-white'
                        : 'bg-[#f3f5f8] text-[#525d6d] hover:text-[#0f172a]'
                    }`}
                  >
                    @{m.handle}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-1.5 w-full rounded-full bg-[#eef0f4] overflow-hidden">
              <div
                className="h-full bg-[#0d1117] transition-all duration-300"
                style={{
                  width: `${Math.min(100, (paidSum / Math.max(0.01, totalSplitSum)) * 100)}%`,
                }}
              />
            </div>

            {/* Add a Friend Form */}
            <div className="pt-2 border-t border-[#f1f3f6] space-y-2">
              <label
                htmlFor="split-add-friend-input"
                className="block text-xs font-semibold text-[#525d6d]"
              >
                Add a friend to this split ({splitMembers.length} people)
              </label>
              <div className="flex gap-2">
                <input
                  id="split-add-friend-input"
                  type="text"
                  value={newFriendInput}
                  onChange={(e) => {
                    setNewFriendInput(e.target.value);
                    setSplitAddError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addSplitFriend();
                    }
                  }}
                  placeholder="@friend, name, or 0x wallet"
                  aria-describedby={splitAddError ? 'split-add-err' : undefined}
                  className="flex-1 min-w-0 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
                <button
                  type="button"
                  onClick={addSplitFriend}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Add friend</span>
                </button>
              </div>
              {splitAddError && (
                <p id="split-add-err" role="alert" className="text-xs text-[#991b1b]">
                  {splitAddError}
                </p>
              )}
            </div>
          </div>

          {splitPayError && (
            <div
              role="alert"
              className="border-t border-[#fecaca] bg-[#fef2f2] px-5 sm:px-6 py-3 text-xs text-[#991b1b] flex items-center justify-between gap-2"
            >
              <span>{splitPayError}</span>
              <button
                type="button"
                onClick={() => setSplitPayError(null)}
                aria-label="Dismiss split payment error"
                className="shrink-0 p-1 rounded hover:bg-black/5 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="border-t border-[#f1f3f6] divide-y divide-[#f1f3f6]">
            {splitMembers.map((m) => (
              <div
                key={m.id}
                className="px-5 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f3f5f8] text-[#525d6d]">
                    <Users className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0f172a] truncate">
                      {m.name}
                    </p>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={m.paid}
                        aria-label={`${m.name} share in tUSDT`}
                        value={m.share}
                        onChange={(e) => updateMemberShare(m.id, e.target.value)}
                        className="w-20 rounded-lg border border-[#e2e8f0] bg-[#f8f9fb] px-2 py-0.5 text-xs font-mono font-semibold text-[#0f172a] tabular-nums disabled:opacity-60 focus:bg-white focus:border-[#0d1117] focus:outline-none"
                      />
                      <span className="text-xs font-mono text-[#64748b]">tUSDT</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {m.paid ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f4c81]">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Funded</span>
                    </span>
                  ) : m.isSelf ? (
                    <button
                      type="button"
                      disabled={splitPayBusyId !== null}
                      aria-busy={splitPayBusyId === m.id}
                      onClick={() => void payOwnSplitShare(m)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer tabular-nums"
                    >
                      {splitPayBusyId === m.id && (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      )}
                      <span>
                        {splitPayBusyId === m.id
                          ? 'Paying…'
                          : !address || authMode === 'guest'
                            ? 'Sign in to pay'
                            : `Pay ${m.share.toFixed(2)} tUSDT`}
                      </span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void copyFriendPayLink(m)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                      >
                        {copiedSplitId === m.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Link2 className="h-3.5 w-3.5 text-[#0f4c81]" />
                        )}
                        <span>
                          {copiedSplitId === m.id ? 'Link copied' : 'Copy pay link'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => markMemberPaid(m.id)}
                        className="rounded-xl bg-[#f3f5f8] px-3 py-1.5 text-xs font-semibold text-[#334155] hover:bg-[#e5e9f0] transition-colors cursor-pointer"
                      >
                        Mark paid
                      </button>
                    </>
                  )}

                  {!m.isSelf && splitMembers.length > 2 && !m.paid && (
                    <button
                      type="button"
                      onClick={() => removeSplitFriend(m.id)}
                      aria-label={`Remove ${m.name} from split`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#fef2f2] hover:text-[#991b1b] transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {receiptModalOpen && lastReceipt && (
        <ReceiptModal
          receipt={lastReceipt}
          onClose={() => setReceiptModalOpen(false)}
        />
      )}
    </div>
  );
}
