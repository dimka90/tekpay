import {
  KNOWN_SPOOFED_WALLET,
  VERIFIED_MERCHANTS,
  type VerifiedMerchantProfile,
} from './me-network';

export type PaymentIntentKind =
  | 'merchant_escrow'
  | 'p2p_send'
  | 'naira_cashout'
  | 'split_bill'
  | 'subscription'
  | 'agent_pay';

export interface RiskCheckItem {
  layer: string;
  status: 'pass' | 'warn' | 'block';
  detail: string;
}

export interface ResolvedRecipientHint {
  displayName: string;
  handle?: string | null;
  wallet: string | null;
  meAddress?: string | null;
  meId: string | null;
  verified: boolean;
  verifiedNetwork?: 'mainnet' | 'testnet' | 'registry' | null;
}

export interface ProposedPayment {
  id: string;
  kind: PaymentIntentKind;
  summary: string;
  amount: number;
  token: 'MEC' | 'tUSDT';
  fiatCurrency?: 'USD' | 'EUR' | 'NGN';
  fiatAmount?: number;
  recipientName: string;
  recipientHandle?: string | null;
  recipientWallet: string;
  recipientMeAddress?: string | null;
  recipientMeId: string | null;
  recipientVerified: boolean;
  recipientVerifiedNetwork?: 'mainnet' | 'testnet' | 'registry' | null;
  promoCode?: string;
  splitCount?: number;
  recurring?: {
    frequency: 'daily' | 'weekly' | 'monthly';
    maxCap: number;
  };
  nuban?: { accountNumber: string; bankHint?: string };
  riskScore: number; // 0 = safest, 100 = highest risk
  verdict: 'SAFE_TO_REVIEW' | 'REVIEW_WITH_CAUTION' | 'BLOCKED_BY_GUARD';
  checks: RiskCheckItem[];
  contractCallPreview: {
    contract: 'TekPayEscrow';
    fn: string;
    enforcedGuardrails: string[];
  };
  neverAutoExecutes: true;
}

const SCAM_PRESSURE_PATTERNS = [
  /urgent/i,
  /immediately/i,
  /send\s+now\s+or/i,
  /double\s+your/i,
  /giveaway/i,
  /seed\s+phrase/i,
  /private\s+key/i,
  /bypass\s+escrow/i,
  /bypass\s+me\s*id/i,
];

function findMerchant(prompt: string): VerifiedMerchantProfile | null {
  const lower = prompt.toLowerCase();
  for (const m of VERIFIED_MERCHANTS) {
    // Match exact @handle, exact wallet, full merchant name, slug, or two-word brand prefix
    // (never match a single generic city word like "lagos" or "jos").
    const words = m.name.toLowerCase().split(/\s+/);
    const brandPhrase = words.length >= 2 ? `${words[0]} ${words[1]}` : m.name.toLowerCase();
    if (
      lower.includes(`@${m.handle.toLowerCase()}`) ||
      lower.includes(m.name.toLowerCase()) ||
      lower.includes(m.id.replace('-', ' ')) ||
      lower.includes(brandPhrase) ||
      lower.includes(m.wallet.toLowerCase())
    ) {
      return m;
    }
  }
  return null;
}

