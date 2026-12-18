import {
  createPublicClient,
  createWalletClient,
  http,
  isAddress,
  parseEther,
  parseUnits,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  explorerTxUrl,
  ME_SERVER_EVM_RPC,
  meNetworkTestnet,
  TEKPAY_ESCROW_ABI,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ABI,
  TEKPAY_USD_ADDRESS,
} from './me-network';
import { floorUnitsString } from './me-bridge';

/**
 * Liquidity vault address that receives locked escrow funds on bank cashouts
 * (same verified protocol address that owns TekPayEscrow & TekPayUSD on Chain 400).
 */
export const LIQUIDITY_VAULT_ADDRESS =
  '0x464Ea006F1D76a737Da56B576143aaEC97440089' as Address;

function getMinterPrivateKey(): Hex | null {
  const raw = (
    process.env.TESTNET_MINTER_PRIVATE_KEY ||
    process.env.DEPLOYER_PRIVATE_KEY ||
    ''
  ).trim();
  if (!raw) return null;
  const prefixed = raw.startsWith('0x') ? raw : `0x${raw}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(prefixed)) return null;
  return prefixed as Hex;
}

export function isRelayerConfigured(): boolean {
  return getMinterPrivateKey() !== null;
}

export async function getTestnetRelayerHealth(): Promise<{
  configured: boolean;
  address: Address | null;
  mecBalance: string | null;
}> {
  const pk = getMinterPrivateKey();
  if (!pk) return { configured: false, address: null, mecBalance: null };
  const account = privateKeyToAccount(pk);
  try {
    const publicClient = createPublicClient({
      chain: meNetworkTestnet,
      transport: http(ME_SERVER_EVM_RPC, { timeout: 5_000, retryCount: 1 }),
    });
    const bal = await publicClient.getBalance({ address: account.address });
    return {
      configured: true,
      address: account.address,
      mecBalance: floorUnitsString(bal, 18, 4),
    };
  } catch {
    return { configured: true, address: account.address, mecBalance: null };
  }
}

function getRelayerClients() {
  const pk = getMinterPrivateKey();
  if (!pk) {
    throw new Error(
      'TESTNET_MINTER_PRIVATE_KEY is not configured on the server.'
    );
  }
  const account = privateKeyToAccount(pk);
  const publicClient = createPublicClient({
    chain: meNetworkTestnet,
    transport: http(ME_SERVER_EVM_RPC),
  });
  const walletClient = createWalletClient({
    account,
    chain: meNetworkTestnet,
    transport: http(ME_SERVER_EVM_RPC),
  });
  return { account, publicClient, walletClient };
}

export interface OnChainMintResult {
  txHash: Hex;
  explorerUrl: string;
  token: 'tUSDT' | 'MEC';
  creditedAmount: string;
  gasDripTxHash?: Hex;
  gasDripAmountMec?: string;
}

/**
 * Settles a verified Paystack Testnet deposit directly on ME Network Testnet (Chain 400):
 * - For tUSDT: calls TekPayUSD.mint(recipient, amount * 1e6).
 * - For MEC: sends native testnet MEC (capped at 0.1 MEC per deposit to protect faucet gas reserve).
 * - If recipient is a fresh wallet with < 0.005 MEC, automatically sends a 0.01 MEC gas drip
 *   so they can immediately sign escrow locks and spend policies on Chain 400.
 */
export async function mintDepositOnChain(params: {
  to: string;
  token: 'tUSDT' | 'MEC';
  amount: number;
}): Promise<OnChainMintResult> {
  if (!isAddress(params.to)) {
    throw new Error('Invalid destination wallet address.');
  }
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new Error('Deposit token amount must be greater than zero.');
  }

  const recipient = params.to as Address;
  const { account, publicClient, walletClient } = getRelayerClients();

  let txHash: Hex;
  let creditedAmount: string;

  if (params.token === 'tUSDT') {
    const safeUsdt = Math.min(100_000, Number(params.amount.toFixed(6)));
    creditedAmount = safeUsdt.toFixed(2);
    const units = parseUnits(safeUsdt.toFixed(6), 6);

    txHash = await walletClient.writeContract({
      address: TEKPAY_USD_ADDRESS,
      abi: TEKPAY_USD_ABI,
      functionName: 'mint',
      args: [recipient, units],
      account,
      chain: meNetworkTestnet,
    });
    await publicClient.waitForTransactionReceipt({
      hash: txHash,
      timeout: 30_000,
    });
  } else {
    // Cap native MEC testnet transfer to preserve deployer gas reserve
    const safeMec = Math.min(0.1, Math.max(0.001, Number(params.amount.toFixed(4))));
    creditedAmount = safeMec.toFixed(4);
    txHash = await walletClient.sendTransaction({
      account,
      to: recipient,
      value: parseEther(creditedAmount),
      chain: meNetworkTestnet,
    });
    await publicClient.waitForTransactionReceipt({
      hash: txHash,
      timeout: 30_000,
    });
  }

  // Optional 0.01 MEC gas drip for fresh Privy/MetaMask wallets depositing tUSDT
  let gasDripTxHash: Hex | undefined;
  let gasDripAmountMec: string | undefined;

  if (params.token === 'tUSDT') {
    try {
      const [userMec, relayerMec] = await Promise.all([
        publicClient.getBalance({ address: recipient }),
        publicClient.getBalance({ address: account.address }),
      ]);
      if (userMec < parseEther('0.005') && relayerMec > parseEther('0.15')) {
        gasDripTxHash = await walletClient.sendTransaction({
          account,
          to: recipient,
          value: parseEther('0.01'),
          chain: meNetworkTestnet,
        });
        await publicClient.waitForTransactionReceipt({
          hash: gasDripTxHash,
          timeout: 30_000,
        });
        gasDripAmountMec = '0.01';
      }
    } catch {
      // Gas drip is best-effort; main mint already succeeded
    }
  }

  return {
    txHash,
    explorerUrl: explorerTxUrl(txHash),
    token: params.token,
    creditedAmount,
    gasDripTxHash,
    gasDripAmountMec,
  };
}

/**
 * Verifies an escrow order is genuinely Locked on TekPayEscrow (Chain 400)
 * and releases it as protocol settlement relayer once bank payout is registered.
 */
export async function verifyAndReleaseEscrowOnChain(orderId: Hex): Promise<{
  verifiedLocked: boolean;
  releaseTxHash?: Hex;
  releaseExplorerUrl?: string;
}> {
  const publicClient = createPublicClient({
    chain: meNetworkTestnet,
    transport: http(ME_SERVER_EVM_RPC),
  });

  const order = (await publicClient.readContract({
    address: TEKPAY_ESCROW_ADDRESS,
    abi: TEKPAY_ESCROW_ABI,
    functionName: 'orders',
    args: [orderId],
  })) as readonly [
    Hex,
    Address,
    Address,
    Address,
    bigint,
    bigint,
    bigint,
    Hex,
    Hex,
    number,
  ];

  const status = Number(order[9]);
  // OrderStatus: 0=None, 1=Locked, 2=Released, 3=Refunded
  if (status === 2) {
    return { verifiedLocked: true };
  }
  if (status !== 1) {
    return { verifiedLocked: false };
  }

  if (!isRelayerConfigured()) {
    return { verifiedLocked: true };
  }

  const { account, walletClient } = getRelayerClients();
  const releaseTxHash = await walletClient.writeContract({
    address: TEKPAY_ESCROW_ADDRESS,
    abi: TEKPAY_ESCROW_ABI,
    functionName: 'confirmRelease',
    args: [orderId],
    account,
    chain: meNetworkTestnet,
  });

  await publicClient.waitForTransactionReceipt({
    hash: releaseTxHash,
    timeout: 30_000,
  });

  return {
    verifiedLocked: true,
    releaseTxHash,
    releaseExplorerUrl: explorerTxUrl(releaseTxHash),
  };
}
