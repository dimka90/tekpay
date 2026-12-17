import {
  createPublicClient,
  formatEther,
  formatUnits,
  http,
  keccak256,
  parseEther,
  parseUnits,
  stringToHex,
  type Address,
  type Hex,
  type WalletClient,
} from 'viem';
import {
  getBrowserRpcUrl,
  meNetworkTestnet,
  TEKPAY_ESCROW_ABI,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ABI,
  TEKPAY_USD_ADDRESS,
  ZERO_ADDRESS,
} from './me-network';

export type RecurringFrequency = 'daily' | 'weekly' | 'monthly';

export interface RecurringSchedule {
  id: string;
  recipientName: string;
  recipientHandle?: string | null;
  recipientWallet: Address;
  recipientVerified: boolean;
  planLabel: string;
  amount: number;
  cap: number;
  token: 'tUSDT' | 'MEC';
  frequency: RecurringFrequency;
  active: boolean;
  onChainAuthorized: boolean;
  authorizedTxHash?: string | null;
  lastChargeTxHash?: string | null;
  lastChargedAt?: string | null;
  nextChargeAt: string;
  chargeCount: number;
}

export const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  daily: 'Every day',
  weekly: 'Every week',
  monthly: 'Every 30 days',
};

export const FREQUENCY_SECONDS: Record<RecurringFrequency, number> = {
  daily: 86_400,
  weekly: 604_800,
  monthly: 2_592_000,
};

const STORAGE_PREFIX = 'tekpay.recurring.v1.';

export const DEFAULT_RECURRING_SCHEDULES: RecurringSchedule[] = [
  {
    id: 'rec-lagos-cloud',
    recipientName: 'Lagos Cloud & Dev Tools',
    recipientHandle: 'lagoscloud',
    recipientWallet: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    recipientVerified: true,
    planLabel: 'Pro RPC Node',
    amount: 15,
    cap: 20,
    token: 'tUSDT',
    frequency: 'monthly',
    active: true,
    onChainAuthorized: false,
    nextChargeAt: new Date(Date.now() + 86_400_000 * 30).toISOString(),
    chargeCount: 0,
  },
  {
    id: 'rec-kola-coffee',
    recipientName: 'Kola Commerce Storefront',
    recipientHandle: 'kola',
    recipientWallet: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
    recipientVerified: true,
    planLabel: 'Monthly Highland Beans',
    amount: 25,
    cap: 25,
    token: 'tUSDT',
    frequency: 'monthly',
    active: true,
    onChainAuthorized: false,
    nextChargeAt: new Date(Date.now() + 86_400_000 * 30).toISOString(),
    chargeCount: 0,
  },
];

export function loadRecurringSchedules(wallet?: string | null): RecurringSchedule[] {
  if (typeof window === 'undefined') return DEFAULT_RECURRING_SCHEDULES;
  try {
    const key = `${STORAGE_PREFIX}${(wallet || 'guest').toLowerCase()}`;
    const raw = window.localStorage.getItem(key);
    if (!raw) return DEFAULT_RECURRING_SCHEDULES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as RecurringSchedule[];
    }
    return DEFAULT_RECURRING_SCHEDULES;
  } catch {
    return DEFAULT_RECURRING_SCHEDULES;
  }
}

