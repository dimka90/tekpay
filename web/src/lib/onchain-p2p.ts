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
  meNetworkMainnet,
  meNetworkTestnet,
  TEKPAY_ESCROW_ABI,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ABI,
  TEKPAY_USD_ADDRESS,
  ZERO_ADDRESS,
} from './me-network';

const ZERO_BYTES32 =
  '0x0000000000000000000000000000000000000000000000000000000000000000' as Hex;

export type P2PExecutionMode = 'direct' | 'escrow';

export interface P2PSendResult {
  txHash: Hex;
  blockNumber: number | null;
  orderId?: Hex;
  mode: P2PExecutionMode;
}

function toTokenUnits(amount: number, token: 'tUSDT' | 'MEC'): bigint {
  // Preserve full decimal precision cleanly without scientific notation
  if (token === 'MEC') {
    const str = amount.toFixed(12).replace(/\.?0+$/, '') || '0';
    return parseEther(str);
  }
  const str = amount.toFixed(6).replace(/\.?0+$/, '') || '0';
  return parseUnits(str, 6);
}

/**
 * Executes a real on-chain P2P payment (`MEC` native or `tUSDT` ERC-20) on ME Network,
 * either as an instant direct transfer or protected inside `TekPayEscrow.lockEscrow()`.
 *
 * When a 1-per-ME-ID promo applies in escrow mode:
 * - `amount` is the gross order amount passed to `lockEscrow(..., grossAmount, ...)`
 * - `netAmount` is the post-discount settlement amount checked against balance,
 *   approved for ERC-20, and passed as native `msg.value` (matching TekPayEscrow._pullFunds).
 */
export async function sendP2POnChain(params: {
  walletClient: WalletClient;
  account: Address;
  recipient: Address;
  token: 'tUSDT' | 'MEC';
  amount: number;
  netAmount?: number;
  mode: P2PExecutionMode;
  promoCode?: string;
  payerMeId?: string;
  memo?: string;
  onStatus?: (step: string) => void;
}): Promise<P2PSendResult> {
  const {
    walletClient,
    account,
    recipient,
    token,
    amount,
    netAmount,
    mode,
    promoCode,
    payerMeId,
    memo,
    onStatus,
  } = params;

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Enter a valid amount greater than zero.');
  }

  const effectiveNet =
    typeof netAmount === 'number' && Number.isFinite(netAmount) && netAmount > 0
      ? netAmount
      : amount;

  const publicClient = createPublicClient({
    chain: meNetworkTestnet,
    transport: http(getBrowserRpcUrl()),
  });

  const grossUnits = toTokenUnits(amount, token);
  const netUnits = toTokenUnits(effectiveNet, token);

  // Pre-flight balance check against actual settlement amount (`netUnits`)
  if (token === 'MEC') {
    const mecBal = await publicClient.getBalance({ address: account });
    const gasBuffer = parseEther('0.0005');
    if (mecBal < netUnits + gasBuffer) {
      throw new Error(
        `Insufficient MEC balance (${Number(formatEther(mecBal)).toFixed(4)} MEC available). Keep a tiny buffer for ME Network gas.`
      );
    }
  } else {
    const usdBal = (await publicClient.readContract({
      address: TEKPAY_USD_ADDRESS,
      abi: TEKPAY_USD_ABI,
      functionName: 'balanceOf',
      args: [account],
    })) as bigint;
    if (usdBal < netUnits) {
      throw new Error(
        `Insufficient tUSDT balance (${Number(formatUnits(usdBal, 6)).toFixed(2)} tUSDT available). Deposit via Paystack or claim test tUSDT first.`
      );
    }
  }

  const chain = walletClient.chain ?? meNetworkTestnet;

  // 1. Direct P2P transfer
  if (mode === 'direct') {
    let txHash: Hex;
    if (token === 'MEC') {
      onStatus?.('Sending MEC on ME Network…');
      txHash = await walletClient.sendTransaction({
        account,
        to: recipient,
        value: netUnits,
        chain,
      });
    } else {
      onStatus?.('Sending tUSDT on ME Network…');
      txHash = await walletClient.writeContract({
        address: TEKPAY_USD_ADDRESS,
        abi: TEKPAY_USD_ABI,
        functionName: 'transfer',
        args: [recipient, netUnits],
        account,
        chain,
      });
    }

    onStatus?.('Confirming on-chain receipt…');
    const receipt = await publicClient.waitForTransactionReceipt({
      hash: txHash,
      timeout: 30_000,
    });

    return {
      txHash,
      blockNumber: receipt.blockNumber ? Number(receipt.blockNumber) : null,
      mode: 'direct',
    };
  }

  // 2. Escrow-protected transfer via TekPayEscrow.lockEscrow()
  if (token === 'tUSDT') {
    const allowance = (await publicClient.readContract({
      address: TEKPAY_USD_ADDRESS,
      abi: TEKPAY_USD_ABI,
      functionName: 'allowance',
      args: [account, TEKPAY_ESCROW_ADDRESS],
    })) as bigint;

    // Only increase allowance if current allowance < netUnits (never shrink an active recurring cap)
    if (allowance < netUnits) {
      onStatus?.('Approving tUSDT for TekPayEscrow…');
      const approveHash = await walletClient.writeContract({
        address: TEKPAY_USD_ADDRESS,
        abi: TEKPAY_USD_ABI,
        functionName: 'approve',
        args: [TEKPAY_ESCROW_ADDRESS, netUnits],
        account,
        chain,
      });
      await publicClient.waitForTransactionReceipt({
        hash: approveHash,
        timeout: 30_000,
      });
    }
  }

  onStatus?.('Locking funds in TekPayEscrow…');
  const orderId = keccak256(
    stringToHex(`TEKPAY-P2P-${account}-${recipient}-${Date.now()}-${Math.random()}`)
  );
  const promoId = promoCode ? keccak256(stringToHex(promoCode)) : ZERO_BYTES32;
  const payerMeIdHash = keccak256(
    stringToHex(payerMeId || `meid:${account.toLowerCase()}`)
  );
  const receiptRef = keccak256(
    stringToHex(memo || `p2p:${recipient.toLowerCase()}:${effectiveNet}:${token}`)
  );
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 7200);

  const txHash = await walletClient.writeContract({
    address: TEKPAY_ESCROW_ADDRESS,
    abi: TEKPAY_ESCROW_ABI,
    functionName: 'lockEscrow',
    args: [
      orderId,
      recipient,
      token === 'MEC' ? ZERO_ADDRESS : TEKPAY_USD_ADDRESS,
      grossUnits,
      expiresAt,
      promoId,
      payerMeIdHash,
      receiptRef,
    ],
    // Native MEC msg.value MUST equal netUnits (matches TekPayEscrow._pullFunds)
    value: token === 'MEC' ? netUnits : 0n,
    account,
    chain,
  });

  onStatus?.('Confirming escrow lock on-chain…');
  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    timeout: 30_000,
  });

  return {
    txHash,
    blockNumber: receipt.blockNumber ? Number(receipt.blockNumber) : null,
    orderId,
    mode: 'escrow',
  };
}