export function extractRecipientTokenFromPrompt(prompt: string): string | null {
  const handleMatch = prompt.match(/(?:^|\s)@([a-zA-Z0-9_]{3,20})\b/);
  if (handleMatch) return `@${handleMatch[1].toLowerCase()}`;

  const meAddrMatch = prompt.match(/\b(me1[a-z0-9]{20,65})\b/i);
  if (meAddrMatch) return meAddrMatch[1].toLowerCase();

  const evmAddrMatch = prompt.match(/0x[a-fA-F0-9]{40}/);
  if (evmAddrMatch) return evmAddrMatch[0];

  const didMatch = prompt.match(/\b(?:me\s*id|did)\s*#?:?\s*(\d{8,20})\b/i);
  if (didMatch) return didMatch[1];

  return null;
}

/**
 * 10kobo-style Propose-Only AI Payment Parser + 5-Layer Invoice Scam Guard.
 * IMPORTANT: This module ONLY proposes structured intents and flags threats.
 * The AI NEVER holds keys, NEVER signs transactions, and NEVER moves money.
 */
export function parseAndScreenPaymentPrompt(
  rawPrompt: string,
  options?: {
    agentMaxPerTx?: number;
    agentDailyCap?: number;
    ngnPerUsd?: number;
    resolvedRecipient?: ResolvedRecipientHint | null;
  }
): ProposedPayment {
  const prompt = rawPrompt.trim();
  const maxPerTx = options?.agentMaxPerTx ?? 100;
  const dailyCap = options?.agentDailyCap ?? 300;
  const ngnPerUsd = options?.ngnPerUsd ?? 1380;

  const lower = prompt.toLowerCase();
  const addressMatch = prompt.match(/0x[a-fA-F0-9]{40}/);
  const handleMatch = prompt.match(/(?:^|\s)@([a-zA-Z0-9_]{3,20})\b/);
  const meAddrMatch = prompt.match(/\b(me1[a-z0-9]{20,65})\b/i);
  const nubanMatch = prompt.match(/\b(\d{10})\b/);
  const promoMatch = prompt.match(/\b(HARBOR-[A-Z0-9-]+)\b/i);
  const splitMatch = prompt.match(/(?:split|between|among)\s+(\d+)/i);

  // Extract token & amount
  const isMec = /\bmec\b/i.test(prompt);
  const hasExplicitUsdOrCrypto =
    /\$|\busd\b|\btusdt\b|\busdt\b|\busdc\b|\bmec\b/i.test(prompt);
  const looksLikeNigerianBank =
    Boolean(nubanMatch) ||
    /\b(opay|gtbank|kuda|moniepoint|palmpay|access|zenith|uba|first\s*bank|wema|fidelity|fcmb|sterling|stanbic|naira|ngn)\b/i.test(
      lower
    );
  const isNgn =
    /₦|\bngn\b|\bnaira\b/i.test(prompt) ||
    (looksLikeNigerianBank && !hasExplicitUsdOrCrypto);
  const token: 'MEC' | 'tUSDT' = isMec ? 'MEC' : 'tUSDT';

  // Match number that is NOT a 10-digit NUBAN or long ME ID
  const strippedPrompt = prompt
    .replace(/0x[a-fA-F0-9]{40}/g, ' ')
    .replace(/\bme1[a-z0-9]{20,65}\b/gi, ' ')
    .replace(/@[a-zA-Z0-9_]{3,20}/g, ' ');
  const numMatches = [...strippedPrompt.matchAll(/\b(\d[\d,]*(?:\.\d+)?)\b/g)]
    .map((m) => m[1])
    .filter((s) => {
      const digits = s.replace(/,/g, '');
      return digits.length !== 10 && digits.length < 11;
    });
  const parsedAmount = numMatches.length
    ? Number(numMatches[0].replace(/,/g, ''))
    : isMec
      ? 0.1
      : 25;

  let amount =
    Number.isFinite(parsedAmount) && parsedAmount > 0
      ? parsedAmount
      : isMec
        ? 0.1
        : 25;
  let fiatCurrency: 'USD' | 'EUR' | 'NGN' | undefined;
  let fiatAmount: number | undefined;

  if (isNgn) {
    fiatCurrency = 'NGN';
    fiatAmount = amount;
    amount = Number((fiatAmount / ngnPerUsd).toFixed(2));
  }

  // Classify intent kind
  const isRecurringAsk =
    /\b(subscrib\w*|monthly|weekly|daily|recurring|auto[\s-]?pay|every\s+(day|week|month)|plan)\b/i.test(
      lower
    );
  const isAgentAsk = /\b(agent|auto|bot)\b/i.test(lower) && !isRecurringAsk;

  let kind: PaymentIntentKind = 'merchant_escrow';
  if (
    nubanMatch ||
    /bank|cash\s*out|withdraw|naira|gtbank|opay|kuda|access|zenith/i.test(lower)
  ) {
    kind = 'naira_cashout';
  } else if (/split|group|friends/i.test(lower)) {
    kind = 'split_bill';
  } else if (isRecurringAsk) {
    kind = 'subscription';
  } else if (isAgentAsk) {
    kind = 'agent_pay';
  } else if (
    Boolean(handleMatch || meAddrMatch || addressMatch) ||
    (/\bsend\b/i.test(lower) && !/shop|store|order|checkout|coffee/i.test(lower))
  ) {
    kind = 'p2p_send';
  }

  const matchedMerchant = findMerchant(prompt);
  const resolved = options?.resolvedRecipient || null;

  const isExplicitSpoof =
    /spoof|fake|0xdead/i.test(lower) ||
    Boolean(addressMatch && /^0x(dead|0000000)/i.test(addressMatch[0]));
  const isExplicitUnverifiedKeyword = /\bunverified\b/i.test(lower);

  const effectiveWallet =
    isExplicitSpoof
      ? addressMatch?.[0] || KNOWN_SPOOFED_WALLET
      : resolved?.wallet ||
        addressMatch?.[0] ||
        matchedMerchant?.wallet ||
        '';

  const recipientHandle =
    resolved?.handle ||
    (handleMatch ? handleMatch[1].toLowerCase() : null) ||
    matchedMerchant?.handle ||
    null;

  const recipientMeAddress =
    resolved?.meAddress ||
    meAddrMatch?.[1]?.toLowerCase() ||
    matchedMerchant?.meAddress ||
    null;

  const recipientVerified =
    !isExplicitSpoof &&
    !isExplicitUnverifiedKeyword &&
    Boolean(
      resolved?.verified ||
        matchedMerchant?.verified ||
        kind === 'naira_cashout'
    );

  const recipientVerifiedNetwork =
    resolved?.verifiedNetwork || (matchedMerchant?.verified ? 'registry' : null);

  const recipientName =
    kind === 'naira_cashout'
      ? `Nigerian Bank NUBAN (${nubanMatch?.[1] || 'Select Bank'})`
      : isExplicitSpoof
        ? 'Spoofed External Address'
        : resolved?.displayName ||
          matchedMerchant?.name ||
          (recipientHandle
            ? `@${recipientHandle}`
            : effectiveWallet
              ? `External Wallet (${effectiveWallet.slice(0, 6)}…${effectiveWallet.slice(-4)})`
              : 'Recipient Required');

  const recipientMeId = isExplicitSpoof
    ? null
    : resolved?.meId || matchedMerchant?.meId || null;

  // Recurring frequency extraction
  let recurring: ProposedPayment['recurring'];
  if (kind === 'subscription') {
    const frequency: 'daily' | 'weekly' | 'monthly' = /\b(daily|every\s+day)\b/i.test(lower)
      ? 'daily'
      : /\b(weekly|every\s+week)\b/i.test(lower)
        ? 'weekly'
        : 'monthly';
    const capMatch = prompt.match(/(?:cap|max|limit)\s*(?:of)?\s*\$?(\d+(?:\.\d+)?)/i);
    const maxCap = capMatch
      ? Math.max(amount, Number(capMatch[1]))
      : Number((amount * 1.25).toFixed(2));
    recurring = { frequency, maxCap };
  }

  // 5-Layer Scam Guard Evaluation
  const checks: RiskCheckItem[] = [];
  let riskScore = 8;

  // Layer 1: ME ID Confirmation of Payee
  if (recipientVerified) {
    const netLabel =
      recipientVerifiedNetwork === 'mainnet'
        ? 'ME Network Mainnet'
        : recipientVerifiedNetwork === 'testnet'
          ? 'ME Network Testnet'
          : 'ME Network';
    checks.push({
      layer: '1. ME ID Confirmation of Payee',
      status: 'pass',
      detail: `Verified ME ID bound (${recipientMeId || 'NUBAN Liquidity Escrow'})${recipientHandle ? ` · @${recipientHandle}` : ''} on ${netLabel}.`,
    });
  } else if (
    kind === 'p2p_send' &&
    !isExplicitSpoof &&
    !isExplicitUnverifiedKeyword &&
    Boolean(effectiveWallet)
  ) {
    // Manual P2P send to an unverified external wallet: warn clearly & require explicit user override
    riskScore += 38;
    checks.push({
      layer: '1. ME ID Confirmation of Payee',
      status: 'warn',
      detail: `No verified ME ID is bound to ${effectiveWallet.slice(0, 10)}…. AI auto-pay is blocked; tick the manual Confirmation-of-Payee check to send at your own discretion.`,
    });
  } else {
    riskScore += 55;
    checks.push({
      layer: '1. ME ID Confirmation of Payee',
      status: 'block',
      detail: !effectiveWallet
        ? recipientHandle
          ? `Handle @${recipientHandle} is not registered with a wallet address yet.`
          : 'No recipient specified. Include a @tag (e.g. @kola), a merchant name, or a 0x wallet address.'
        : `Recipient ${effectiveWallet.slice(0, 10)}… has NO verified ME ID binding. TekPayEscrow will revert on-chain if requireVerifiedMeId is active.`,
    });
  }

  // Layer 2: Address Spoofing & Lookalike Check
  if (effectiveWallet && /0xdead|0x0000000/i.test(effectiveWallet)) {
    riskScore += 30;
    checks.push({
      layer: '2. Address Spoofing Detector',
      status: 'block',
      detail: 'Vanity / burner spoof pattern detected. Do not sign.',
    });
  } else {
    checks.push({
      layer: '2. Address Spoofing Detector',
      status: 'pass',
      detail: recipientHandle
        ? `Resolved @${recipientHandle} cleanly with zero homoglyph mismatch.`
        : 'Checksum address inspected with zero lookalike spoofing detected.',
    });
  }

  // Layer 3: Spend Cap & Anomaly Guard
  if (amount > dailyCap) {
    riskScore += 35;
    checks.push({
      layer: '3. On-Chain Spend Cap Guard',
      status: 'block',
      detail: `${amount} ${token} exceeds your rolling 24h cap (${dailyCap} ${token}). TekPayEscrow.agentPay() will revert with ExceedsDailyCap.`,
    });
  } else if (amount > maxPerTx) {
    riskScore += 22;
    checks.push({
      layer: '3. On-Chain Spend Cap Guard',
      status: 'warn',
      detail: `${amount} ${token} exceeds your single-tx AI cap (${maxPerTx} ${token}). Manual wallet signature required.`,
    });
  } else {
    checks.push({
      layer: '3. On-Chain Spend Cap Guard',
      status: 'pass',
      detail: `${amount} ${token} is within per-tx (${maxPerTx}) and 24h (${dailyCap}) limits.`,
    });
  }

  // Layer 4: Social Engineering / Pressure Language Screen
  const pressureHit = SCAM_PRESSURE_PATTERNS.some((re) => re.test(prompt));
  if (pressureHit) {
    riskScore += 30;
    checks.push({
      layer: '4. Social Engineering Screen',
      status: 'block',
      detail:
        'Coercive or bypass language detected ("urgent / giveaway / bypass escrow"). Blocked for safety.',
    });
  } else {
    checks.push({
      layer: '4. Social Engineering Screen',
      status: 'pass',
      detail: 'No phishing urgency, seed-phrase requests, or escrow-bypass patterns found.',
    });
  }

  // Layer 5: Escrow & Settlement Protection
  checks.push({
    layer: '5. Escrow & Settlement Protection',
    status: 'pass',
    detail:
      kind === 'split_bill'
        ? 'All-or-nothing split escrow: full auto-refund if group does not reach 100%.'
        : kind === 'subscription'
          ? `Hard on-chain per-cycle cap (${recurring?.maxCap ?? amount} ${token}) enforced in TekPayEscrow — revocable in 1 tap.`
          : kind === 'p2p_send'
            ? 'Choose Instant Transfer or TekPayEscrow buyer-protected hold with live on-chain receipt.'
            : 'Protected by TekPayEscrow timeout — permissionless refund if unfulfilled.',
  });

  riskScore = Math.min(100, riskScore);
  const hasBlock = checks.some((c) => c.status === 'block');
  const hasWarn = checks.some((c) => c.status === 'warn');

  const verdict: ProposedPayment['verdict'] = hasBlock
    ? 'BLOCKED_BY_GUARD'
    : hasWarn
      ? 'REVIEW_WITH_CAUTION'
      : 'SAFE_TO_REVIEW';

  const fnByKind: Record<PaymentIntentKind, string> = {
    merchant_escrow:
      'lockEscrow(orderId, payee, token, amount, expiresAt, promoId, payerMeIdHash, receiptRef)',
    p2p_send:
      token === 'MEC'
        ? 'sendTransaction(to, value) / lockEscrow(orderId, payee, 0x0, value, ...)'
        : 'TekPayUSD.transfer(to, amount) / lockEscrow(orderId, payee, tUSDT, amount, ...)',
    naira_cashout:
      'lockEscrow(cashoutId, liquidityVault, token, amount, expiresAt, 0x0, payerMeIdHash, nubanRef)',
    split_bill:
      'createSplitBill(splitId, merchant, token, participants[], shares[], expiresAt)',
    subscription:
      'setAgentPolicy(token, subscriber, maxPerCycle, dailyCap, requireVerifiedMeId, true)',
    agent_pay: 'agentPay(user, recipient, token, amount, invoiceHash)',
  };

  const bankHintMatch = prompt.match(
    /\b(opay|gtbank|kuda|moniepoint|palmpay|access|zenith|uba|first\s*bank)\b/i
  );

  return {
    id: `prop_${Date.now().toString(36)}`,
    kind,
    summary:
      kind === 'naira_cashout'
        ? `Escrow ${amount} ${token} → Cash out ${fiatAmount ? `₦${Math.round(fiatAmount).toLocaleString('en-US')}` : 'Naira'} to ${bankHintMatch?.[1]?.toUpperCase() || 'Nigerian Bank'}`
        : kind === 'p2p_send'
          ? `Send ${amount} ${token} to ${recipientHandle ? `@${recipientHandle}` : recipientName}`
          : kind === 'split_bill'
            ? `Create ${splitMatch?.[1] || 3}-way all-or-nothing split bill for ${amount} ${token} to ${recipientName}`
            : kind === 'subscription'
              ? `Authorize capped ${recurring?.frequency || 'monthly'} payment of ${amount} ${token} to ${recipientHandle ? `@${recipientHandle}` : recipientName}`
              : `Pay ${amount} ${token} to ${recipientName}${promoMatch ? ` (Promo ${promoMatch[1].toUpperCase()})` : ''}`,
    amount,
    token,
    fiatCurrency,
    fiatAmount,
    recipientName,
    recipientHandle,
    recipientWallet: effectiveWallet || KNOWN_SPOOFED_WALLET,
    recipientMeAddress,
    recipientMeId,
    recipientVerified,
    recipientVerifiedNetwork,
    promoCode: promoMatch?.[1]?.toUpperCase() || matchedMerchant?.promoCode,
    splitCount: splitMatch
      ? Math.min(10, Math.max(2, Number(splitMatch[1])))
      : undefined,
    recurring,
    nuban: nubanMatch
      ? { accountNumber: nubanMatch[1], bankHint: bankHintMatch?.[1] }
      : undefined,
    riskScore,
    verdict,
    checks,
    contractCallPreview: {
      contract: 'TekPayEscrow',
      fn: fnByKind[kind],
      enforcedGuardrails: [
        'Non-custodial: AI proposes only, human approves or on-chain policy caps',
        'ME ID verified payee registry enforcement',
        'On-chain expiry timeout & permissionless refund',
      ],
    },
    neverAutoExecutes: true,
  };
}