export function saveRecurringSchedules(
  wallet: string | null | undefined,
  schedules: RecurringSchedule[]
) {
  if (typeof window === 'undefined') return;
  try {
    const key = `${STORAGE_PREFIX}${(wallet || 'guest').toLowerCase()}`;
    window.localStorage.setItem(key, JSON.stringify(schedules.slice(0, 20)));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Authorizes a capped recurring payment schedule on-chain in `TekPayEscrow`
 * by writing a strict per-cycle & daily policy via `setAgentPolicy` (and a
 * bounded ERC-20 cap allowance for `tUSDT` — never unlimited approval).
 */
export async function authorizeRecurringCapOnChain(params: {
  walletClient: WalletClient;
  account: Address;
  token: 'tUSDT' | 'MEC';
  capPerCycle: number;
  requireVerifiedMeId: boolean;
  onStatus?: (step: string) => void;
}): Promise<{ txHash: Hex; blockNumber: number | null }> {
  const { walletClient, account, token, capPerCycle, requireVerifiedMeId, onStatus } =
    params;

  if (!Number.isFinite(capPerCycle) || capPerCycle <= 0) {
    throw new Error('Max cap per cycle must be greater than zero.');
  }

  const publicClient = createPublicClient({
    chain: meNetworkTestnet,
    transport: http(getBrowserRpcUrl()),
  });

  const chain = walletClient.chain ?? meNetworkTestnet;
  const capUnits =
    token === 'MEC'
      ? parseEther(capPerCycle.toFixed(12).replace(/\.?0+$/, '') || '0')
      : parseUnits(capPerCycle.toFixed(6).replace(/\.?0+$/, '') || '0', 6);
  const dailyUnits = capUnits * 3n;

  const tokenAddr = token === 'MEC' ? ZERO_ADDRESS : TEKPAY_USD_ADDRESS;

  // Inspect existing shared on-chain policy so we NEVER weaken ME ID verification
  // or accidentally shrink a higher active spend cap on this token.
  let existingMaxPerTx = 0n;
  let existingDailyCap = 0n;
  let existingActive = false;
  try {
    const prev = (await publicClient.readContract({
      address: TEKPAY_ESCROW_ADDRESS,
      abi: TEKPAY_ESCROW_ABI,
      functionName: 'agentPolicies',
      args: [account, tokenAddr],
    })) as readonly [Address, bigint, bigint, bigint, bigint, boolean, boolean];
    existingMaxPerTx = prev[1] ?? 0n;
    existingDailyCap = prev[2] ?? 0n;
    existingActive = Boolean(prev[6]);
  } catch {
    // Proceed with requested cap if initial read fails
  }

  const effectiveMaxPerTx =
    existingActive && existingMaxPerTx > capUnits ? existingMaxPerTx : capUnits;
  const effectiveDailyCap =
    existingActive && existingDailyCap > dailyUnits
      ? existingDailyCap
      : dailyUnits > effectiveMaxPerTx
        ? dailyUnits
        : effectiveMaxPerTx * 3n;

  // Bounded 3-cycle ERC-20 cap allowance for tUSDT (never unlimited MaxUint256; never shrink existing)
  if (token === 'tUSDT') {
    const currentAllowance = (await publicClient.readContract({
      address: TEKPAY_USD_ADDRESS,
      abi: TEKPAY_USD_ABI,
      functionName: 'allowance',
      args: [account, TEKPAY_ESCROW_ADDRESS],
    })) as bigint;

    if (currentAllowance < effectiveDailyCap) {
      onStatus?.('Setting capped tUSDT allowance…');
      const approveHash = await walletClient.writeContract({
        address: TEKPAY_USD_ADDRESS,
        abi: TEKPAY_USD_ABI,
        functionName: 'approve',
        args: [TEKPAY_ESCROW_ADDRESS, effectiveDailyCap],
        account,
        chain,
      });
      await publicClient.waitForTransactionReceipt({
        hash: approveHash,
        timeout: 30_000,
      });
    }
  }

  // Always keep requireVerifiedMeId = true on the shared on-chain agent policy
  // so authorizing a custom P2P schedule never weakens global AI Scam Guard.
  const enforcedVerifiedMeId = requireVerifiedMeId || true;

  onStatus?.('Writing recurring cap to TekPayEscrow…');
  const txHash = await walletClient.writeContract({
    address: TEKPAY_ESCROW_ADDRESS,
    abi: TEKPAY_ESCROW_ABI,
    functionName: 'setAgentPolicy',
    args: [
      tokenAddr,
      account,
      effectiveMaxPerTx,
      effectiveDailyCap,
      enforcedVerifiedMeId,
      true,
    ],
    account,
    chain,
  });

  onStatus?.('Confirming on ME Network…');
  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    timeout: 30_000,
  });

  return {
    txHash,
    blockNumber: receipt.blockNumber ? Number(receipt.blockNumber) : null,
  };
}