/**
 * Releases a locked TekPayEscrow order (callable by the payer).
 */
export async function releaseEscrowOnChain(params: {
  walletClient: WalletClient;
  account: Address;
  orderId: Hex;
}): Promise<{ txHash: Hex; blockNumber: number | null }> {
  const publicClient = createPublicClient({
    chain: meNetworkTestnet,
    transport: http(getBrowserRpcUrl()),
  });

  const txHash = await params.walletClient.writeContract({
    address: TEKPAY_ESCROW_ADDRESS,
    abi: TEKPAY_ESCROW_ABI,
    functionName: 'confirmRelease',
    args: [params.orderId],
    account: params.account,
    chain: params.walletClient.chain ?? meNetworkTestnet,
  });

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
 * Executes a real on-chain native MEC transfer on ME Network Mainnet (Chain ID 2404).
 */
export async function sendMeMainnetMecOnChain(params: {
  walletClient: WalletClient;
  account: Address;
  recipient: Address;
  amount: number;
  onStatus?: (step: string) => void;
}): Promise<P2PSendResult> {
  const { walletClient, account, recipient, amount, onStatus } = params;

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Enter a valid amount greater than zero.');
  }

  const publicClient = createPublicClient({
    chain: meNetworkMainnet,
    transport: http(getBrowserRpcUrl('mainnet')),
  });

  const amountStr = amount.toFixed(12).replace(/\.?0+$/, '') || '0';
  const valueWei = parseEther(amountStr);

  onStatus?.('Checking ME Network Mainnet balance…');
  const mecBal = await publicClient.getBalance({ address: account });
  const gasBuffer = parseEther('0.0002');
  if (mecBal < valueWei + gasBuffer) {
    throw new Error(
      `Insufficient ME Network Mainnet MEC (${Number(formatEther(mecBal)).toFixed(4)} MEC available). Keep a small buffer for network gas.`
    );
  }

  onStatus?.('Sending MEC on ME Network Mainnet…');
  const txHash = await walletClient.sendTransaction({
    account,
    to: recipient,
    value: valueWei,
    chain: walletClient.chain ?? meNetworkMainnet,
  });

  onStatus?.('Confirming on ME Network Mainnet…');
  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    timeout: 45_000,
  });

  return {
    txHash,
    blockNumber: receipt.blockNumber ? Number(receipt.blockNumber) : null,
    mode: 'direct',
  };
}
