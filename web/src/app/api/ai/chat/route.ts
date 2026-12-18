import { NextRequest, NextResponse } from 'next/server';
import { getBscAutoBridgeRelayerStatus } from '@/lib/bsc-auto-bridge';
import { getLiveFxRates } from '@/lib/fx-server';
import { findHandleRecord, listAllHandles } from '@/lib/handles';
import { verifyMeIdOnHub } from '@/lib/me-hub-verify';
import {
  askOpenServChat,
  getOpenServConfig,
  type OpenServChatHistoryTurn,
  type OpenServLiveContext,
  type OpenServStructuredReply,
} from '@/lib/openserv-ai';
import {
  extractRecipientTokenFromPrompt,
  parseAndScreenPaymentPrompt,
  type ProposedPayment,
  type ResolvedRecipientHint,
} from '@/lib/scam-guard';
import { listAllMerchantShops } from '@/lib/shops';
import { isSwitchConfigured } from '@/lib/switch';
import { checkSwitchRateLimit } from '@/lib/switch-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface LocalContactInput {
  alias: string;
  displayName?: string;
  wallet: string;
  meAddress?: string | null;
  meId?: string | null;
}

type ServerChatCard =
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
      token: 'tUSDT' | 'MEC';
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
    }
  | {
      type: 'recurring';
      recipientName: string;
      recipientHandle?: string | null;
      recipientWallet: string;
      recipientVerified: boolean;
      amount: number;
      token: 'tUSDT' | 'MEC';
      frequency: 'daily' | 'weekly' | 'monthly';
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
    };

async function resolveRecipientDeterministically(
  rawRecipient: string | null | undefined,
  localContacts: LocalContactInput[]
): Promise<ResolvedRecipientHint | null> {
  const token = (rawRecipient || '').trim();
  if (!token) return null;

  const extracted = extractRecipientTokenFromPrompt(token) || token;
  const handleRec = findHandleRecord(extracted);
  if (handleRec) {
    return {
      displayName: handleRec.displayName,
      handle: handleRec.handle,
      wallet: handleRec.wallet,
      meAddress: handleRec.meAddress,
      meId: handleRec.meId,
      verified: handleRec.verified,
      verifiedNetwork: handleRec.verifiedNetwork,
    };
  }

  const cleanTag = extracted.replace(/^@/, '').toLowerCase();
  const contact = localContacts.find(
    (c) =>
      typeof c?.alias === 'string' &&
      c.alias.toLowerCase() === cleanTag &&
      typeof c?.wallet === 'string' &&
      /^0x[a-fA-F0-9]{40}$/.test(c.wallet)
  );
  if (contact) {
    const hub = await verifyMeIdOnHub(contact.wallet, 'auto');
    return {
      displayName: contact.displayName || `@${cleanTag} (Saved Contact)`,
      handle: cleanTag,
      wallet: contact.wallet,
      meAddress: hub.info?.address || contact.meAddress || null,
      meId: hub.info?.did || null,
      verified: hub.verified,
      verifiedNetwork: hub.network,
    };
  }

  if (!extracted.startsWith('@')) {
    const hub = await verifyMeIdOnHub(extracted, 'auto');
    if (hub.verified && hub.info) {
      return {
        displayName: 'Verified ME ID Holder',
        handle: null,
        wallet:
          hub.info.subAccount && /^0x[a-fA-F0-9]{40}$/.test(hub.info.subAccount)
            ? hub.info.subAccount
            : /^0x[a-fA-F0-9]{40}$/.test(extracted)
              ? extracted
              : null,
        meAddress:
          hub.info.address || (extracted.startsWith('me1') ? extracted : null),
        meId: hub.info.did,
        verified: true,
        verifiedNetwork: hub.network,
      };
    }
  }

  return null;
}

