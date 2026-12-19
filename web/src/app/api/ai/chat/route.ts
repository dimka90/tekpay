import { NextRequest, NextResponse } from 'next/server';
import { getBscAutoBridgeRelayerStatus } from '@/lib/bsc-auto-bridge';
import { getFastFxSnapshot } from '@/lib/fx-server';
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
import {
  findSwitchCountry,
  type SwitchCountryCode,
} from '@/lib/switch-countries';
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
      type: 'capabilities';
      ngnPerUsd: number;
    }
  | {
      type: 'live_rate';
      depositRate: number;
      withdrawRate: number | null;
    }
  | {
      type: 'balance';
      totalUsd: number;
      tUsdtBalance: string;
      mecBalance: string;
      ngnPerUsd: number;
    }
  | {
      type: 'deposit_ui';
      initialTab: 'live' | 'crypto' | 'testnet';
      initialCountry: SwitchCountryCode;
      initialAmount: number | null;
      switchConfigured: boolean;
      autoBridgeReady: boolean;
      ngnPerUsd: number;
    }
  | {
      type: 'withdraw_ui';
      switchConfigured: boolean;
      ngnPerUsd: number;
      initialAmountNgn: number | null;
      initialAmountUsdt: number | null;
      initialAccountNumber?: string;
      initialBankHint?: string;
    }
  | {
      type: 'quick_send';
      initialRecipient?: string;
      initialAmount?: string;
      initialToken?: 'tUSDT' | 'MEC';
      suggestedHandles: Array<{ handle: string; displayName: string }>;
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

function detectCountryFromText(lower: string): SwitchCountryCode {
  if (/\b(kenya|kes|m-?pesa)\b/i.test(lower)) return 'KE';
  if (/\b(ghana|ghs|telecel)\b/i.test(lower)) return 'GH';
  if (/\b(uganda|ugx)\b/i.test(lower)) return 'UG';
  if (/\b(tanzania|tzs|halopesa|tigo)\b/i.test(lower)) return 'TZ';
  if (/\b(rwanda|rwf)\b/i.test(lower)) return 'RW';
  if (/\b(zambia|zmw|zamtel)\b/i.test(lower)) return 'ZM';
  if (/\b(ivory|c[oô]te)\b/i.test(lower)) return 'CI';
  if (/\b(senegal|wave)\b/i.test(lower)) return 'SN';
  if (/\b(benin)\b/i.test(lower)) return 'BJ';
  return 'NG';
}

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
    country_code: null,
    deposit_tab: null,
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
      'Hey! I am Ask TekPay — tap any action below or tell me what you want to do.',
      'capabilities'
    );
  }
  if (/^(thanks|thank\s*you|ok|okay|alright|cool|nice|great|got\s*it|awesome|done)[!.? ]*$/i.test(lower)) {
    return empty(
      'You are welcome! If there is a payment ready above, tap to confirm it — or tell me what you would like to do next.'
    );
  }

  // 2. "What can you do" / capabilities / help -> Gen UI Capabilities Hub
  if (
    /\b(what\s+can\s+you\s+do|help|how\s+does\s+tekpay\s+work|who\s+are\s+you|features|capabilities|what\s+do\s+you\s+do)\b/i.test(
      lower
    )
  ) {
    return empty(
      'Here is everything you can do directly inside TekPay — tap any option below to start.',
      'capabilities'
    );
  }

  // 3. Exchange rate question -> Gen UI Live Rate & Converter
  if (
    /\b(exchange\s*rate|fx\s*rate|live\s*rate|today'?s.*rate|rate\s*today|what('?s|\s+is)\s+(the\s+)?(live\s+)?rate|how\s+much\s+is\s+(1\s+)?(dollar|usd|usdt))\b/i.test(
      lower
    ) &&
    !/\b(send|pay|deposit|withdraw|cash\s*out)\b/i.test(lower)
  ) {
    return empty(
      `Today's live rate is **${ngnFmt} / USDT** — calculate any amount or start right below.`,
      'live_rate'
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

  // 5. Crypto / BNB / TRON bridge deposit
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

  // 6. Any fiat deposit ("i want to deposit", "deposit 5000", "deposit from kenya") -> Gen UI Deposit Widget!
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
    const country = detectCountryFromText(lower);
    const m = prompt.match(/(\d[\d,]*(?:\.\d+)?)\s*(k)?/i);
    const amountNum = m
      ? Math.round(Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1))
      : null;
    const depositTab: 'live' | 'crypto' | 'testnet' = /\b(paystack|testnet)\b/i.test(lower)
      ? 'testnet'
      : 'live';
    return empty(
      'Choose your country and amount below to deposit straight into TekPay.',
      'deposit_ui',
      {
        country_code: country,
        deposit_tab: depositTab,
        amount_ngn: amountNum,
      }
    );
  }

  // 7. Withdraw / cashout ("i want to withdraw", "cash out 70k to bank") -> Gen UI Withdraw Widget!
  if (/\b(withdraw|cash\s*out|payout|send\s+to\s+(my\s+)?bank)\b/i.test(lower)) {
    const acctMatch = prompt.match(/\b(\d{10})\b/);
    const numMatch = prompt.match(/(?:₦|ngn\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k)?\s*(usdt|tusdt|usd|\$|ngn|naira)?/i);
    let amountNgn: number | null = null;
    let amountCrypto: number | null = null;
    if (numMatch && (!acctMatch || numMatch[1] !== acctMatch[1])) {
      const val = Number(numMatch[1].replace(/,/g, '')) * (numMatch[2] ? 1000 : 1);
      if (numMatch[3] && /usdt|tusdt|usd|\$/i.test(numMatch[3])) {
        amountCrypto = val;
      } else if (val >= 500 || /₦|ngn|naira|k/i.test(numMatch[0])) {
        amountNgn = Math.round(val);
      } else {
        amountCrypto = val;
      }
    }
    return empty(
      'Pick your bank and confirm the payout details right below.',
      'withdraw_ui',
      {
        amount_ngn: amountNgn,
        amount_crypto: amountCrypto,
        account_number: acctMatch ? acctMatch[1] : null,
      }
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

  // 11. Send intent missing recipient or amount -> Gen UI Quick Send Widget!
  if (
    /\b(send|pay|transfer)\b/i.test(lower) &&
    (!/@[a-z0-9_.-]{2,}|0x[a-fA-F0-9]{40}|me1[a-z0-9]{20,}/i.test(prompt) ||
      !/\d/.test(prompt))
  ) {
    const recipientMatch = prompt.match(/(@[a-z0-9_.-]{2,}|0x[a-fA-F0-9]{40}|me1[a-z0-9]{20,})/i);
    const numMatch = prompt.match(/(\d+(?:\.\d+)?)/);
    return empty(
      'Enter the recipient and amount below — I will verify their ME ID before anything leaves your wallet.',
      'quick_send',
      {
        recipient: recipientMatch ? recipientMatch[1] : null,
        amount_crypto: numMatch ? Number(numMatch[1]) : null,
      }
    );
  }

  // 12. Full payment / escrow / address attempt
  const looksLikePayment =
    /\b(pay|send|transfer|split|subscribe|monthly|weekly|daily|escrow)\b/i.test(lower) ||
    /@[a-z0-9_.-]{2,}/i.test(lower) ||
    /0x[a-fA-F0-9]{40}/.test(prompt) ||
    /me1[a-z0-9]{20,}/i.test(prompt);

  if (looksLikePayment) {
    return empty('Review the details below before confirming.', 'escrow_proposal', {
      escrow_prompt: prompt,
    });
  }

  // 13. Anything else -> polite Gen UI redirect
  return empty(
    'I can help with TekPay payments, deposits, withdrawals, balances, and spend limits. Tap any action below or tell me what you need.'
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
    mainnetUsdtBalance?: string;
    mainnetUsdcBalance?: string;
    mainnetMecBalance?: string;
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
      getFastFxSnapshot(1500),
      Promise.race([
        getBscAutoBridgeRelayerStatus().catch(() => ({
          configured: false,
          ready: false,
          address: null,
          bnbBalance: null,
        })),
        new Promise<{
          configured: boolean;
          ready: boolean;
          address: null;
          bnbBalance: null;
        }>((resolve) =>
          setTimeout(
            () =>
              resolve({
                configured: false,
                ready: false,
                address: null,
                bnbBalance: null,
              }),
            1200
          )
        ),
      ]),
    ]);

    const ngnPerUsd = Number((fx.rates.NGN || 1514).toFixed(2));
    const mecBalance = String(body.mecBalance || '0.00');
    const tUsdtBalance = String(body.tUsdtBalance || '0.00');
    const mainnetUsdtNum = Number(body.mainnetUsdtBalance || 0) || 0;
    const mainnetUsdcNum = Number(body.mainnetUsdcBalance || 0) || 0;
    const mainnetMecNum = Number(body.mainnetMecBalance || 0) || 0;
    const mainnetTotalUsd =
      mainnetUsdtNum + mainnetUsdcNum + mainnetMecNum * fx.mecUsdPrice;
    const testnetTotalUsd =
      (Number(tUsdtBalance) || 0) + (Number(mecBalance) || 0) * fx.mecUsdPrice;
    const totalUsd = mainnetTotalUsd > 0 ? mainnetTotalUsd : testnetTotalUsd;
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

    // Instant sub-100ms Gen UI fast-path for exact launcher clicks & crisp single intents
    const normPrompt = prompt.trim().toLowerCase().replace(/[?!.]+$/g, '').trim();
    const isInstantGenUiIntent =
      normPrompt === 'what can you do' ||
      normPrompt === 'help' ||
      normPrompt === 'i want to deposit' ||
      normPrompt === 'deposit' ||
      normPrompt === 'i want to withdraw' ||
      normPrompt === 'i want to withdraw to my bank' ||
      normPrompt === 'withdraw' ||
      normPrompt === 'cash out' ||
      normPrompt === 'check my balance' ||
      normPrompt === 'my balance' ||
      normPrompt === "what's today's live rate" ||
      normPrompt === "what is today's live rate" ||
      normPrompt === 'live rate' ||
      normPrompt === 'i want to send money' ||
      normPrompt === 'send money' ||
      normPrompt === 'open my shop' ||
      /^deposit\s+₦?\d[\d,]*$/i.test(normPrompt) ||
      /^withdraw\s+\d+(?:\.\d+)?\s*(?:usdt|tusdt)?\s*(?:to\s*bank)?$/i.test(normPrompt);

    if (isInstantGenUiIntent) {
      decision = buildFallbackConversationalDecision(prompt, history, context);
      engine = getOpenServConfig().configured ? 'openserv' : 'fallback';
      model = 'instant-gen-ui';
    } else if (getOpenServConfig().configured) {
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

      case 'capabilities': {
        card = {
          type: 'capabilities',
          ngnPerUsd,
        };
        break;
      }

      case 'live_rate': {
        card = {
          type: 'live_rate',
          depositRate: fx.switchOnrampRate || ngnPerUsd,
          withdrawRate: fx.switchOfframpRate ?? null,
        };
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

      case 'deposit_ui': {
        const resolvedCountry =
          findSwitchCountry(decision.country_code)?.code ||
          detectCountryFromText(prompt.toLowerCase());
        const tab: 'live' | 'crypto' | 'testnet' =
          decision.deposit_tab || 'live';
        const amt =
          typeof decision.amount_ngn === 'number' && decision.amount_ngn > 0
            ? decision.amount_ngn
            : null;
        card = {
          type: 'deposit_ui',
          initialTab: tab,
          initialCountry: resolvedCountry,
          initialAmount: amt,
          switchConfigured: context.switchLiveConfigured,
          autoBridgeReady: context.autoBridgeReady,
          ngnPerUsd,
        };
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

      case 'withdraw_ui': {
        const rawNgn =
          typeof decision.amount_ngn === 'number' && decision.amount_ngn > 0
            ? Math.round(decision.amount_ngn)
            : null;
        const rawCrypto =
          typeof decision.amount_crypto === 'number' && decision.amount_crypto > 0
            ? decision.amount_crypto
            : null;
        const acct =
          decision.account_number && /^\d{10}$/.test(decision.account_number.trim())
            ? decision.account_number.trim()
            : undefined;
        card = {
          type: 'withdraw_ui',
          switchConfigured: context.switchLiveConfigured,
          ngnPerUsd,
          initialAmountNgn: rawNgn,
          initialAmountUsdt: rawCrypto,
          initialAccountNumber: acct,
          initialBankHint: decision.bank_hint || undefined,
        };
        break;
      }

      case 'quick_send': {
        card = {
          type: 'quick_send',
          initialRecipient: decision.recipient || undefined,
          initialAmount:
            typeof decision.amount_crypto === 'number' && decision.amount_crypto > 0
              ? String(decision.amount_crypto)
              : undefined,
          initialToken: decision.token === 'MEC' ? 'MEC' : 'tUSDT',
          suggestedHandles: context.verifiedHandles.slice(0, 5).map((h) => ({
            handle: h.handle,
            displayName: h.displayName,
          })),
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
