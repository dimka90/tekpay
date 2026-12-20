export interface WalletErrorContext {
  chainName?: string;
  gasSymbol?: string;
}

/**
 * Converts verbose viem / MetaMask / Privy / EVM revert errors into clean,
 * consumer-friendly messages without ever exposing raw calldata, RPC arguments,
 * viem doc URLs, or version strings.
 */
export function formatWalletError(
  err: unknown,
  fallback = 'Transaction could not be completed. Please try again.',
  context?: WalletErrorContext
): string {
  if (!err) return fallback;

  const obj = typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const code = obj?.code ?? (obj?.cause as Record<string, unknown> | undefined)?.code;
  const shortMsg =
    typeof obj?.shortMessage === 'string' ? obj.shortMessage.trim() : '';
  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : shortMsg;
  const combined = `${shortMsg} ${rawMsg}`.trim();
  const cleanCandidate = (shortMsg || rawMsg)
    .split(/\b(?:Request Arguments|Contract Call|Details|Docs|Version):/i)[0]
    .replace(/\s+/g, ' ')
    .trim();

  // 1. User cancelled / rejected in wallet modal
  if (
    code === 4001 ||
    code === 'ACTION_REJECTED' ||
    /user rejected|user denied|rejected the request|user cancelled|user canceled|request rejected/i.test(
      combined
    )
  ) {
    return 'Transaction cancelled. Nothing left your wallet.';
  }

  // 2. Testnet faucet cooldown
  if (/cooldown|faucet.*wait|already claimed.*faucet|faucetcooldown/i.test(combined)) {
    return 'You already claimed test tUSDT recently. Try again in 1 hour, or deposit via Paystack.';
  }

  // 3. TekPayEscrow custom smart-contract guards
  if (/RecipientNotVerifiedMeId/i.test(combined)) {
    return 'Blocked on-chain: recipient does not have a verified ME ID.';
  }
  if (/ExceedsPerTxCap/i.test(combined)) {
    return 'Blocked on-chain: this amount exceeds your single-payment spend limit.';
  }
  if (/ExceedsDailyCap/i.test(combined)) {
    return 'Blocked on-chain: this payment exceeds your 24-hour spending limit.';
  }
  if (/PromoAlreadyClaimed/i.test(combined)) {
    return 'This ME ID has already claimed the 1-per-person welcome promo.';
  }
  if (/PromoExhausted|PromoInactive/i.test(combined)) {
    return 'This promo code is no longer active.';
  }
  if (/InsufficientReserve/i.test(combined)) {
    return 'Insufficient prepaid MEC reserve for this payment.';
  }

  // 4. Insufficient balance / gas (preserve chain-specific messages for BSC / TRON / ME Mainnet)
  if (
    /insufficient|exceeds balance|gas required exceeds|transfer amount exceeds balance|not enough.*gas/i.test(
      combined
    )
  ) {
    if (
      cleanCandidate &&
      cleanCandidate.length <= 200 &&
      /\b(BNB|BSC|BNB Smart Chain|BNB Chain|TRON|TRX|USDT|USDC)\b/i.test(cleanCandidate)
    ) {
      return cleanCandidate;
    }
    if (context?.gasSymbol && context.gasSymbol !== 'MEC') {
      return `Not enough ${context.gasSymbol} for ${context.chainName || 'network'} gas (or insufficient token balance).`;
    }
    return 'Not enough MEC for ME Network gas (or insufficient token balance). Deposit via Paystack for a free 0.01 MEC gas top-up.';
  }

  // 5. Chain switch / wallet disconnected (never overwrite BNB / TRON / Mainnet errors with Testnet)
  if (/chain.*mismatch|wrong network|switch.*chain|switching to|unrecognized chain/i.test(combined)) {
    if (
      cleanCandidate &&
      cleanCandidate.length <= 200 &&
      /\b(BNB|BSC|Chain ID 56|TRON|ME Network Mainnet|Chain ID 2404)\b/i.test(cleanCandidate)
    ) {
      return cleanCandidate;
    }
    const targetChain = context?.chainName || 'ME Network Testnet';
    return `Please approve switching your wallet to ${targetChain} and try again.`;
  }

  // 6. Network / RPC timeout
  if (/timeout|timed out|failed to fetch|network error|econnrefused|502|503/i.test(combined)) {
    const targetChain = context?.chainName || 'ME Network';
    return `${targetChain} took too long to respond. Please try again in a moment.`;
  }

  // 7. Cleanly strip verbose viem diagnostics ("Request Arguments:", "Contract Call:", "Docs:", "Version:")
  if (!cleanCandidate || /^execution reverted$/i.test(cleanCandidate)) {
    return fallback;
  }

  return cleanCandidate.length > 180 ? `${cleanCandidate.slice(0, 177)}…` : cleanCandidate;
}