function buildFallbackConversationalDecision(
  prompt: string,
  history: OpenServChatHistoryTurn[],
  ctx: OpenServLiveContext
): OpenServStructuredReply {
  const lower = prompt.toLowerCase().trim();
  const ngnFmt = `₦${ctx.ngnPerUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const empty = (
    reply: string,
    action_type: OpenServStructuredReply['action_type'] = 'none',
    extra: Partial<OpenServStructuredReply> = {}
  ): OpenServStructuredReply => ({
    reply,
    action_type,
    amount_ngn: null,
    amount_crypto: null,
    token: null,
    recipient: null,
    account_number: null,
    bank_hint: null,
    crypto_asset: null,
    bridge_chain: null,
    frequency: null,
    max_cap: null,
    suggested_handle: null,
    policy_max_per_tx: null,
    policy_daily_cap: null,
    escrow_prompt: null,
    ...extra,
  });

  // 1. Greetings / polite acknowledgements
  if (
    /^(hi|hello|hey|yo|sup|good\s*(morning|afternoon|evening)|how\s*far|how\s*are\s*you|hola|gm)\b[!.? ]*$/i.test(
      lower
    )
  ) {
    return empty(
      'Hey! I am Ask TekPay. Tell me what you want to do — for example, **Deposit ₦5,000**, **Send 10 tUSDT to @kola**, or ask for **today\'s live exchange rate**.'
    );
  }
  if (/^(thanks|thank\s*you|ok|okay|alright|cool|nice|great|got\s*it|awesome|done)[!.? ]*$/i.test(lower)) {
    return empty(
      'You are welcome! If there is a payment ready above, tap to confirm it — or tell me what you would like to do next.'
    );
  }

  // 2. "What can you do" / capabilities / help
  if (
    /\b(what\s+can\s+you\s+do|help|how\s+does\s+tekpay\s+work|who\s+are\s+you|features|capabilities|what\s+do\s+you\s+do)\b/i.test(
      lower
    )
  ) {
    return empty(
      [
        'I help you move and manage money in TekPay safely — nothing leaves your wallet until you confirm:',
        '1. **Deposit local currency** across 10 African countries (Nigeria Bank Transfer + Kenya, Ghana, Uganda, Tanzania, Rwanda, Zambia, Côte d\'Ivoire, Senegal, Benin Mobile Money) or bridge **USDT/USDC from BNB Chain & TRON**.',
        '2. **Send to @tags** like **Send 10 tUSDT to @kola** with live ME ID Confirmation-of-Payee protection.',
        '3. **Withdraw to 300+ Nigerian banks** (e.g. **Cash out ₦70,000 to GTBank**).',
        '4. **Automate & protect** — set capped recurring payments, claim your **@tag**, check your balance or live rate, or adjust on-chain spend limits.',
      ].join('\n')
    );
  }

  // 3. Exchange rate question
  if (
    /\b(exchange\s*rate|fx\s*rate|live\s*rate|today'?s.*rate|rate\s*today|what('?s|\s+is)\s+(the\s+)?(live\s+)?rate|how\s+much\s+is\s+(1\s+)?(dollar|usd|usdt))\b/i.test(
      lower
    ) &&
    !/\b(send|pay|deposit|withdraw|cash\s*out)\b/i.test(lower)
  ) {
    const withdrawNote = ctx.switchOfframpRate
      ? ` and **₦${ctx.switchOfframpRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / USDT** for Nigerian bank withdrawals`
      : '';
    return empty(
      `Today's live Switch rate is **${ngnFmt} / USDT** for deposits${withdrawNote}. Minimum live deposit for Nigeria is **$1 (≈ ₦${Math.ceil(ctx.switchOnrampRate || ctx.ngnPerUsd).toLocaleString('en-US')})**.`
    );
  }

  // 4. Balance inquiry
  if (
    /\b(balance|how much do i have|my wallet|my funds|my money)\b/i.test(lower) &&
    !/\b(pay|send|deposit|withdraw|cash\s*out|transfer)\b/i.test(lower)
  ) {
    const ngnEquiv = Math.round(ctx.totalUsd * ctx.ngnPerUsd);
    return empty(
      `Your available balance is **$${ctx.totalUsd.toFixed(2)}** (about **₦${ngnEquiv.toLocaleString('en-US')}** at today's rate).`,
      'balance'
    );
  }

  // 5. African Mobile Money countries deposit -> open Deposit tab
  if (
    /\b(kenya|m-?pesa|ghana|uganda|tanzania|rwanda|zambia|ivory|c[oô]te|senegal|benin|mobile\s*money|momo|wave|airtel\s*money)\b/i.test(
      lower
    ) &&
    /\b(deposit|pay|fund|buy|add|top\s*up)\b/i.test(lower)
  ) {
    return empty(
      'You can deposit directly via **Mobile Money** across 9 African markets (Kenya, Ghana, Uganda, Tanzania, Rwanda, Zambia, Côte d\'Ivoire, Senegal & Benin) on the Deposit tab below.',
      'open_deposit'
    );
  }

  // 6. Crypto / BNB / TRON bridge deposit
  const hasHandle = /@[a-z0-9_.-]{2,}/i.test(lower);
  const isBridgeAsk =
    !hasHandle &&
    (/\b(meta\s*earth\s*bridge|bep[\s-]?20|trc[\s-]?20|from\s+(bsc|bnb|tron|trx))\b/i.test(lower) ||
      (/\b(bridge|bsc|bnb|tron|trx)\b/i.test(lower) &&
        !/\bbank\s*bridge\b/i.test(lower) &&
        !/^\s*(send|pay)\s+\d+/i.test(lower)));
  const isCryptoDepositAsk =
    isBridgeAsk ||
    (/\b(deposit|receive|fund|add)\b.*\b(mec|usdc|usdt|tusdt|crypto|token)\b/i.test(lower) &&
      !/₦|\bngn\b|\bnaira\b|\bpaystack\b|\bbank\b/i.test(lower)) ||
    /\b(my\s+(deposit|wallet)\s+address|receive\s+(mec|usdc|tusdt|crypto))\b/i.test(lower);

  if (isCryptoDepositAsk) {
    const asset: 'tUSDT' | 'MEC' | 'BRIDGE' = isBridgeAsk
      ? 'BRIDGE'
      : /\bmec\b/i.test(lower) && !/\b(tusdt|usdc|usdt)\b/i.test(lower)
        ? 'MEC'
        : 'tUSDT';
    const chain: 'bsc' | 'tron' = /\b(tron|trx|trc[\s-]?20)\b/i.test(lower)
      ? 'tron'
      : 'bsc';
    return empty(
      asset === 'BRIDGE'
        ? `Deposit USDT or USDC from **${chain === 'tron' ? 'TRON (TRC-20)' : 'BNB Chain (BEP-20)'}** directly to your ME Network wallet below.`
        : `Send **${asset}** on ME Network to your deposit address below, or claim test tUSDT.`,
      'deposit_crypto',
      { crypto_asset: asset, bridge_chain: chain }
    );
  }

  // 7. Naira deposit (including multi-turn reply with just an amount)
  const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant');
  const awaitingDeposit = Boolean(
    lastAssistant &&
      /how much.*deposit/i.test(lastAssistant.text) &&
      /^\s*₦?\s*\d[\d,]*(?:\.\d+)?\s*k?\s*(?:ngn|naira)?\s*$/i.test(prompt)
  );
  if (
    awaitingDeposit ||
    (/\b(deposit|fund|top\s*up|add\s+(money|naira|ngn|funds))\b/i.test(lower) &&
      !/\b(withdraw|cash\s*out|send to)\b/i.test(lower))
  ) {
    const m = prompt.match(/(\d[\d,]*(?:\.\d+)?)\s*(k)?/i);
    if (!m) {
      return empty(
        'How much Naira would you like to deposit? (For example **₦5,000**, or open Deposit for all 10 African countries.)'
      );
    }
    const baseNum = Number(m[1].replace(/,/g, ''));
    const amountNgn = Math.max(100, Math.round(m[2] ? baseNum * 1000 : baseNum));
    const token: 'tUSDT' | 'MEC' = /\bmec\b/i.test(prompt) ? 'MEC' : 'tUSDT';
    return empty(
      `Prepared your **₦${amountNgn.toLocaleString('en-US')}** deposit below.`,
      'deposit_fiat',
      { amount_ngn: amountNgn, token }
    );
  }

  // 8. Spend limits / policy
  if (
    /\b(spend\s*limit|spending\s*limit|daily\s*cap|per[\s-]*(tx|payment)\s*(limit|cap)|policy|guardrail)\b/i.test(
      lower
    ) &&
    !/\b(send|pay|transfer|0x[a-f0-9]{40})\b/i.test(lower)
  ) {
    const m = prompt.match(/(\d[\d,]*)/);
    const maxTx = m ? Math.max(1, Math.round(Number(m[1].replace(/,/g, '')))) : ctx.maxPerTx;
    const daily = Math.max(ctx.dailyCap, maxTx * 3);
    return empty(
      `I drafted an on-chain spend limit of **${maxTx} tUSDT** per payment and **${daily} tUSDT** per 24 hours. Review and confirm below.`,
      'policy',
      { policy_max_per_tx: maxTx, policy_daily_cap: daily }
    );
  }

  // 9. Claim @handle
  if (
    /\b(claim|register|create|set|link|bind|reserve)\b.*\b(handle|tag|username|@\w+)\b/i.test(lower) &&
    !/\b(send|pay|transfer|withdraw)\b/i.test(lower)
  ) {
    const tagMatch = prompt.match(/@([a-zA-Z0-9_]{3,20})/);
    return empty(
      'Link a memorable **@tag** to your wallet and ME ID below so anyone can pay you by name.',
      'handle_claim',
      { suggested_handle: tagMatch ? tagMatch[1].toLowerCase() : null }
    );
  }

  // 10. Create / open shop
  if (/\b(my\s*shop|create\s*(a\s*)?shop|storefront|qr\s*till)\b/i.test(lower)) {
    return empty(
      'Create a 1-minute storefront, upload products, and accept local currency or crypto right from **My Shop** below.',
      'open_shop'
    );
  }

  // 11. Actual payment / cashout / escrow / address attempt
  const looksLikePayment =
    /\b(pay|send|transfer|withdraw|cash\s*out|split|subscribe|monthly|weekly|daily|escrow)\b/i.test(
      lower
    ) ||
    /@[a-z0-9_.-]{2,}/i.test(lower) ||
    /0x[a-fA-F0-9]{40}/.test(prompt) ||
    /me1[a-z0-9]{20,}/i.test(prompt);

  if (looksLikePayment) {
    return empty('Review the details below before confirming.', 'escrow_proposal', {
      escrow_prompt: prompt,
    });
  }

  // 12. Anything else / conversational fallback — NEVER trigger a fake smart-contract block!
  return empty(
    'I can help with TekPay payments, deposits, withdrawals, balances, and spend limits. Try something like **Deposit ₦5,000**, **Send 10 tUSDT to @kola**, or ask **What is today\'s live rate?**'
  );
}

