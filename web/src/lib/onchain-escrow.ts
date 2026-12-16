import {
  createPublicClient,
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

export const LIQUIDITY_VAULT_WALLET =
  '0x464Ea006F1D76a737Da56B576143aaEC97440089' as Address;

const ZERO_BYTES32 =
  '0x0000000000000000000000000000000000000000000000000000000000000000' as Hex;

export async function lockBankCashoutEscrowOnChain(params: {
  walletClient: WalletClient;
  account: Address;
  token: 'tUSDT' | 'MEC';
  tokenAmount: number;
  bankCode: string;
  accountNumber: string;
  onStatus?: (step: string) => void;
}): Promise<{ orderId: Hex; lockTxHash: Hex }> {
  const {
    walletClient,
    account,
    token,
    tokenAmount,
    bankCode,
    accountNumber,
    onStatus,
  } = params;

  const publicClient = createPublicClient({
    chain: meNetworkTestnet,
    transport: http(getBrowserRpcUrl()),
  });

  const amountUnits =
    token === 'MEC'
      ? parseEther(tokenAmount.toFixed(6))
      : parseUnits(tokenAmount.toFixed(6), 6);

  // For tUSDT, verify balance + ERC-20 approval before locking escrow
  if (token === 'tUSDT') {
    const bal = (await publicClient.readContract({
      address: TEKPAY_USD_ADDRESS,
      abi: TEKPAY_USD_ABI,
      functionName: 'balanceOf',
      args: [account],
    })) as bigint;

    if (bal < amountUnits) {
      throw new Error(
        `Insufficient tUSDT balance on ME Network Testnet. Deposit via Paystack or claim test tUSDT first.`
      );
    }

    const allowance = (await publicClient.readContract({
      address: TEKPAY_USD_ADDRESS,
      abi: TEKPAY_USD_ABI,
      functionName: 'allowance',
      args: [account, TEKPAY_ESCROW_ADDRESS],
    })) as bigint;

    if (allowance < amountUnits) {
      onStatus?.('Approving tUSDT escrow…');
      const approveHash = await walletClient.writeContract({
        address: TEKPAY_USD_ADDRESS,
        abi: TEKPAY_USD_ABI,
        functionName: 'approve',
        args: [TEKPAY_ESCROW_ADDRESS, amountUnits],
        account,
        chain: walletClient.chain ?? meNetworkTestnet,
      });
      await publicClient.waitForTransactionReceipt({
        hash: approveHash,
        timeout: 30_000,
      });
    }
  }

  onStatus?.('Locking escrow on ME Network…');
  const orderId = keccak256(
    stringToHex(
      `TEKPAY-CASHOUT-${account}-${bankCode}-${accountNumber}-${Date.now()}`
    )
  );
  const payerMeIdHash = keccak256(stringToHex(`meid:${account.toLowerCase()}`));
  const receiptRef = keccak256(
    stringToHex(`nuban:${bankCode}:${accountNumber}`)
  );
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 3600);

  const lockTxHash = await walletClient.writeContract({
    address: TEKPAY_ESCROW_ADDRESS,
    abi: TEKPAY_ESCROW_ABI,
    functionName: 'lockEscrow',
    args: [
      orderId,
      LIQUIDITY_VAULT_WALLET,
      token === 'MEC' ? ZERO_ADDRESS : TEKPAY_USD_ADDRESS,
      amountUnits,
      expiresAt,
      ZERO_BYTES32,
      payerMeIdHash,
      receiptRef,
    ],
    value: token === 'MEC' ? amountUnits : 0n,
    account,
    chain: walletClient.chain ?? meNetworkTestnet,
  });

  onStatus?.('Confirming on ME Network…');
  await publicClient.waitForTransactionReceipt({
    hash: lockTxHash,
    timeout: 30_000,
  });

  return { orderId, lockTxHash };
}
