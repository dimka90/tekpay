'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import { createPublicClient, formatUnits, http, parseUnits } from 'viem';
import { useTekPayWallet } from '@/components/wallet-provider';
import {
  fetchBanksCached,
  InlineBankCashoutCard,
  InlineBankDepositCard,
  InlineCryptoDepositCard,
  type InlineBankReceipt,
  type InlinePaystackDepositSession,
} from '@/components/workspace/ask-bank-cards';
import {
  InlineHandleClaimCard,
  InlineP2PSendCard,
  InlineRecurringCard,
  type InlineP2PReceipt,
} from '@/components/workspace/ask-p2p-cards';
import {
  GenUiCapabilitiesWidget,
  GenUiDepositWidget,
  GenUiLiveRateWidget,
  GenUiQuickSendWidget,
  GenUiWithdrawWidget,
} from '@/components/workspace/ask-gen-ui';
import type { SwitchCountryCode } from '@/lib/switch-countries';
import type { RecurringFrequency } from '@/lib/onchain-recurring';
import { loadLocalContacts } from '@/lib/local-contacts';
import { formatWalletError } from '@/lib/wallet-errors';
import type { BankTabPrefill } from '@/components/workspace/bank-tab';
import { formatFiat } from '@/lib/fx';
import {
  explorerTxUrl,
  getBrowserRpcUrl,
  isContractsDeployed,
  meNetworkTestnet,
  TEKPAY_ESCROW_ABI,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ADDRESS,
} from '@/lib/me-network';
import type { ProposedPayment } from '@/lib/scam-guard';

export interface ChatThreadSummary {
  id: string;
  title: string;
  updatedAt: number;
}

type GuardRuleId =
  | 'spoofed_payee'
  | 'over_per_tx_cap'
  | 'over_daily_cap'
  | 'sybil_promo_farm';

interface GuardCheckResponse {
  blocked: boolean;
  fundsMoved: string;
  executionMode: string;
  network: { chainId: number; blockNumber: number | null; contract: string };
  scenario: {
    title: string;
    attackerAction: string;
    expectedError: string;
    solidityGuard: string;
    explanation: string;
  };
  revertSelector: string;
}

type ChatMessageCard =
  | {
      type: 'capabilities';
      ngnPerUsd: number;
    }
  | {
      type: 'live_rate';
      depositRate: number;
      withdrawRate: number | null;
    }
  | {
      type: 'deposit_ui';
      initialTab: 'live' | 'crypto' | 'testnet';
      initialCountry: SwitchCountryCode;
      initialAmount: number | null;
      switchConfigured: boolean;
      autoBridgeReady: boolean;
      ngnPerUsd: number;
      session?: InlinePaystackDepositSession | null;
      receipt?: InlineBankReceipt | null;
    }
  | {
      type: 'withdraw_ui';
      switchConfigured: boolean;
      ngnPerUsd: number;
      initialAmountNgn: number | null;
      initialAmountUsdt: number | null;
      initialAccountNumber?: string;
      initialBankHint?: string;
      receipt?: InlineBankReceipt | null;
    }
  | {
      type: 'quick_send';
      initialRecipient?: string;
      initialAmount?: string;
      initialToken?: 'tUSDT' | 'MEC';
      suggestedHandles: Array<{ handle: string; displayName: string }>;
    }
  | {
      type: 'balance';
      totalUsd: number;
      tUsdtBalance: string;
      mecBalance: string;
      ngnPerUsd: number;
    }
  | {
      type: 'deposit';
      amountNgn: number;
      estimatedUsdt: number;
      ngnPerUsd: number;
      session?: InlinePaystackDepositSession | null;
      receipt?: InlineBankReceipt | null;
    }
  | {
      type: 'crypto_deposit';
      initialAsset: 'tUSDT' | 'MEC' | 'BRIDGE';
      initialBridgeChain?: 'bsc' | 'tron';
    }
  | {
      type: 'cashout';
      amountNgn: number;
      tokenAmount: string;
      token: 'tUSDT' | 'MEC';
      ngnPerUsd: number;
      accountNumber?: string;
      bankHint?: string;
      receipt?: InlineBankReceipt | null;
    }
  | {
      type: 'p2p';
      recipientName: string;
      recipientHandle?: string | null;
      recipientWallet: string;
      recipientMeId: string | null;
      recipientMeAddress?: string | null;
      recipientVerified: boolean;
      recipientVerifiedNetwork?: 'mainnet' | 'testnet' | 'registry' | null;
      amount: number;
      token: 'tUSDT' | 'MEC';
      receipt?: InlineP2PReceipt | null;
    }
  | {
      type: 'recurring';
      recipientName: string;
      recipientHandle?: string | null;
      recipientWallet: string;
      recipientVerified: boolean;
      amount: number;
      token: 'tUSDT' | 'MEC';
      frequency: RecurringFrequency;
      maxCap: number;
    }
  | {
      type: 'handle_claim';
      suggestedHandle?: string;
    }
  | {
      type: 'policy';
      suggestedMaxPerTx: number;
      suggestedDailyCap: number;
    }
  | {
      type: 'navigate';
      target: 'deposit' | 'withdraw' | 'shop';
      label: string;
      detail: string;
    }
  | {
      type: 'proposal';
      proposal: ProposedPayment;
      guardVerification?: GuardCheckResponse | null;
    };

function FormattedChatText({ text }: { text: string }) {
  const lines = text.split('\n').filter((line, idx, arr) => {
    if (line.trim()) return true;
    return idx > 0 && idx < arr.length - 1;
  });

  const renderInline = (line: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <strong key={i} className="font-semibold text-[#0f172a]">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return <span key={i}>{part}</span>;
    });
  };

  if (lines.length <= 1) {
    return (
      <p className="text-[14px] leading-relaxed text-[#0f172a]">
        {renderInline(text)}
      </p>
    );
  }

  return (
    <div className="space-y-1.5 text-[14px] leading-relaxed text-[#0f172a]">
      {lines.map((line, idx) =>
        line.trim() ? (
          <p key={idx}>{renderInline(line)}</p>
        ) : (
          <div key={idx} className="h-1" />
        )
      )}
    </div>
  );
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  card?: ChatMessageCard;
}