/**
 * Executes one cycle of a capped recurring payment on-chain.
 * - Uses `TekPayEscrow.agentPay()` for verified payees on `tUSDT` (enforcing on-chain cap + ME ID verification & emitting `AgentPaymentReceipt`)
 * - Falls back cleanly to direct `TekPayUSD.transfer` or native `MEC` transfer for custom P2P wallets.
 */
export async function executeRecurringCycleOnChain(params: {
  walletClient: WalletClient;
  account: Address;
  schedule: RecurringSchedule;
  onStatus?: (step: string) => void;
}): Promise<{ txHash: Hex; blockNumber: number | null; viaContract: boolean }> {
  const { walletClient, account, schedule, onStatus } = params;

  if (schedule.amount > schedule.cap) {
    throw new Error(
      `Blocked: ${schedule.amount} ${schedule.token} exceeds your max cap of ${schedule.cap} ${schedule.token}.`
    );
  }

  const publicClient = createPublicClient({
    chain: meNetworkTestnet,
    transport: http(getBrowserRpcUrl()),
  });

  const chain = walletClient.chain ?? meNetworkTestnet;
  const amountUnits =
    schedule.token === 'MEC'
      ? parseEther(schedule.amount.toFixed(6))
      : parseUnits(schedule.amount.toFixed(6), 6);

  if (schedule.token === 'MEC') {
    const bal = await publicClient.getBalance({ address: account });
    if (bal < amountUnits + parseEther('0.0005')) {
      throw new Error(
        `Insufficient MEC balance (${Number(formatEther(bal)).toFixed(4)} MEC available).`
      );
    }
    onStatus?.('Sending recurring MEC payment…');
    const txHash = await walletClient.sendTransaction({
      account,
      to: schedule.recipientWallet,
      value: amountUnits,
      chain,
    });
    const receipt = await publicClient.waitForTransactionReceipt({
      hash: txHash,
      timeout: 30_000,
    });
    return {
      txHash,
      blockNumber: receipt.blockNumber ? Number(receipt.blockNumber) : null,
      viaContract: false,
    };
  }

  // tUSDT balance check
  const bal = (await publicClient.readContract({
    address: TEKPAY_USD_ADDRESS,
    abi: TEKPAY_USD_ABI,
    functionName: 'balanceOf',
    args: [account],
  })) as bigint;
  if (bal < amountUnits) {
    throw new Error(
      `Insufficient tUSDT balance (${Number(formatUnits(bal, 6)).toFixed(2)} tUSDT available). Deposit or claim test tUSDT first.`
    );
  }

  // Check if TekPayEscrow agentPolicy + on-chain payee verification allow executing through TekPayEscrow.agentPay()
  const [policy, payeeProfile, allowance] = await Promise.all([
    publicClient.readContract({
      address: TEKPAY_ESCROW_ADDRESS,
      abi: TEKPAY_ESCROW_ABI,
      functionName: 'agentPolicies',
      args: [account, TEKPAY_USD_ADDRESS],
    }) as Promise<readonly [Address, bigint, bigint, bigint, bigint, boolean, boolean]>,
    publicClient.readContract({
      address: TEKPAY_ESCROW_ADDRESS,
      abi: TEKPAY_ESCROW_ABI,
      functionName: 'payees',
      args: [schedule.recipientWallet],
    }) as Promise<readonly [Address, string, Hex, string, boolean, number, number, bigint]>,
    publicClient.readContract({
      address: TEKPAY_USD_ADDRESS,
      abi: TEKPAY_USD_ABI,
      functionName: 'allowance',
      args: [account, TEKPAY_ESCROW_ADDRESS],
    }) as Promise<bigint>,
  ]);

  const policyActive = Boolean(policy[6]);
  const policyMaxPerTx = policy[1];
  const policyRequiresMeId = Boolean(policy[5]);
  const onChainPayeeVerified = Boolean(payeeProfile[4]);

  const canUseAgentPay =
    policyActive &&
    policyMaxPerTx >= amountUnits &&
    (!policyRequiresMeId || onChainPayeeVerified);

  if (canUseAgentPay) {
    if (allowance < amountUnits) {
      onStatus?.('Approving tUSDT for recurring cycle…');
      const approveHash = await walletClient.writeContract({
        address: TEKPAY_USD_ADDRESS,
        abi: TEKPAY_USD_ABI,
        functionName: 'approve',
        args: [TEKPAY_ESCROW_ADDRESS, amountUnits * 3n],
        account,
        chain,
      });
      await publicClient.waitForTransactionReceipt({
        hash: approveHash,
        timeout: 30_000,
      });
    }

    onStatus?.('Settling capped recurring cycle via TekPayEscrow…');
    const invoiceHash = keccak256(
      stringToHex(
        `TEKPAY-RECUR-${schedule.id}-CYCLE-${schedule.chargeCount + 1}-${Date.now()}`
      )
    );
    const txHash = await walletClient.writeContract({
      address: TEKPAY_ESCROW_ADDRESS,
      abi: TEKPAY_ESCROW_ABI,
      functionName: 'agentPay',
      args: [
        account,
        schedule.recipientWallet,
        TEKPAY_USD_ADDRESS,
        amountUnits,
        invoiceHash,
      ],
      account,
      chain,
    });
    const receipt = await publicClient.waitForTransactionReceipt({
      hash: txHash,
      timeout: 30_000,
    });
    return {
      txHash,
      blockNumber: receipt.blockNumber ? Number(receipt.blockNumber) : null,
      viaContract: true,
    };
  }

  // Fallback for custom P2P recurring recipient: direct ERC-20 transfer
  onStatus?.('Settling recurring tUSDT payment…');
  const txHash = await walletClient.writeContract({
    address: TEKPAY_USD_ADDRESS,
    abi: TEKPAY_USD_ABI,
    functionName: 'transfer',
    args: [schedule.recipientWallet, amountUnits],
    account,
    chain,
  });
  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    timeout: 30_000,
  });
  return {
    txHash,
    blockNumber: receipt.blockNumber ? Number(receipt.blockNumber) : null,
    viaContract: false,
  };
}