export async function POST(req: NextRequest) {
  const limited = checkSwitchRateLimit(req, 'ai', 25, 60_000);
  if (limited) return limited;

  let body: {
    prompt?: string;
    history?: OpenServChatHistoryTurn[];
    walletAddress?: string | null;
    currency?: string;
    tUsdtBalance?: string;
    mecBalance?: string;
    agentMaxPerTx?: number;
    agentDailyCap?: number;
    requireVerifiedMeId?: boolean;
    localContacts?: LocalContactInput[];
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid request body.' },
      { status: 400 }
    );
  }

  const prompt = String(body.prompt || '').trim().slice(0, 1200);
  if (!prompt) {
    return NextResponse.json(
      { ok: false, error: 'Please type a message.' },
      { status: 400 }
    );
  }

  const history: OpenServChatHistoryTurn[] = Array.isArray(body.history)
    ? body.history
        .filter(
          (m) =>
            m &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.text === 'string' &&
            m.text.trim().length > 0
        )
        .slice(-14)
        .map((m) => ({
          role: m.role,
          text: m.text.trim().slice(0, 600),
        }))
    : [];

  const localContacts: LocalContactInput[] = Array.isArray(body.localContacts)
    ? body.localContacts.slice(0, 40)
    : [];

  try {
    const [fx, relayer] = await Promise.all([
      getLiveFxRates(),
      getBscAutoBridgeRelayerStatus().catch(() => ({
        configured: false,
        ready: false,
        address: null,
        bnbBalance: null,
      })),
    ]);

    const ngnPerUsd = Number((fx.rates.NGN || 1514).toFixed(2));
    const mecBalance = String(body.mecBalance || '0.00');
    const tUsdtBalance = String(body.tUsdtBalance || '0.00');
    const totalUsd =
      (Number(tUsdtBalance) || 0) + (Number(mecBalance) || 0) * fx.mecUsdPrice;
    const maxPerTx = Math.max(1, Number(body.agentMaxPerTx) || 100);
    const dailyCap = Math.max(maxPerTx, Number(body.agentDailyCap) || 300);

    const nowLagos = new Date().toLocaleString('en-NG', {
      timeZone: 'Africa/Lagos',
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    const context: OpenServLiveContext = {
      nowLagos,
      signedIn: Boolean(body.walletAddress),
      walletAddress: body.walletAddress || null,
      currency: String(body.currency || 'USD'),
      tUsdtBalance,
      mecBalance,
      totalUsd,
      ngnPerUsd,
      switchOnrampRate: fx.switchOnrampRate ?? null,
      switchOfframpRate: fx.switchOfframpRate ?? null,
      switchLiveConfigured: isSwitchConfigured(),
      autoBridgeReady: Boolean(relayer.ready),
      maxPerTx,
      dailyCap,
      requireVerifiedMeId: body.requireVerifiedMeId !== false,
      verifiedHandles: listAllHandles()
        .filter((h) => h.verified)
        .map((h) => ({
          handle: h.handle,
          displayName: h.displayName,
          kind: h.kind,
        })),
      localContacts: localContacts.map((c) => ({
        alias: c.alias,
        displayName: c.displayName,
      })),
      shops: listAllMerchantShops().map((s) => ({ name: s.name, slug: s.slug })),
    };

    let decision: OpenServStructuredReply;
    let engine: 'openserv' | 'fallback' = 'fallback';
    let model: string | null = null;

    if (getOpenServConfig().configured) {
      const servRes = await askOpenServChat({ prompt, history, context });
      if (servRes.ok) {
        decision = servRes.data;
        engine = 'openserv';
        model = servRes.model;
      } else if (servRes.refusal) {
        return NextResponse.json({
          ok: true,
          reply: servRes.refusal,
          card: null,
          engine: 'openserv',
          fxRateNgnPerUsd: ngnPerUsd,
        });
      } else {
        console.warn('[api/ai/chat] OpenServ unavailable, using fallback:', servRes.error);
        decision = buildFallbackConversationalDecision(prompt, history, context);
      }
    } else {
      decision = buildFallbackConversationalDecision(prompt, history, context);
    }

    // Materialize structured card with DETERMINISTIC server-side ME ID & spend-cap guards
    let reply = decision.reply;
    let card: ServerChatCard | null = null;

    switch (decision.action_type) {
      case 'none': {
        card = null;
        break;
      }

      case 'balance': {
        card = {
          type: 'balance',
          totalUsd,
          tUsdtBalance,
          mecBalance,
          ngnPerUsd,
        };
        break;
      }

      case 'deposit_fiat': {
        const amountNgn = Math.max(100, Math.round(Number(decision.amount_ngn || 0)));
        if (amountNgn >= 100 && decision.amount_ngn && decision.amount_ngn > 0) {
          const token: 'tUSDT' | 'MEC' = decision.token === 'MEC' ? 'MEC' : 'tUSDT';
          card = {
            type: 'deposit',
            amountNgn,
            estimatedUsdt: Number((amountNgn / ngnPerUsd).toFixed(2)),
            ngnPerUsd,
            token,
          };
        }
        break;
      }

      case 'deposit_crypto': {
        card = {
          type: 'crypto_deposit',
          initialAsset: decision.crypto_asset || 'tUSDT',
          initialBridgeChain: decision.bridge_chain || 'bsc',
        };
        break;
      }

      case 'open_deposit': {
        card = {
          type: 'navigate',
          target: 'deposit',
          label: 'Open Live Deposit (10 African Countries)',
          detail: 'Nigeria Bank Transfer · Mobile Money across 9 countries · BNB & TRON',
        };
        break;
      }

      case 'open_withdraw': {
        card = {
          type: 'navigate',
          target: 'withdraw',
          label: 'Open Withdraw to Bank',
          detail: 'Live Switch payouts to 300+ Nigerian banks or crypto wallets',
        };
        break;
      }

      case 'open_shop': {
        card = {
          type: 'navigate',
          target: 'shop',
          label: 'Open My Shop',
          detail: 'Create a storefront, add items, and accept local currency or crypto',
        };
        break;
      }

      case 'handle_claim': {
        card = {
          type: 'handle_claim',
          suggestedHandle: decision.suggested_handle
            ? decision.suggested_handle.replace(/^@/, '').toLowerCase()
            : undefined,
        };
        break;
      }

      case 'policy': {
        const nextMax = Math.max(
          1,
          Math.round(Number(decision.policy_max_per_tx || maxPerTx))
        );
        const nextDaily = Math.max(
          nextMax,
          Math.round(Number(decision.policy_daily_cap || Math.max(dailyCap, nextMax * 3)))
        );
        card = {
          type: 'policy',
          suggestedMaxPerTx: nextMax,
          suggestedDailyCap: nextDaily,
        };
        break;
      }

      case 'cashout': {
        const token: 'tUSDT' | 'MEC' = decision.token === 'MEC' ? 'MEC' : 'tUSDT';
        const rawNgn = Number(decision.amount_ngn || 0);
        const rawCrypto = Number(decision.amount_crypto || 0);
        if (rawNgn > 0 || rawCrypto > 0) {
          const amountNgn =
            rawNgn > 0 ? Math.round(rawNgn) : Math.round(rawCrypto * ngnPerUsd);
          const tokenAmount =
            rawCrypto > 0
              ? rawCrypto.toFixed(2)
              : (amountNgn / ngnPerUsd).toFixed(2);
          const acct =
            decision.account_number && /^\d{10}$/.test(decision.account_number.trim())
              ? decision.account_number.trim()
              : undefined;
          card = {
            type: 'cashout',
            amountNgn,
            tokenAmount,
            token,
            ngnPerUsd,
            accountNumber: acct,
            bankHint: decision.bank_hint || undefined,
          };
        }
        break;
      }

      case 'p2p_send':
      case 'recurring':
      case 'escrow_proposal': {
        const syntheticPrompt =
          decision.action_type === 'escrow_proposal' && decision.escrow_prompt
            ? decision.escrow_prompt
            : decision.action_type === 'recurring' &&
                decision.recipient &&
                decision.amount_crypto
              ? `Pay ${decision.amount_crypto} ${decision.token || 'tUSDT'} ${decision.frequency || 'monthly'} to ${decision.recipient}${decision.max_cap ? ` max ${decision.max_cap}` : ''}`
              : decision.action_type === 'p2p_send' &&
                  decision.recipient &&
                  decision.amount_crypto
                ? `Send ${decision.amount_crypto} ${decision.token || 'tUSDT'} to ${decision.recipient}`
                : prompt;

        const targetToken =
          decision.recipient || extractRecipientTokenFromPrompt(syntheticPrompt);
        const resolvedRecipient = await resolveRecipientDeterministically(
          targetToken,
          localContacts
        );

        const proposal = parseAndScreenPaymentPrompt(syntheticPrompt, {
          agentMaxPerTx: maxPerTx,
          agentDailyCap: dailyCap,
          ngnPerUsd,
          resolvedRecipient,
        });

        if (proposal.verdict === 'BLOCKED_BY_GUARD') {
          reply = `I stopped this payment for your safety. ${
            !proposal.recipientVerified
              ? 'The destination address does not have a verified ME ID.'
              : `It exceeds your on-chain spend cap (${maxPerTx} tUSDT/tx · ${dailyCap} tUSDT/day).`
          } Nothing left your wallet.`;
          card = { type: 'proposal', proposal };
        } else if (proposal.kind === 'naira_cashout') {
          const amountNgn = proposal.fiatAmount
            ? Math.round(proposal.fiatAmount)
            : Math.round(proposal.amount * ngnPerUsd);
          card = {
            type: 'cashout',
            amountNgn,
            tokenAmount: proposal.amount.toFixed(2),
            token: proposal.token,
            ngnPerUsd,
            accountNumber: proposal.nuban?.accountNumber,
            bankHint: proposal.nuban?.bankHint,
          };
        } else if (proposal.kind === 'subscription' || decision.action_type === 'recurring') {
          const freq =
            decision.frequency || proposal.recurring?.frequency || 'monthly';
          const cap =
            decision.max_cap ||
            proposal.recurring?.maxCap ||
            Number((proposal.amount * 1.25).toFixed(2));
          card = {
            type: 'recurring',
            recipientName: proposal.recipientName,
            recipientHandle: proposal.recipientHandle,
            recipientWallet: proposal.recipientWallet,
            recipientVerified: proposal.recipientVerified,
            amount: proposal.amount,
            token: proposal.token,
            frequency: freq,
            maxCap: cap,
          };
        } else if (proposal.kind === 'p2p_send') {
          if (engine === 'fallback') {
            reply = proposal.recipientVerified
              ? `**${proposal.recipientHandle ? `@${proposal.recipientHandle}` : proposal.recipientName}** is ME ID verified. Review your **${proposal.amount} ${proposal.token}** transfer below.`
              : `Heads up: this wallet has no verified ME ID on ME Hub. Review the warning below before confirming manually.`;
          }
          card = {
            type: 'p2p',
            recipientName: proposal.recipientName,
            recipientHandle: proposal.recipientHandle,
            recipientWallet: proposal.recipientWallet,
            recipientMeId: proposal.recipientMeId,
            recipientMeAddress: proposal.recipientMeAddress,
            recipientVerified: proposal.recipientVerified,
            recipientVerifiedNetwork: proposal.recipientVerifiedNetwork,
            amount: proposal.amount,
            token: proposal.token,
          };
        } else {
          card = { type: 'proposal', proposal };
        }
        break;
      }
    }

    return NextResponse.json({
      ok: true,
      reply,
      card,
      engine,
      model,
      fxRateNgnPerUsd: ngnPerUsd,
    });
  } catch (err) {
    console.error('[api/ai/chat] Failed:', err);
    return NextResponse.json(
      {
        ok: false,
        error: 'Sorry, I could not process that just now. Nothing has been sent. Please try again.',
      },
      { status: 502 }
    );
  }
}