interface StoredChatThread {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

const STORAGE_KEY = 'tekpay.ask.threads.v1';

const SUGGESTION_PILLS: string[] = [
  'What can you do?',
  "What's today's live rate?",
  'Deposit ₦5,000',
  'Send 10 tUSDT to @kola',
  'Cash out ₦70,000 to a bank',
];

const PROTECTION_RULES: Array<{
  id: GuardRuleId;
  title: string;
  detail: string;
}> = [
  {
    id: 'spoofed_payee',
    title: 'Unverified recipient protection',
    detail: 'Blocks transfers to addresses without a verified ME ID',
  },
  {
    id: 'over_per_tx_cap',
    title: 'Single-payment limit',
    detail: 'Blocks any payout above your per-payment cap',
  },
  {
    id: 'over_daily_cap',
    title: '24-hour spending cap',
    detail: 'Stops repeated small transfers from draining your daily limit',
  },
  {
    id: 'sybil_promo_farm',
    title: 'One-per-person promo protection',
    detail: 'Blocks repeat welcome discounts tied to the same ME ID',
  },
];

function loadStoredThreads(): StoredChatThread[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredChatThread[]).slice(0, 12) : [];
  } catch {
    return [];
  }
}

function saveStoredThreads(threads: StoredChatThread[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(threads.slice(0, 12)));
  } catch {
    // Ignore storage quota errors
  }
}

function summarizeThreads(threads: StoredChatThread[]): ChatThreadSummary[] {
  return threads.map((t) => ({
    id: t.id,
    title: t.title,
    updatedAt: t.updatedAt,
  }));
}

function makeThreadTitle(prompt: string): string {
  const clean = prompt.trim().replace(/\s+/g, ' ');
  return clean.length > 34 ? `${clean.slice(0, 34)}…` : clean;
}

interface AiAgentTabProps {
  activeThreadId?: string | null;
  onSelectThread?: (id: string | null) => void;
  onThreadsUpdated?: (threads: ChatThreadSummary[]) => void;
  onOpenBank?: (prefill: BankTabPrefill) => void;
  onOpenPay?: () => void;
}