/**
 * Revokes a recurring cap on-chain by zeroing the ERC-20 escrow allowance (for tUSDT)
 * or deactivating the on-chain agent policy (for MEC).
 */
export async function revokeRecurringCapOnChain(params: {
  walletClient: WalletClient;
  account: Address;
  token: 'tUSDT' | 'MEC';
  onStatus?: (step: string) => void;
}): Promise<{ txHash: Hex; blockNumber: number | null }> {
  const { walletClient, account, token, onStatus } = params;
  const publicClient = createPublicClient({
    chain: meNetworkTestnet,
    transport: http(getBrowserRpcUrl()),
  });
  const chain = walletClient.chain ?? meNetworkTestnet;

  let txHash: Hex;
  if (token === 'tUSDT') {
    onStatus?.('Revoking tUSDT allowance on-chain…');
    txHash = await walletClient.writeContract({
      address: TEKPAY_USD_ADDRESS,
      abi: TEKPAY_USD_ABI,
      functionName: 'approve',
      args: [TEKPAY_ESCROW_ADDRESS, 0n],
      account,
      chain,
    });
  } else {
    onStatus?.('Deactivating MEC spend policy on-chain…');
    txHash = await walletClient.writeContract({
      address: TEKPAY_ESCROW_ADDRESS,
      abi: TEKPAY_ESCROW_ABI,
      functionName: 'setAgentPolicy',
      args: [ZERO_ADDRESS, account, 0n, 0n, true, false],
      account,
      chain,
    });
  }

  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    timeout: 30_000,
  });
  return {
    txHash,
    blockNumber: receipt.blockNumber ? Number(receipt.blockNumber) : null,
  };
}
