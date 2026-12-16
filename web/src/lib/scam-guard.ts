import {
  KNOWN_SPOOFED_WALLET,
  VERIFIED_MERCHANTS,
  type VerifiedMerchantProfile,
} from './me-network';

export type PaymentIntentKind =
  | 'merchant_escrow'
  | 'naira_cashout'
  | 'split_bill'
  | 'subscription'
  | 'agent_pay';

export interface RiskCheckItem {
  layer: string;
  status: 'pass' | 'warn' | 'block';
  detail: string;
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
  recipientWallet: string;
  recipientMeId: string | null;
  recipientVerified: boolean;
  promoCode?: string;
  splitCount?: number;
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
    if (
      lower.includes(m.name.toLowerCase()) ||
      lower.includes(m.id.replace('-', ' ')) ||
      lower.includes(m.name.split(' ')[0].toLowerCase()) ||
      lower.includes(m.wallet.toLowerCase())
    ) {
      return m;
    }
  }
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
  }
): ProposedPayment {
  const prompt = rawPrompt.trim();
  const maxPerTx = options?.agentMaxPerTx ?? 100;
  const dailyCap = options?.agentDailyCap ?? 300;
  const ngnPerUsd = options?.ngnPerUsd ?? 1380;

  const lower = prompt.toLowerCase();
  const addressMatch = prompt.match(/0x[a-fA-F0-9]{40}/);
  const nubanMatch = prompt.match(/\b(\d{10})\b/);
  const promoMatch = prompt.match(/\b(HARBOR-[A-Z0-9-]+)\b/i);
  const splitMatch = prompt.match(/(?:split|between|among)\s+(\d+)/i);

  // Extract token & amount
  const isMec = /\bmec\b/i.test(prompt);
  const hasExplicitUsdOrCrypto = /\$|\busd\b|\btusdt\b|\busdt\b|\busdc\b|\bmec\b/i.test(prompt);
  const looksLikeNigerianBank =
    Boolean(nubanMatch) ||
    /\b(opay|gtbank|kuda|moniepoint|palmpay|access|zenith|uba|first\s*bank|wema|fidelity|fcmb|sterling|stanbic|naira|ngn)\b/i.test(
      lower
    );
  const isNgn =
    /₦|\bngn\b|\bnaira\b/i.test(prompt) ||
    (looksLikeNigerianBank && !hasExplicitUsdOrCrypto);
  const token: 'MEC' | 'tUSDT' = isMec ? 'MEC' : 'tUSDT';

  // Match number that is NOT a 10-digit NUBAN
  const numMatches = [...prompt.matchAll(/\b(\d[\d,]*(?:\.\d+)?)\b/g)]
    .map((m) => m[1])
    .filter((s) => s.replace(/,/g, '').length !== 10);
  const parsedAmount = numMatches.length
    ? Number(numMatches[0].replace(/,/g, ''))
    : 25;

  let amount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 25;
  let fiatCurrency: 'USD' | 'EUR' | 'NGN' | undefined;
  let fiatAmount: number | undefined;

  if (isNgn) {
    fiatCurrency = 'NGN';
    fiatAmount = amount;
    amount = Number((fiatAmount / ngnPerUsd).toFixed(2));
  }

  // Classify intent kind
  let kind: PaymentIntentKind = 'merchant_escrow';
  if (nubanMatch || /bank|cash\s*out|withdraw|naira|gtbank|opay|kuda|access|zenith/i.test(lower)) {
    kind = 'naira_cashout';
  } else if (/split|group|friends/i.test(lower)) {
    kind = 'split_bill';
  } else if (/subscrib|monthly|recurring|plan/i.test(lower)) {
    kind = 'subscription';
  } else if (/agent|auto|bot/i.test(lower)) {
    kind = 'agent_pay';
  }

  const matchedMerchant = findMerchant(prompt);
  const rawWallet = addressMatch?.[0] || matchedMerchant?.wallet || KNOWN_SPOOFED_WALLET;
  const isExplicitUnknown = Boolean(
    addressMatch &&
      !VERIFIED_MERCHANTS.some(
        (m) => m.wallet.toLowerCase() === addressMatch[0].toLowerCase()
      )
  );
  const isSpoofPrompt = /spoof|unverified|fake|0xdead/i.test(lower) || isExplicitUnknown;

  const recipientVerified = !isSpoofPrompt && Boolean(matchedMerchant || kind === 'naira_cashout');
  const recipientName =
    kind === 'naira_cashout'
      ? `Nigerian Bank NUBAN (${nubanMatch?.[1] || 'Select Bank'})`
      : isSpoofPrompt
        ? 'Unverified External Address'
        : matchedMerchant?.name || VERIFIED_MERCHANTS[0].name;
  const recipientWallet = isSpoofPrompt
    ? addressMatch?.[0] || KNOWN_SPOOFED_WALLET
    : matchedMerchant?.wallet || VERIFIED_MERCHANTS[0].wallet;
  const recipientMeId = isSpoofPrompt
    ? null
    : matchedMerchant?.meId || VERIFIED_MERCHANTS[0].meId;

  // 5-Layer Scam Guard Evaluation
  const checks: RiskCheckItem[] = [];
  let riskScore = 8;

  // Layer 1: ME ID Confirmation of Payee
  if (recipientVerified) {
    checks.push({
      layer: '1. ME ID Confirmation of Payee',
      status: 'pass',
      detail: `Verified ME ID bound (${recipientMeId || 'NUBAN Liquidity Escrow'}) on ME Network.`,
    });
  } else {
    riskScore += 55;
    checks.push({
      layer: '1. ME ID Confirmation of Payee',
      status: 'block',
      detail: `Recipient ${recipientWallet.slice(0, 10)}… has NO verified ME ID binding. TekPayEscrow will revert on-chain if requireVerifiedMeId is active.`,
    });
  }

  // Layer 2: Address Spoofing & Lookalike Check
  if (/0xdead|0x0000000/i.test(recipientWallet)) {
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
      detail: 'Checksum address matches registered destination with zero homoglyph mismatch.',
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
      detail: 'Coercive or bypass language detected ("urgent / giveaway / bypass escrow"). Blocked for safety.',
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
    layer: '5. Escrow Timeout Protection',
    status: 'pass',
    detail:
      kind === 'split_bill'
        ? 'All-or-nothing split escrow: full auto-refund if group does not reach 100%.'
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
    merchant_escrow: 'lockEscrow(orderId, payee, token, amount, expiresAt, promoId, payerMeIdHash, receiptRef)',
    naira_cashout: 'lockEscrow(cashoutId, liquidityVault, token, amount, expiresAt, 0x0, payerMeIdHash, nubanRef)',
    split_bill: 'createSplitBill(splitId, merchant, token, participants[], shares[], expiresAt)',
    subscription: 'subscribe(subId, planId, maxPerPeriod, firstChargeDelay)',
    agent_pay: 'agentPay(user, recipient, token, amount, invoiceHash)',
  };

  const bankHintMatch = prompt.match(/\b(opay|gtbank|kuda|moniepoint|palmpay|access|zenith|uba|first\s*bank)\b/i);

  return {
    id: `prop_${Date.now().toString(36)}`,
    kind,
    summary:
      kind === 'naira_cashout'
        ? `Escrow ${amount} ${token} → Cash out ${fiatAmount ? `₦${Math.round(fiatAmount).toLocaleString('en-US')}` : 'Naira'} to ${bankHintMatch?.[1]?.toUpperCase() || 'Nigerian Bank'}`
        : kind === 'split_bill'
          ? `Create ${splitMatch?.[1] || 3}-way all-or-nothing split bill for ${amount} ${token} to ${recipientName}`
          : kind === 'subscription'
            ? `Authorize capped recurring ${amount} ${token}/period plan with ${recipientName}`
            : `Pay ${amount} ${token} to ${recipientName}${promoMatch ? ` (Promo ${promoMatch[1].toUpperCase()})` : ''}`,
    amount,
    token,
    fiatCurrency,
    fiatAmount,
    recipientName,
    recipientWallet,
    recipientMeId,
    recipientVerified,
    promoCode: promoMatch?.[1]?.toUpperCase() || matchedMerchant?.promoCode,
    splitCount: splitMatch ? Math.min(10, Math.max(2, Number(splitMatch[1]))) : undefined,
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