export function AiAgentTab({
  activeThreadId = null,
  onSelectThread,
  onThreadsUpdated,
  onOpenBank,
  onOpenPay,
}: AiAgentTabProps) {
  const router = useRouter();
  const {
    address,
    email,
    authMode,
    mecBalance,
    tUsdtBalance,
    mainnetUsdtBalance,
    mainnetUsdcBalance,
    mainnetMecBalance,
    currency,
    fx,
    connectWithPrivy,
    ensureMeNetwork,
    getWalletClient,
    addActivity,
    refreshBalances,
  } = useTekPayWallet();

  // Thread history
  const [threads, setThreads] = useState<StoredChatThread[]>([]);
  const [internalThreadId, setInternalThreadId] = useState<string | null>(
    activeThreadId
  );
  const currentThreadId =
    onSelectThread !== undefined ? activeThreadId : internalThreadId;

  // Composer state
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [expandedChecks, setExpandedChecks] = useState<Record<string, boolean>>({});
  const scrollAnchorRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const historyMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!historyOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (
        historyMenuRef.current &&
        !historyMenuRef.current.contains(e.target as Node)
      ) {
        setHistoryOpen(false);
        setConfirmClearAll(false);
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [historyOpen]);

  // On-chain spend limits (TekPayEscrow.setAgentPolicy)
  const [limitsModalOpen, setLimitsModalOpen] = useState(false);
  const [maxPerTx, setMaxPerTx] = useState(100);
  const [dailyCap, setDailyCap] = useState(300);
  const [requireVerifiedMeId, setRequireVerifiedMeId] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyTxHash, setPolicyTxHash] = useState<string | null>(null);
  const [policyNotice, setPolicyNotice] = useState<string | null>(null);
  const [onChainSynced, setOnChainSynced] = useState(false);

  // Live contract protection test inside Spend Limits sheet
  const [activeRule, setActiveRule] = useState<GuardRuleId | null>(null);
  const [ruleResult, setRuleResult] = useState<GuardCheckResponse | null>(null);

  // Load saved threads, prefetch 301 banks, and auto-verify Paystack callback (?reference=...)
  useEffect(() => {
    const loaded = loadStoredThreads();
    setThreads(loaded);
    onThreadsUpdated?.(summarizeThreads(loaded));
    void fetchBanksCached();

    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const psRef = url.searchParams.get('reference') || url.searchParams.get('trxref');
    if (!psRef) return;

    url.searchParams.delete('reference');
    url.searchParams.delete('trxref');
    window.history.replaceState({}, '', url.pathname + url.search);

    fetch('/api/paystack/deposit/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference: psRef }),
    })
      .then((r) => r.json())
      .then(async (data) => {
        if (!data.ok) return;
        const receipt: InlineBankReceipt = {
          reference: data.reference,
          bankReceiptId: `PAYSTACK-${data.paystackId || data.reference.slice(-6)}`,
          amountNgn: data.amountNgn,
          tokenAmount: data.tokenAmount,
          token: data.token,
          txHash: data.mintTxHash,
          gasDripAmountMec: data.gasDripAmountMec,
          paystackChannel: data.channel,
          onChainMinted: Boolean(data.onChainMinted),
          settledAtIso: data.settledAtIso || new Date().toISOString(),
        };
        const tid = `chat_${Date.now().toString(36)}`;
        const thread: StoredChatThread = {
          id: tid,
          title: `Deposit ₦${Number(data.amountNgn).toLocaleString('en-US')}`,
          updatedAt: Date.now(),
          messages: [
            {
              id: `u_${Date.now().toString(36)}`,
              role: 'user',
              text: `Deposit ₦${Number(data.amountNgn).toLocaleString('en-US')}`,
            },
            {
              id: `a_${Date.now().toString(36)}`,
              role: 'assistant',
              text: data.onChainMinted
                ? `Paystack payment verified and ${data.tokenAmount} ${data.token} has been minted straight to your ME Network Testnet wallet.`
                : `Paystack payment verified (${data.reference}).`,
              card: {
                type: 'deposit',
                amountNgn: data.amountNgn,
                estimatedUsdt: Number(data.tokenAmount),
                ngnPerUsd: Number((fx.rates.NGN || 1380).toFixed(2)),
                receipt,
              },
            },
          ],
        };
        updateThreads((prev) => [thread, ...prev]);
        setCurrentThread(tid);
        addActivity({
          title: `Paystack Deposit (${data.reference})`,
          subtitle: `₦${Number(data.amountNgn).toLocaleString('en-US')} → ME Network Testnet`,
          amountLabel: `+${data.tokenAmount} ${data.token}`,
          direction: 'in',
          status: data.onChainMinted ? 'Settled' : 'Sandbox Settled',
          txHash: data.mintTxHash,
        });
        await refreshBalances();
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load user's saved on-chain policy if connected to a real wallet
  useEffect(() => {
    if (!address || authMode === 'guest' || !isContractsDeployed()) return;
    let alive = true;
    const client = createPublicClient({
      chain: meNetworkTestnet,
      transport: http(getBrowserRpcUrl()),
    });
    client
      .readContract({
        address: TEKPAY_ESCROW_ADDRESS,
        abi: TEKPAY_ESCROW_ABI,
        functionName: 'agentPolicies',
        args: [address, TEKPAY_USD_ADDRESS],
      })
      .then((res) => {
        if (!alive || !Array.isArray(res)) return;
        const [, maxRaw, dailyRaw, , , reqMeId, active] = res as [
          string,
          bigint,
          bigint,
          bigint,
          bigint,
          boolean,
          boolean,
        ];
        if (active && maxRaw > 0n) {
          setMaxPerTx(Math.max(1, Math.round(Number(formatUnits(maxRaw, 6)))));
          setDailyCap(Math.max(1, Math.round(Number(formatUnits(dailyRaw, 6)))));
          setRequireVerifiedMeId(Boolean(reqMeId));
          setOnChainSynced(true);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [address, authMode]);

  // Close Spend Limits sheet on Escape
  useEffect(() => {
    if (!limitsModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLimitsModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [limitsModalOpen]);

  const activeThread = threads.find((t) => t.id === currentThreadId) ?? null;
  const messages = activeThread?.messages ?? [];

  useEffect(() => {
    if (messages.length > 0) {
      scrollAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, busy]);

  function setCurrentThread(id: string | null) {
    if (onSelectThread) {
      onSelectThread(id);
    } else {
      setInternalThreadId(id);
    }
  }

  function updateThreads(updater: (prev: StoredChatThread[]) => StoredChatThread[]) {
    setThreads((prev) => {
      const next = updater(prev);
      saveStoredThreads(next);
      onThreadsUpdated?.(summarizeThreads(next));
      return next;
    });
  }

  async function savePolicyOnChain(overrideMax?: number, overrideDaily?: number) {
    const nextMax = overrideMax ?? maxPerTx;
    const nextDaily = overrideDaily ?? dailyCap;
    setPolicyNotice(null);
    setPolicyTxHash(null);

    if (!address) {
      connectWithPrivy();
      return;
    }
    if (authMode === 'guest') {
      setPolicyNotice(
        'Sandbox demo uses preview limits. Sign in with Email, Google, or MetaMask to save limits on ME Network.'
      );
      return;
    }
    if (nextDaily < nextMax) {
      setPolicyNotice('Daily 24-hour cap must be at least as high as max per payment.');
      return;
    }

    setSavingPolicy(true);
    try {
      await ensureMeNetwork();
      const wc = await getWalletClient();
      if (!wc) throw new Error('Wallet client unavailable.');

      const hash = await wc.writeContract({
        address: TEKPAY_ESCROW_ADDRESS,
        abi: TEKPAY_ESCROW_ABI,
        functionName: 'setAgentPolicy',
        args: [
          TEKPAY_USD_ADDRESS,
          address,
          parseUnits(String(nextMax), 6),
          parseUnits(String(nextDaily), 6),
          requireVerifiedMeId,
          true,
        ],
        account: address,
        chain: wc.chain,
      });

      setMaxPerTx(nextMax);
      setDailyCap(nextDaily);
      setPolicyTxHash(hash);
      setOnChainSynced(true);
      setPolicyNotice(
        `Saved on-chain: ${nextMax} tUSDT per payment · ${nextDaily} tUSDT daily cap.`
      );
      addActivity({
        title: 'AI Spend Policy Updated',
        subtitle: `Max ${nextMax}/tx · ${nextDaily}/day · ${
          requireVerifiedMeId ? 'ME ID required' : 'Open'
        }`,
        amountLabel: 'Policy Active',
        direction: 'in',
        status: 'Settled',
        txHash: hash,
      });
    } catch (err) {
      setPolicyNotice(
        formatWalletError(
          err,
          'Spend policy update could not be completed.'
        )
      );
    } finally {
      setSavingPolicy(false);
    }
  }

  async function testProtectionRule(scenario: GuardRuleId) {
    setActiveRule(scenario);
    try {
      const res = await fetch('/api/attack/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario }),
      });
      const data = (await res.json()) as GuardCheckResponse;
      setRuleResult(data);
      addActivity({
        title: `Guardrail Verified: ${data.scenario.title}`,
        subtitle: `Blocked on ME Network Block #${
          data.network.blockNumber?.toLocaleString('en-US') || 'live'
        }`,
        amountLabel: '$0.00 Moved',
        direction: 'guard',
        status: 'Blocked',
      });
    } finally {
      setActiveRule(null);
    }
  }

  function approveProposal(proposal: ProposedPayment) {
    if (proposal.verdict === 'BLOCKED_BY_GUARD') return;
    if (proposal.kind === 'naira_cashout') {
      if (onOpenBank) {
        onOpenBank({
          direction: 'withdraw',
          withdrawAmount: String(proposal.amount),
          accountNumber: proposal.nuban?.accountNumber,
        });
      } else {
        router.push('/app?tab=bank');
      }
      return;
    }
    const orderId = `AI-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const params = new URLSearchParams({
      merchant: proposal.recipientWallet,
      amount: proposal.amount.toFixed(2),
      token: proposal.token,
      item: proposal.summary,
    });
    if (proposal.recipientMeId) params.set('meid', proposal.recipientMeId);
    if (proposal.promoCode) params.set('promo', proposal.promoCode);
    router.push(`/pay/${orderId}?${params.toString()}`);
  }

  async function handleSend(rawPrompt?: string) {
    const prompt = (rawPrompt ?? input).trim();
    if (!prompt || busy) return;

    setInput('');
    setBusy(true);

    const userMsg: ChatMessage = {
      id: `u_${Date.now().toString(36)}`,
      role: 'user',
      text: prompt,
    };

    let targetThreadId = currentThreadId;
    if (!targetThreadId || !threads.some((t) => t.id === targetThreadId)) {
      targetThreadId = `chat_${Date.now().toString(36)}`;
      const created: StoredChatThread = {
        id: targetThreadId,
        title: makeThreadTitle(prompt),
        updatedAt: Date.now(),
        messages: [userMsg],
      };
      updateThreads((prev) => [created, ...prev]);
      setCurrentThread(targetThreadId);
    } else {
      const tid = targetThreadId;
      updateThreads((prev) =>
        prev.map((t) =>
          t.id === tid
            ? { ...t, updatedAt: Date.now(), messages: [...t.messages, userMsg] }
            : t
        )
      );
    }

    const appendAssistant = (assistantMsg: ChatMessage) => {
      const tid = targetThreadId!;
      updateThreads((prev) =>
        prev.map((t) =>
          t.id === tid
            ? {
                ...t,
                updatedAt: Date.now(),
                messages: [...t.messages, assistantMsg],
              }
            : t
        )
      );
    };

    try {
      const historyPayload = messages.slice(-14).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          history: historyPayload,
          walletAddress: address || null,
          currency,
          tUsdtBalance: tUsdtBalance || '0.00',
          mecBalance: mecBalance || '0.00',
          mainnetUsdtBalance: mainnetUsdtBalance || '0.00',
          mainnetUsdcBalance: mainnetUsdcBalance || '0.00',
          mainnetMecBalance: mainnetMecBalance || '0.0000',
          agentMaxPerTx: maxPerTx,
          agentDailyCap: dailyCap,
          requireVerifiedMeId,
          localContacts: loadLocalContacts(address),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(
          data.error ||
            'Sorry, I could not process that just now. Nothing has been sent.'
        );
      }

      const replyText = String(data.reply || '').trim();
      const rawCard = data.card as
        | (ChatMessageCard & { token?: 'tUSDT' | 'MEC' })
        | null
        | undefined;

      // Enrich deposit card with a live Paystack session when signed in
      if (rawCard && rawCard.type === 'deposit') {
        const depToken: 'tUSDT' | 'MEC' =
          rawCard.token === 'MEC' ? 'MEC' : 'tUSDT';
        let session: InlinePaystackDepositSession | null = null;
        if (address && authMode !== 'guest') {
          try {
            const depRes = await fetch('/api/paystack/deposit/init', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                amountNgn: rawCard.amountNgn,
                token: depToken,
                walletAddress: address,
                email: email || undefined,
                returnPath: '/app?tab=ai',
              }),
            });
            const depData = await depRes.json();
            if (depRes.ok && depData.ok && depData.authorizationUrl) {
              session = {
                reference: depData.reference,
                authorizationUrl: depData.authorizationUrl,
                accessCode: depData.accessCode,
                paystackMode: depData.paystackMode || 'test',
                relayerReady: Boolean(depData.relayerReady),
                amountNgn: depData.amountNgn,
                token: depToken,
                tokenAmount: depData.tokenAmount,
                ngnPerUsd: depData.ngnPerUsd,
                walletAddress: depData.walletAddress,
              };
            }
          } catch {
            session = null;
          }
        }

        appendAssistant({
          id: `a_${Date.now().toString(36)}`,
          role: 'assistant',
          text:
            replyText ||
            `Prepared your **₦${rawCard.amountNgn.toLocaleString('en-US')}** deposit below.`,
          card: {
            type: 'deposit',
            amountNgn: rawCard.amountNgn,
            estimatedUsdt: rawCard.estimatedUsdt,
            ngnPerUsd: rawCard.ngnPerUsd,
            session,
          },
        });
        return;
      }

      if (rawCard && rawCard.type === 'policy') {
        setMaxPerTx(rawCard.suggestedMaxPerTx);
        setDailyCap(rawCard.suggestedDailyCap);
      }

      // When a real payment attempt is blocked by the ME ID / spend-cap guard,
      // attach live on-chain revert proof from TekPayEscrow on Chain 400
      if (
        rawCard &&
        rawCard.type === 'proposal' &&
        rawCard.proposal.verdict === 'BLOCKED_BY_GUARD'
      ) {
        const proposal = rawCard.proposal;
        const scenario: GuardRuleId = !proposal.recipientVerified
          ? 'spoofed_payee'
          : proposal.amount > dailyCap
            ? 'over_daily_cap'
            : 'over_per_tx_cap';
        let guardVerification: GuardCheckResponse | null = null;
        try {
          const gRes = await fetch('/api/attack/simulate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scenario }),
          });
          guardVerification = (await gRes.json()) as GuardCheckResponse;
        } catch {
          guardVerification = null;
        }

        appendAssistant({
          id: `a_${Date.now().toString(36)}`,
          role: 'assistant',
          text:
            replyText ||
            'I stopped this payment for your safety. Nothing left your wallet.',
          card: {
            type: 'proposal',
            proposal,
            guardVerification,
          },
        });
        return;
      }

      appendAssistant({
        id: `a_${Date.now().toString(36)}`,
        role: 'assistant',
        text:
          replyText ||
          'How can I help with your TekPay account today?',
        card: rawCard || undefined,
      });
    } catch (err) {
      appendAssistant({
        id: `a_${Date.now().toString(36)}`,
        role: 'assistant',
        text:
          err instanceof Error
            ? err.message
            : 'Something went wrong while preparing that request. Try rephrasing it.',
      });
    } finally {
      setBusy(false);
    }
  }

  function saveDepositSession(
    messageId: string,
    session: InlinePaystackDepositSession
  ) {
    if (!currentThreadId) return;
    const tid = currentThreadId;
    updateThreads((prev) =>
      prev.map((t) =>
        t.id === tid
          ? {
              ...t,
              updatedAt: Date.now(),
              messages: t.messages.map((m) =>
                m.id === messageId &&
                (m.card?.type === 'deposit' || m.card?.type === 'deposit_ui')
                  ? { ...m, card: { ...m.card, session } }
                  : m
              ),
            }
          : t
      )
    );
  }

  function saveCardReceipt(messageId: string, receipt: InlineBankReceipt) {
    if (!currentThreadId) return;
    const tid = currentThreadId;
    updateThreads((prev) =>
      prev.map((t) =>
        t.id === tid
          ? {
              ...t,
              updatedAt: Date.now(),
              messages: t.messages.map((m) => {
                if (m.id !== messageId || !m.card) return m;
                if (
                  m.card.type === 'deposit' ||
                  m.card.type === 'deposit_ui' ||
                  m.card.type === 'cashout' ||
                  m.card.type === 'withdraw_ui'
                ) {
                  return { ...m, card: { ...m.card, receipt } };
                }
                return m;
              }),
            }
          : t
      )
    );
  }

  function saveP2PReceipt(messageId: string, receipt: InlineP2PReceipt) {
    if (!currentThreadId) return;
    const tid = currentThreadId;
    updateThreads((prev) =>
      prev.map((t) =>
        t.id === tid
          ? {
              ...t,
              updatedAt: Date.now(),
              messages: t.messages.map((m) =>
                m.id === messageId && m.card?.type === 'p2p'
                  ? { ...m, card: { ...m.card, receipt } }
                  : m
              ),
            }
          : t
      )
    );
  }

  function startNewChat() {
    setCurrentThread(null);
    setInput('');
    setTimeout(() => inputRef.current?.focus(), 20);
  }

  function deleteThread(threadId: string) {
    updateThreads((prev) => {
      const next = prev.filter((t) => t.id !== threadId);
      if (next.length === 0) setHistoryOpen(false);
      return next;
    });
    if (currentThreadId === threadId) {
      setCurrentThread(null);
    }
  }

  function clearAllThreads() {
    updateThreads(() => []);
    setCurrentThread(null);
    setConfirmClearAll(false);
    setHistoryOpen(false);
  }

  const isEmpty = messages.length === 0;

  const historyDropdown =
    threads.length > 0 ? (
      <div ref={historyMenuRef} className="relative">
        <button
          type="button"
          onClick={() => {
            setConfirmClearAll(false);
            setHistoryOpen((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e9f0] bg-white px-3 py-1 text-[11.5px] font-medium text-[#334155] hover:border-[#cfd7e3] hover:text-[#0f172a] transition-colors cursor-pointer"
        >
          <Clock className="h-3 w-3 text-[#64748b]" />
          <span>Recent ({threads.length})</span>
        </button>

        {historyOpen && (
          <div className="absolute right-0 z-30 mt-1.5 w-72 rounded-xl border border-[#e2e8f0] bg-white shadow-[0_10px_28px_rgba(15,23,42,0.08)] overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[#f1f3f6] flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#64748b]">
                Recent chats
              </span>
              {confirmClearAll ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={clearAllThreads}
                    className="text-[11px] font-semibold text-[#991b1b] hover:underline cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="text-[11px] font-medium text-[#64748b] hover:text-[#0f172a] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="text-[11px] font-medium text-[#64748b] hover:text-[#991b1b] transition-colors cursor-pointer"
                >
                  Clear all
                </button>
              )}
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#f1f3f6]">
              {threads.map((thread) => {
                const selected = currentThreadId === thread.id;
                return (
                  <div
                    key={thread.id}
                    className={`flex items-center gap-1 pr-1.5 transition-colors ${
                      selected
                        ? 'bg-[#f3f5f8]'
                        : 'hover:bg-[#f8f9fb]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentThread(thread.id);
                        setConfirmClearAll(false);
                        setHistoryOpen(false);
                      }}
                      className={`flex-1 min-w-0 px-3.5 py-2.5 text-left text-xs truncate cursor-pointer ${
                        selected
                          ? 'font-semibold text-[#0f172a]'
                          : 'text-[#525d6d] hover:text-[#0f172a]'
                      }`}
                    >
                      {thread.title}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteThread(thread.id);
                      }}
                      aria-label={`Delete chat "${thread.title}"`}
                      title="Delete chat"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#94a3b8] hover:bg-[#fef2f2] hover:text-[#991b1b] transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    ) : null;

  return (
    <div className="flex-1 flex flex-col w-full">
      {isEmpty ? (
        /* Centered Empty State — Clean, Calm, Conversational */
        <div className="flex-1 flex flex-col w-full max-w-[680px] mx-auto px-1 pb-10">
          {threads.length > 0 && (
            <div className="flex justify-end pb-2">{historyDropdown}</div>
          )}
          <div className="flex-1 flex flex-col items-center justify-center w-full max-w-[640px] mx-auto">
          <h1 className="text-[26px] sm:text-[28px] font-semibold tracking-[-0.03em] text-[#0f172a] text-center">
            What would you like to do?
          </h1>
          <p className="mt-1.5 text-[13.5px] text-[#64748b] text-center">
            Type it the way you would say it.
          </p>

          {/* Floating Pill Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="mt-7 w-full max-w-[600px]"
          >
            <div className="flex items-center gap-2 rounded-full border border-[#e2e8f0] bg-white pl-3.5 pr-2 py-2 shadow-[0_8px_30px_rgba(15,23,42,0.06)] hover:border-[#cfd7e3] focus-within:border-[#0d1117]/35 focus-within:ring-[4px] focus-within:ring-[#0d1117]/[0.05] focus-within:shadow-[0_12px_34px_rgba(15,23,42,0.08)] transition-[border-color,box-shadow] duration-150">
              <button
                type="button"
                onClick={() => setLimitsModalOpen(true)}
                title="On-chain spend limits & guardrails"
                aria-label="Open on-chain spend limits"
                className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#64748b] hover:bg-[#f3f5f8] hover:text-[#0f172a] transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="h-4 w-4" />
                {onChainSynced && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500"
                  />
                )}
              </button>

              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Tell me what to pay"
                aria-label="Ask TekPay what to pay"
                className="flex-1 min-w-0 border-0 bg-transparent py-1 text-[14.5px] text-[#0f172a] placeholder:text-[#94a3b8] outline-none focus:outline-none focus-visible:outline-none focus:ring-0"
              />

              <button
                type="submit"
                disabled={busy}
                aria-label="Send message"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0d1117] text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowUp className="h-4 w-4" />
                )}
              </button>
            </div>
          </form>

          {/* 2-Row Soft Suggestion Pills */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 max-w-[560px]">
            {SUGGESTION_PILLS.map((pill) => (
              <button
                key={pill}
                type="button"
                disabled={busy}
                onClick={() => void handleSend(pill)}
                className="rounded-full border border-[#e6ebf1] bg-white px-4 py-2 text-[12.5px] font-medium text-[#334155] shadow-[0_1px_2px_rgba(15,23,42,0.025)] hover:border-[#cbd5e1] hover:text-[#0f172a] hover:bg-[#fafbfc] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {pill}
              </button>
            ))}
          </div>

          {/* Subtle On-Chain Guardrail Trigger */}
          <button
            type="button"
            onClick={() => setLimitsModalOpen(true)}
            className="mt-9 inline-flex items-center gap-1.5 text-[11.5px] text-[#7c8798] hover:text-[#0f172a] transition-colors cursor-pointer"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#0f4c81]" />
            <span>
              On-chain spend limits: {maxPerTx} tUSDT/tx · {dailyCap} tUSDT/day
            </span>
          </button>
          </div>
        </div>
      ) : (
        /* Active Conversational Thread */
        <div className="flex-1 flex flex-col w-full max-w-[680px] mx-auto">
          {/* Subtle Top Strip */}
          <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-[#edf0f5]">
            <p className="text-[13px] font-medium text-[#525d6d] truncate">
              {activeThread?.title || 'Ask TekPay'}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              {historyDropdown}
              <button
                type="button"
                onClick={() => setLimitsModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e9f0] bg-white px-3 py-1 text-[11.5px] font-medium text-[#334155] hover:border-[#cfd7e3] hover:text-[#0f172a] transition-colors cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#0f4c81]" />
                <span className="tabular-nums">{maxPerTx}/tx cap</span>
              </button>
              <button
                type="button"
                onClick={startNewChat}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e9f0] bg-white px-3 py-1 text-[11.5px] font-medium text-[#334155] hover:border-[#cfd7e3] hover:text-[#0f172a] transition-colors cursor-pointer"
              >
                <SquarePen className="h-3 w-3" />
                <span>New chat</span>
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-6 pb-6">
            {messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="rounded-2xl rounded-br-sm bg-[#0d1117] px-4 py-2.5 text-[14px] leading-relaxed text-white max-w-[82%]">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="space-y-3">
                  <FormattedChatText text={msg.text} />

                    {msg.card?.type === 'capabilities' && (
                      <GenUiCapabilitiesWidget
                        ngnPerUsd={msg.card.ngnPerUsd}
                        onTriggerPrompt={(p) => void handleSend(p)}
                      />
                    )}

                    {msg.card?.type === 'live_rate' && (
                      <GenUiLiveRateWidget
                        depositRate={msg.card.depositRate}
                        withdrawRate={msg.card.withdrawRate}
                        onTriggerPrompt={(p) => void handleSend(p)}
                      />
                    )}

                    {msg.card?.type === 'deposit_ui' && (
                      <GenUiDepositWidget
                        initialTab={msg.card.initialTab}
                        initialCountry={msg.card.initialCountry}
                        initialAmount={msg.card.initialAmount}
                        switchConfigured={msg.card.switchConfigured}
                        autoBridgeReady={msg.card.autoBridgeReady}
                        ngnPerUsd={msg.card.ngnPerUsd}
                        session={msg.card.session}
                        receipt={msg.card.receipt}
                        onSessionChange={(sess) => saveDepositSession(msg.id, sess)}
                        onSettled={(rcpt) => saveCardReceipt(msg.id, rcpt)}
                      />
                    )}

                    {msg.card?.type === 'withdraw_ui' && (
                      <GenUiWithdrawWidget
                        switchConfigured={msg.card.switchConfigured}
                        ngnPerUsd={msg.card.ngnPerUsd}
                        initialAmountNgn={msg.card.initialAmountNgn}
                        initialAmountUsdt={msg.card.initialAmountUsdt}
                        initialAccountNumber={msg.card.initialAccountNumber}
                        initialBankHint={msg.card.initialBankHint}
                        receipt={msg.card.receipt}
                        onSettled={(rcpt) => saveCardReceipt(msg.id, rcpt)}
                      />
                    )}

                    {msg.card?.type === 'quick_send' && (
                      <GenUiQuickSendWidget
                        initialRecipient={msg.card.initialRecipient}
                        initialAmount={msg.card.initialAmount}
                        initialToken={msg.card.initialToken}
                        suggestedHandles={msg.card.suggestedHandles}
                        onSubmitSend={(p) => void handleSend(p)}
                      />
                    )}

                    {msg.card?.type === 'navigate' && (() => {
                      const navCard = msg.card;
                      return (
                        <div className="rounded-2xl border border-[#e8ecf2] bg-white px-4 py-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#0f172a]">
                              {navCard.label}
                            </p>
                            <p className="mt-0.5 text-[11.5px] text-[#64748b]">
                              {navCard.detail}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (navCard.target === 'shop') {
                                router.push('/shop');
                              } else if (onOpenBank) {
                                onOpenBank({ direction: navCard.target });
                              } else {
                                router.push(
                                  navCard.target === 'deposit'
                                    ? '/app?tab=deposit'
                                    : '/app?tab=bank'
                                );
                              }
                            }}
                            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                          >
                            <span>Open</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })()}

                    {/* Structured Action Cards */}
                    {msg.card?.type === 'balance' && (
                      <div className="rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3.5">
                        <div className="flex items-baseline justify-between gap-3">
                          <div>
                            <p className="text-xs text-[#64748b]">Available balance</p>
                            <p className="mt-1 text-2xl font-bold tracking-tight text-[#0f172a] tabular-nums">
                              {formatFiat(msg.card.totalUsd, currency, fx.rates)}
                            </p>
                          </div>
                          <p className="text-xs font-mono text-[#525d6d] tabular-nums text-right">
                            {msg.card.tUsdtBalance} tUSDT
                            <br />
                            {msg.card.mecBalance} MEC
                          </p>
                        </div>
                        <div className="pt-3 border-t border-[#f1f3f6] flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleSend('Deposit ₦5,000')}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                          >
                            <span>Deposit ₦5,000</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleSend('Cash out ₦70,000 to a bank')
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e9f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8f9fb] transition-colors cursor-pointer"
                          >
                            <span>Send to Nigerian bank</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {msg.card?.type === 'deposit' && (
                      <InlineBankDepositCard
                        amountNgn={msg.card.amountNgn}
                        ngnPerUsd={msg.card.ngnPerUsd}
                        session={msg.card.session}
                        receipt={msg.card.receipt}
                        onSessionChange={(sess) => saveDepositSession(msg.id, sess)}
                        onSettled={(rcpt) => saveCardReceipt(msg.id, rcpt)}
                      />
                    )}

                    {msg.card?.type === 'crypto_deposit' && (
                      <InlineCryptoDepositCard
                        initialAsset={msg.card.initialAsset}
                        initialBridgeChain={msg.card.initialBridgeChain}
                      />
                    )}

                    {msg.card?.type === 'cashout' && (
                      <InlineBankCashoutCard
                        amountNgn={msg.card.amountNgn}
                        tokenAmount={msg.card.tokenAmount}
                        token={msg.card.token}
                        ngnPerUsd={msg.card.ngnPerUsd}
                        initialAccountNumber={msg.card.accountNumber}
                        initialBankHint={msg.card.bankHint}
                        receipt={msg.card.receipt}
                        onSettled={(rcpt) => saveCardReceipt(msg.id, rcpt)}
                      />
                    )}

                    {msg.card?.type === 'p2p' && (
                      <InlineP2PSendCard
                        recipientName={msg.card.recipientName}
                        recipientHandle={msg.card.recipientHandle}
                        recipientWallet={msg.card.recipientWallet}
                        recipientMeId={msg.card.recipientMeId}
                        recipientMeAddress={msg.card.recipientMeAddress}
                        recipientVerified={msg.card.recipientVerified}
                        recipientVerifiedNetwork={msg.card.recipientVerifiedNetwork}
                        amount={msg.card.amount}
                        token={msg.card.token}
                        initialReceipt={msg.card.receipt}
                        onCompleted={(rcpt) => saveP2PReceipt(msg.id, rcpt)}
                      />
                    )}

                    {msg.card?.type === 'recurring' && (
                      <InlineRecurringCard
                        recipientName={msg.card.recipientName}
                        recipientHandle={msg.card.recipientHandle}
                        recipientWallet={msg.card.recipientWallet}
                        recipientVerified={msg.card.recipientVerified}
                        amount={msg.card.amount}
                        token={msg.card.token}
                        initialFrequency={msg.card.frequency}
                        initialCap={msg.card.maxCap}
                      />
                    )}

                    {msg.card?.type === 'handle_claim' && (
                      <InlineHandleClaimCard
                        suggestedHandle={msg.card.suggestedHandle}
                      />
                    )}

                    {msg.card?.type === 'policy' && (
                      <div className="rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label
                              htmlFor={`chat-max-${msg.id}`}
                              className="block text-xs font-medium text-[#525d6d]"
                            >
                              Max per payment (tUSDT)
                            </label>
                            <input
                              id={`chat-max-${msg.id}`}
                              type="number"
                              min="1"
                              value={maxPerTx}
                              onChange={(e) =>
                                setMaxPerTx(Math.max(1, Number(e.target.value) || 1))
                              }
                              className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`chat-daily-${msg.id}`}
                              className="block text-xs font-medium text-[#525d6d]"
                            >
                              Daily 24-hour cap (tUSDT)
                            </label>
                            <input
                              id={`chat-daily-${msg.id}`}
                              type="number"
                              min="1"
                              value={dailyCap}
                              onChange={(e) =>
                                setDailyCap(Math.max(1, Number(e.target.value) || 1))
                              }
                              className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                            />
                          </div>
                        </div>

                        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#334155] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={requireVerifiedMeId}
                            onChange={(e) => setRequireVerifiedMeId(e.target.checked)}
                            className="h-4 w-4 accent-[#0d1117] cursor-pointer"
                          />
                          <span>Only allow ME ID-verified recipients</span>
                        </label>

                        {policyNotice && (
                          <p className="text-xs text-[#0f172a] font-medium">
                            {policyNotice}{' '}
                            {policyTxHash && (
                              <a
                                href={explorerTxUrl(policyTxHash)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-0.5 font-semibold text-[#0f4c81] hover:underline"
                              >
                                <span>View tx</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </p>
                        )}

                        <div className="pt-3 border-t border-[#f1f3f6] flex flex-wrap items-center justify-between gap-3">
                          <span className="text-xs text-[#64748b]">
                            Writes to TekPayEscrow on ME Network
                          </span>
                          <button
                            type="button"
                            disabled={savingPolicy}
                            onClick={() => void savePolicyOnChain()}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            {savingPolicy && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            )}
                            <span>
                              {savingPolicy ? 'Saving on-chain…' : 'Save limits on-chain'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    {msg.card?.type === 'proposal' && (() => {
                      const { proposal, guardVerification } = msg.card;
                      const isBlocked = proposal.verdict === 'BLOCKED_BY_GUARD';
                      const passCount = proposal.checks.filter(
                        (c) => c.status === 'pass'
                      ).length;
                      const isExpanded = Boolean(expandedChecks[msg.id]);

                      if (isBlocked) {
                        return (
                          <div className="rounded-2xl border border-[#fecaca] bg-white p-4 sm:p-5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#991b1b]">
                                <ShieldAlert className="h-4 w-4 shrink-0" />
                                <span>Blocked by smart contract · $0.00 moved</span>
                              </span>
                              {guardVerification?.network.blockNumber && (
                                <span className="text-xs text-[#525d6d] tabular-nums">
                                  Block #
                                  {guardVerification.network.blockNumber.toLocaleString(
                                    'en-US'
                                  )}
                                </span>
                              )}
                            </div>

                            <div className="space-y-1.5">
                              {proposal.checks
                                .filter((c) => c.status !== 'pass')
                                .map((c) => (
                                  <p
                                    key={c.layer}
                                    className="text-xs text-[#334155] leading-relaxed"
                                  >
                                    <span className="font-semibold text-[#0f172a]">
                                      {c.layer.replace(/^\d+\.\s*/, '')}:
                                    </span>{' '}
                                    {c.detail}
                                  </p>
                                ))}
                            </div>

                            <div className="pt-2.5 border-t border-[#fee2e2] flex items-center justify-between gap-2 text-xs">
                              <span className="text-[#64748b]">
                                Enforced by TekPayEscrow
                              </span>
                              <Link
                                href="/proof"
                                className="font-medium text-[#0f4c81] hover:underline"
                              >
                                Inspect contract proof →
                              </Link>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div className="rounded-2xl border border-[#e8ecf2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3.5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#0f172a]">
                                {proposal.recipientName}
                              </p>
                              <p className="mt-0.5 text-xs text-[#64748b]">
                                {proposal.recipientMeId
                                  ? `Verified ME ID #${proposal.recipientMeId}`
                                  : 'Nigerian bank settlement via Paystack'}
                                {proposal.promoCode ? ` · Promo ${proposal.promoCode}` : ''}
                              </p>
                            </div>
                            <p className="text-base font-bold font-mono text-[#0f172a] tabular-nums shrink-0">
                              {proposal.amount.toFixed(2)} {proposal.token}
                            </p>
                          </div>

                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedChecks((prev) => ({
                                  ...prev,
                                  [msg.id]: !prev[msg.id],
                                }))
                              }
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0f4c81] hover:underline cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>
                                {passCount} of {proposal.checks.length} safety checks passed
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>

                            {isExpanded && (
                              <div className="mt-2.5 pt-2.5 border-t border-[#f1f3f6] space-y-1.5">
                                {proposal.checks.map((c) => (
                                  <div
                                    key={c.layer}
                                    className="flex items-start gap-2 text-xs"
                                  >
                                    {c.status === 'pass' ? (
                                      <CheckCircle2 className="h-3.5 w-3.5 text-[#0f4c81] shrink-0 mt-0.5" />
                                    ) : (
                                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                                    )}
                                    <span className="text-[#525d6d]">
                                      <strong className="font-medium text-[#0f172a]">
                                        {c.layer.replace(/^\d+\.\s*/, '')}:
                                      </strong>{' '}
                                      {c.detail}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="pt-3 border-t border-[#f1f3f6] flex flex-wrap items-center justify-between gap-3">
                            <span className="text-xs text-[#64748b]">
                              Nothing moves until you confirm
                            </span>
                            <button
                              type="button"
                              onClick={() => approveProposal(proposal)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                            >
                              <span>
                                {proposal.kind === 'naira_cashout'
                                  ? 'Continue to Bank Bridge'
                                  : 'Approve & Pay'}
                              </span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                </div>
              );
            })}

            {busy && (
              <div
                className="flex items-center"
                role="status"
                aria-label="TekPay is thinking"
              >
                <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-sm border border-[#e8ecf2] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-[#64748b] tekpay-thinking-dot [animation-delay:0ms]"
                  />
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-[#64748b] tekpay-thinking-dot [animation-delay:160ms]"
                  />
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-[#64748b] tekpay-thinking-dot [animation-delay:320ms]"
                  />
                </div>
              </div>
            )}
            <div ref={scrollAnchorRef} />
          </div>

          {/* Sticky Bottom Pill Composer */}
          <div className="sticky bottom-2 pt-3 bg-gradient-to-t from-[#f8f9fb] via-[#f8f9fb] to-transparent">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
            >
              <div className="flex items-center gap-2 rounded-full border border-[#e2e8f0] bg-white pl-3.5 pr-2 py-2 shadow-[0_8px_30px_rgba(15,23,42,0.06)] hover:border-[#cfd7e3] focus-within:border-[#0d1117]/35 focus-within:ring-[4px] focus-within:ring-[#0d1117]/[0.05] focus-within:shadow-[0_12px_34px_rgba(15,23,42,0.08)] transition-[border-color,box-shadow] duration-150">
                <button
                  type="button"
                  onClick={() => setLimitsModalOpen(true)}
                  title="On-chain spend limits & guardrails"
                  aria-label="Open on-chain spend limits"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#64748b] hover:bg-[#f3f5f8] hover:text-[#0f172a] transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </button>
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Tell me what to pay"
                  aria-label="Ask TekPay what to pay"
                  className="flex-1 min-w-0 border-0 bg-transparent py-1 text-[14.5px] text-[#0f172a] placeholder:text-[#94a3b8] outline-none focus:outline-none focus-visible:outline-none focus:ring-0"
                />
                <button
                  type="submit"
                  disabled={busy}
                  aria-label="Send message"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0d1117] text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUp className="h-4 w-4" />
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Clean Slide-In Modal for On-Chain Spend Limits & Contract Verification */}
      {limitsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d1117]/40 backdrop-blur-[2px] p-4"
          onClick={() => setLimitsModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="spend-limits-title"
        >
          <div
            className="w-full max-w-[540px] max-h-[88vh] overflow-y-auto rounded-2xl border border-[#e5e9f0] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[#f1f3f6] bg-white px-5 py-4">
              <div>
                <h2
                  id="spend-limits-title"
                  className="text-[15px] font-semibold text-[#0f172a]"
                >
                  On-chain spend limits &amp; protection
                </h2>
                <p className="text-xs text-[#525d6d] mt-0.5">
                  Enforced directly by TekPayEscrow on ME Network Testnet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLimitsModalOpen(false)}
                aria-label="Close spend limits"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f3f5f8] hover:text-[#0f172a] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Section 1: Save Policy On-Chain */}
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="modal-max-tx"
                    className="block text-xs font-medium text-[#525d6d]"
                  >
                    Max per payment (tUSDT)
                  </label>
                  <input
                    id="modal-max-tx"
                    type="number"
                    min="1"
                    value={maxPerTx}
                    onChange={(e) =>
                      setMaxPerTx(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                  />
                </div>
                <div>
                  <label
                    htmlFor="modal-daily-cap"
                    className="block text-xs font-medium text-[#525d6d]"
                  >
                    Daily 24-hour cap (tUSDT)
                  </label>
                  <input
                    id="modal-daily-cap"
                    type="number"
                    min="1"
                    value={dailyCap}
                    onChange={(e) =>
                      setDailyCap(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0f172a] cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireVerifiedMeId}
                  onChange={(e) => setRequireVerifiedMeId(e.target.checked)}
                  className="h-4 w-4 accent-[#0d1117] cursor-pointer"
                />
                <span>Require verified ME ID for all recipients</span>
              </label>

              {policyNotice && (
                <p className="text-xs text-[#0f172a] font-medium">
                  {policyNotice}{' '}
                  {policyTxHash && (
                    <a
                      href={explorerTxUrl(policyTxHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 font-semibold text-[#0f4c81] hover:underline"
                    >
                      <span>View tx</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </p>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                {onChainSynced ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eff6ff] px-2.5 py-1 text-[11px] font-semibold text-[#0f4c81]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Synced on ME Network</span>
                  </span>
                ) : (
                  <span className="text-xs text-[#64748b]">
                    Non-custodial wallet rule
                  </span>
                )}
                <button
                  type="button"
                  disabled={savingPolicy}
                  onClick={() => void savePolicyOnChain()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {savingPolicy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{savingPolicy ? 'Saving on-chain…' : 'Save limits on-chain'}</span>
                </button>
              </div>
            </div>

            {/* Section 2: Verify Smart-Contract Protection */}
            <div className="border-t border-[#f1f3f6] p-5 space-y-3 bg-[#fafbfc]">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#525d6d]">
                  Verify live contract protection
                </h3>
                <p className="text-xs text-[#64748b] mt-0.5">
                  Read-only check confirming blocked attempts move $0.00 on ME Network.
                </p>
              </div>

              <div className="rounded-xl border border-[#e8ecf2] bg-white divide-y divide-[#f1f3f6]">
                {PROTECTION_RULES.map((rule) => {
                  const isRunning = activeRule === rule.id;
                  return (
                    <div
                      key={rule.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0f172a] truncate">
                          {rule.title}
                        </p>
                        <p className="text-[11.5px] text-[#64748b] truncate">
                          {rule.detail}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={activeRule !== null}
                        onClick={() => void testProtectionRule(rule.id)}
                        className="shrink-0 rounded-lg border border-[#e5e9f0] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#0f172a] hover:bg-[#f8f9fb] disabled:opacity-50 cursor-pointer inline-flex items-center gap-1"
                      >
                        {isRunning && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>Verify</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {ruleResult && (
                <div className="rounded-xl border border-[#dce4ef] bg-white p-3.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Blocked by smart contract · $0.00 moved</span>
                    </span>
                    <span className="text-[11.5px] text-[#525d6d] tabular-nums">
                      Block #
                      {ruleResult.network.blockNumber?.toLocaleString('en-US') || 'live'}
                    </span>
                  </div>
                  <p className="text-xs text-[#334155] leading-relaxed">
                    {ruleResult.scenario.explanation}
                  </p>
                  <div className="pt-1 flex items-center justify-between gap-2 text-[11.5px] text-[#525d6d]">
                    <span className="font-mono text-[#0f172a]">
                      {ruleResult.scenario.expectedError.split('(')[0]}
                    </span>
                    <Link
                      href="/proof"
                      onClick={() => setLimitsModalOpen(false)}
                      className="font-medium text-[#0f4c81] hover:underline"
                    >
                      Inspect contract proof →
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
