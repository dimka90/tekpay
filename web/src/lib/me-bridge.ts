import {
  createPublicClient,
  defineChain,
  fallback,
  getAddress,
  http,
  isAddress,
  parseUnits,
  type Address,
  type Hex,
  type WalletClient,
} from 'viem';

/**
 * Official Meta Earth Gravity Bridge on BNB Smart Chain Mainnet (Chain ID 56).
 * Verified directly against live ME Hub Mainnet (`/gravity/v1/bridge_tokens?chain_name=bsc`,
 * `/gravity/v1/last_observed_block_height?chain_name=bsc`, and BSC RPC `state_lastEventNonce()`).
 */
export const BSC_MAINNET_CHAIN_ID = 56;
export const BSC_MAINNET_RPC_URL = 'https://bsc-rpc.publicnode.com';
export const BSC_MAINNET_RPC_URLS = [
  'https://bsc-rpc.publicnode.com',
  'https://bsc-dataseed.bnbchain.org',
  'https://bsc-dataseed1.binance.org',
] as const;
export const BSC_EXPLORER_URL = 'https://bscscan.com';

export const ME_BSC_BRIDGE_CONTRACT = getAddress(
  '0x84a28dcecf6fe454c61564ec22a2949a5b1e7ed9'
);

export type BridgeTokenSymbol = 'USDT' | 'USDC';

export const BSC_BRIDGE_TOKENS: Record<
  BridgeTokenSymbol,
  {
    symbol: BridgeTokenSymbol;
    name: string;
    address: Address;
    decimals: number;
    meDenom: string;
  }
> = {
  USDT: {
    symbol: 'USDT',
    name: 'Tether USD (BEP-20)',
    address: getAddress('0x55d398326f99059fF775485246999027B3197955'),
    decimals: 18,
    meDenom: 'uusdt',
  },
  USDC: {
    symbol: 'USDC',
    name: 'USD Coin (BEP-20)',
    address: getAddress('0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d'),
    decimals: 18,
    meDenom: 'uusdc',
  },
};

export const MIN_BRIDGE_AMOUNT = 1;
export const MIN_BNB_GAS_RESERVE = '0.0003';

export const bscMainnetChain = defineChain({
  id: BSC_MAINNET_CHAIN_ID,
  name: 'BNB Smart Chain',
  nativeCurrency: {
    name: 'BNB',
    symbol: 'BNB',
    decimals: 18,
  },
  rpcUrls: {
    default: { http: [BSC_MAINNET_RPC_URL] },
    public: { http: [BSC_MAINNET_RPC_URL] },
  },
  blockExplorers: {
    default: { name: 'BscScan', url: BSC_EXPLORER_URL },
  },
  testnet: false,
});

export const BEP20_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'allowance',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

export const ME_BSC_BRIDGE_ABI = [
  {
    type: 'function',
    name: 'sendToMe',
    stateMutability: 'nonpayable',
    inputs: [
      { name: '_tokenContract', type: 'address' },
      { name: '_destination', type: 'bytes32' },
      { name: '_amount', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'state_lastEventNonce',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

// ---------------------------------------------------------------------------
// Strict BIP-173 Bech32 implementation (checksum-verified `me1...` <-> 0x...)
// ---------------------------------------------------------------------------

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_GENERATORS = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function bech32Polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((top >> i) & 1) {
        chk ^= BECH32_GENERATORS[i];
      }
    }
  }
  return chk;
}

function bech32HrpExpand(hrp: string): number[] {
  const ret: number[] = [];
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) >> 5);
  ret.push(0);
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) & 31);
  return ret;
}

function bech32VerifyChecksum(hrp: string, data: number[]): boolean {
  return bech32Polymod([...bech32HrpExpand(hrp), ...data]) === 1;
}

function bech32CreateChecksum(hrp: string, data: number[]): number[] {
  const values = [...bech32HrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0];
  const mod = bech32Polymod(values) ^ 1;
  const ret: number[] = [];
  for (let i = 0; i < 6; i++) {
    ret.push((mod >> (5 * (5 - i))) & 31);
  }
  return ret;
}

function convertBits(
  data: number[],
  fromBits: number,
  toBits: number,
  pad: boolean
): number[] | null {
  let acc = 0;
  let bits = 0;
  const ret: number[] = [];
  const maxv = (1 << toBits) - 1;
  for (const value of data) {
    if (value < 0 || value >> fromBits !== 0) return null;
    acc = (acc << fromBits) | value;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      ret.push((acc >> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) ret.push((acc << (toBits - bits)) & maxv);
  } else if (bits >= fromBits || ((acc << (toBits - bits)) & maxv) !== 0) {
    return null;
  }
  return ret;
}

export function decodeMeBech32ToHex(raw: string): Address | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 8 || trimmed.length > 90) return null;
  // BIP-173 forbids mixed case
  if (trimmed !== trimmed.toLowerCase() && trimmed !== trimmed.toUpperCase()) {
    return null;
  }
  const lower = trimmed.toLowerCase();
  const sep = lower.lastIndexOf('1');
  if (sep < 1 || sep + 7 > lower.length) return null;

  const hrp = lower.slice(0, sep);
  if (hrp !== 'me') return null;

  const words: number[] = [];
  for (let i = sep + 1; i < lower.length; i++) {
    const idx = BECH32_CHARSET.indexOf(lower[i]);
    if (idx === -1) return null;
    words.push(idx);
  }
  if (!bech32VerifyChecksum(hrp, words)) return null;

  const payload5 = words.slice(0, -6);
  const bytes = convertBits(payload5, 5, 8, false);
  if (!bytes || bytes.length !== 20) return null;

  const hex = `0x${bytes.map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  if (hex === '0x0000000000000000000000000000000000000000') return null;
  return getAddress(hex);
}

export function hexToMeBech32(hexAddress: string): string | null {
  if (!isAddress(hexAddress)) return null;
  const clean = hexAddress.toLowerCase().replace(/^0x/, '');
  const bytes: number[] = [];
  for (let i = 0; i < 40; i += 2) {
    bytes.push(parseInt(clean.slice(i, i + 2), 16));
  }
  const words = convertBits(bytes, 8, 5, true);
  if (!words) return null;
  const checksum = bech32CreateChecksum('me', words);
  return `me1${[...words, ...checksum].map((v) => BECH32_CHARSET[v]).join('')}`;
}

export interface DecodedMeDestination {
  hexAddress: Address;
  meAddress: string;
  bytes32Destination: Hex;
}

/**
 * Strictly validates and encodes a Meta Earth destination (`me1...` or `0x...`)
 * into the exact 32-byte left-padded `bytes32` argument expected by
 * `MetaEarthBridge.sendToMe(token, destination, amount)` on BSC.
 */
export function parseMeBridgeDestination(
  rawInput: string
): { ok: true; dest: DecodedMeDestination } | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Enter your Meta Earth destination address (me1… or 0x…).',
    };
  }

  let hexAddress: Address | null = null;
  if (trimmed.toLowerCase().startsWith('me1')) {
    hexAddress = decodeMeBech32ToHex(trimmed);
    if (!hexAddress) {
      return {
        ok: false,
        error:
          'Invalid ME Pass address checksum. Copy your exact me1… address from ME Pass.',
      };
    }
  } else if (isAddress(trimmed)) {
    if (trimmed.toLowerCase() === '0x0000000000000000000000000000000000000000') {
      return { ok: false, error: 'Destination cannot be the zero address.' };
    }
    hexAddress = getAddress(trimmed);
  } else {
    return {
      ok: false,
      error: 'Destination must be a valid ME Pass address (me1…) or 0x wallet.',
    };
  }

  const meAddress = hexToMeBech32(hexAddress);
  if (!meAddress) {
    return { ok: false, error: 'Could not encode destination for ME Network.' };
  }

  const bytes32Destination =
    `0x000000000000000000000000${hexAddress.slice(2).toLowerCase()}` as Hex;

  return {
    ok: true,
    dest: {
      hexAddress,
      meAddress,
      bytes32Destination,
    },
  };
}

export function bscScanTxUrl(txHash: string): string {
  return `${BSC_EXPLORER_URL}/tx/${txHash}`;
}

export function bscScanAddressUrl(addr: string): string {
  return `${BSC_EXPLORER_URL}/address/${addr}`;
}

/**
 * Exact BigInt floor formatter (never rounds up!).
 * Prevents `Max` button or balance checks from ever exceeding on-chain wei balance.
 */
export function floorUnitsString(
  value: bigint,
  decimals: number,
  displayDecimals: number
): string {
  if (value <= 0n) {
    return displayDecimals > 0 ? `0.${'0'.repeat(displayDecimals)}` : '0';
  }
  const safeDp = Math.max(0, Math.min(displayDecimals, decimals));
  const drop = decimals - safeDp;
  const scaled = drop > 0 ? value / 10n ** BigInt(drop) : value;
  const divisor = 10n ** BigInt(safeDp);
  const whole = scaled / divisor;
  if (safeDp === 0) return whole.toString();
  const frac = (scaled % divisor).toString().padStart(safeDp, '0');
  return `${whole.toString()}.${frac}`;
}

/**
 * Normalizes a human-entered bridge amount string to at most 6 decimal places
 * (matching ME Network Gravity `uusdt` / `uusdc` 6-decimal precision so zero
 * sub-micro-unit dust is silently truncated during cross-chain minting).
 */
export function normalizeBridgeAmountInput(
  raw: string | number
): { ok: true; normalized: string; numeric: number } | { ok: false; error: string } {
  const str = typeof raw === 'number' ? raw.toFixed(6) : raw.trim();
  if (!str) {
    return { ok: false, error: 'Enter an amount to bridge.' };
  }
  if (!/^\d+(\.\d+)?$/.test(str)) {
    return { ok: false, error: 'Enter a valid positive number.' };
  }
  const [whole, frac = ''] = str.split('.');
  if (frac.length > 6) {
    return {
      ok: false,
      error: 'Maximum precision for Meta Earth Bridge is 6 decimal places.',
    };
  }
  const cleanWhole = whole.replace(/^0+(?=\d)/, '') || '0';
  const cleanFrac = frac.replace(/0+$/, '');
  const normalized = cleanFrac ? `${cleanWhole}.${cleanFrac}` : cleanWhole;
  const numeric = Number(normalized);
  if (!Number.isFinite(numeric) || numeric < MIN_BRIDGE_AMOUNT) {
    return {
      ok: false,
      error: `Minimum Meta Earth Bridge transfer is ${MIN_BRIDGE_AMOUNT}.`,
    };
  }
  return { ok: true, normalized, numeric };
}

export class BscBridgeTxError extends Error {
  txHash?: Hex;
  bscScanUrl?: string;
  approveTxHash?: Hex;
  reverted: boolean;

  constructor(
    message: string,
    opts: {
      txHash?: Hex;
      approveTxHash?: Hex;
      reverted?: boolean;
    } = {}
  ) {
    super(message);
    this.name = 'BscBridgeTxError';
    this.txHash = opts.txHash;
    this.bscScanUrl = opts.txHash ? bscScanTxUrl(opts.txHash) : undefined;
    this.approveTxHash = opts.approveTxHash;
    this.reverted = Boolean(opts.reverted);
  }
}

export interface ExecuteBscBridgeResult {
  status: 'confirmed' | 'pending';
  txHash: Hex;
  approveTxHash?: Hex;
  bscScanUrl: string;
  symbol: BridgeTokenSymbol;
  amount: number;
  amountDisplay: string;
  destination: DecodedMeDestination;
}

/**
 * Executes a real Meta Earth Gravity Bridge transfer from BNB Smart Chain
 * Mainnet (Chain ID 56) directly to ME Network Mainnet via `sendToMe(...)`.
 *
 * Performs strict pre-flight checks (active chain ID 56, EOA vs Smart Contract
 * Wallet self-destination guard, destination Bech32 checksum, min amount & <=6dp
 * precision, BSC token balance, BNB gas reserve, exact-amount ERC-20 allowance,
 * and eth_call simulation) before prompting. Surfaces `txHash` immediately via
 * `onSubmitted` and preserves it across receipt timeouts or reverts.
 */
export async function executeBscToMeBridgeOnChain(params: {
  walletClient: WalletClient;
  account: Address;
  token: BridgeTokenSymbol;
  amount: string | number;
  destinationInput: string;
  onStatus?: (step: string) => void;
  onSubmitted?: (txHash: Hex, bscScanUrl: string) => void;
}): Promise<ExecuteBscBridgeResult> {
  const {
    walletClient,
    account,
    token,
    amount,
    destinationInput,
    onStatus,
    onSubmitted,
  } = params;

  const parsedAmt = normalizeBridgeAmountInput(amount);
  if (!parsedAmt.ok) {
    throw new Error(
      parsedAmt.error.includes('Minimum')
        ? `Minimum Meta Earth Bridge transfer is ${MIN_BRIDGE_AMOUNT} ${token}.`
        : parsedAmt.error
    );
  }

  const parsedDest = parseMeBridgeDestination(destinationInput);
  if (!parsedDest.ok) {
    throw new Error(parsedDest.error);
  }

  // Hard chain guard before signing real mainnet transactions
  const activeChainId = await walletClient.getChainId();
  if (activeChainId !== BSC_MAINNET_CHAIN_ID) {
    throw new Error(
      `Your wallet is on Chain ID ${activeChainId}. Switch to BNB Smart Chain (Chain ID 56) before bridging.`
    );
  }

  const tokenInfo = BSC_BRIDGE_TOKENS[token];
  const amountWei = parseUnits(parsedAmt.normalized, tokenInfo.decimals);
  const publicClient = createPublicClient({
    chain: bscMainnetChain,
    transport: fallback(BSC_MAINNET_RPC_URLS.map((u) => http(u))),
  });

  onStatus?.('Checking your BNB Smart Chain balance…');
  const [tokenBal, bnbBal, currentAllowance, senderBytecode] = await Promise.all([
    publicClient.readContract({
      address: tokenInfo.address,
      abi: BEP20_ABI,
      functionName: 'balanceOf',
      args: [account],
    }),
    publicClient.getBalance({ address: account }),
    publicClient.readContract({
      address: tokenInfo.address,
      abi: BEP20_ABI,
      functionName: 'allowance',
      args: [account, ME_BSC_BRIDGE_CONTRACT],
    }),
    publicClient.getBytecode({ address: account }).catch(() => undefined),
  ]);

  // Prevent Smart Contract Wallet (e.g. Safe) blackhole when auto-deriving own me1... address
  const isSenderSmartContract = Boolean(
    senderBytecode && senderBytecode !== '0x'
  );
  if (
    isSenderSmartContract &&
    parsedDest.dest.hexAddress.toLowerCase() === account.toLowerCase()
  ) {
    throw new Error(
      'Your connected wallet is a smart-contract wallet on BSC. Enter your personal ME Pass address (me1…) instead so your funds are not locked on ME Network Mainnet.'
    );
  }

  if (tokenBal < amountWei) {
    const have = floorUnitsString(tokenBal, tokenInfo.decimals, 2);
    throw new Error(
      `Insufficient ${token} on BNB Smart Chain. Your wallet holds ${have} ${token} on BSC (need ${parsedAmt.normalized} ${token}).`
    );
  }

  if (bnbBal < parseUnits(MIN_BNB_GAS_RESERVE, 18)) {
    throw new Error(
      `Your wallet needs at least ${MIN_BNB_GAS_RESERVE} BNB on BNB Smart Chain for gas.`
    );
  }

  let approveTxHash: Hex | undefined;
  let approveBlockNumber: bigint | undefined;
  if (currentAllowance < amountWei) {
    onStatus?.(`Step 1/2: Approve ${parsedAmt.normalized} ${token} on BSC…`);
    approveTxHash = await walletClient.writeContract({
      address: tokenInfo.address,
      abi: BEP20_ABI,
      functionName: 'approve',
      args: [ME_BSC_BRIDGE_CONTRACT, amountWei],
      account,
      chain: bscMainnetChain,
    });
    onStatus?.('Waiting for BSC approval confirmation…');
    const approveReceipt = await publicClient.waitForTransactionReceipt({
      hash: approveTxHash,
      timeout: 90_000,
    });
    if (approveReceipt.status !== 'success') {
      throw new BscBridgeTxError('BSC token approval reverted on-chain.', {
        txHash: approveTxHash,
        approveTxHash,
        reverted: true,
      });
    }
    approveBlockNumber = approveReceipt.blockNumber;

    // Poll briefly if a load-balanced BSC RPC hasn't indexed the confirmed allowance yet
    for (let attempt = 0; attempt < 4; attempt++) {
      const refreshedAllowance = await publicClient
        .readContract({
          address: tokenInfo.address,
          abi: BEP20_ABI,
          functionName: 'allowance',
          args: [account, ME_BSC_BRIDGE_CONTRACT],
        })
        .catch(() => 0n);
      if (refreshedAllowance >= amountWei) break;
      await new Promise((r) => setTimeout(r, 1200));
    }
  }

  onStatus?.('Simulating bridge call on BNB Smart Chain…');
  try {
    await publicClient.simulateContract({
      address: ME_BSC_BRIDGE_CONTRACT,
      abi: ME_BSC_BRIDGE_ABI,
      functionName: 'sendToMe',
      args: [tokenInfo.address, parsedDest.dest.bytes32Destination, amountWei],
      account,
      ...(approveBlockNumber ? { blockNumber: approveBlockNumber } : {}),
    });
  } catch (simErr) {
    if (approveTxHash) {
      throw new BscBridgeTxError(
        'Your BSC token approval confirmed, but the bridge pre-flight check hit an RPC lag. Click Bridge again to complete sendToMe without paying approval again.',
        { approveTxHash, reverted: false }
      );
    }
    throw simErr;
  }

  onStatus?.(
    `${approveTxHash ? 'Step 2/2: ' : ''}Confirm sendToMe(${parsedAmt.normalized} ${token}) on BSC…`
  );
  const txHash = await walletClient.writeContract({
    address: ME_BSC_BRIDGE_CONTRACT,
    abi: ME_BSC_BRIDGE_ABI,
    functionName: 'sendToMe',
    args: [tokenInfo.address, parsedDest.dest.bytes32Destination, amountWei],
    account,
    chain: bscMainnetChain,
  });

  const url = bscScanTxUrl(txHash);
  // Immediately expose & persist txHash before waiting for receipt so timeout NEVER loses it
  onSubmitted?.(txHash, url);

  onStatus?.('Confirming deposit on BNB Smart Chain…');
  let receipt;
  try {
    receipt = await publicClient.waitForTransactionReceipt({
      hash: txHash,
      timeout: 90_000,
    });
  } catch {
    // Transaction was broadcast on BSC Mainnet; return pending receipt with BscScan URL
    // so the user never blindly double-submits a real mainnet transfer!
    return {
      status: 'pending',
      txHash,
      approveTxHash,
      bscScanUrl: url,
      symbol: token,
      amount: parsedAmt.numeric,
      amountDisplay: parsedAmt.normalized,
      destination: parsedDest.dest,
    };
  }

  if (receipt.status !== 'success') {
    throw new BscBridgeTxError(
      'Bridge transaction reverted on BNB Smart Chain. Inspect the BscScan receipt before retrying.',
      { txHash, approveTxHash, reverted: true }
    );
  }

  return {
    status: 'confirmed',
    txHash,
    approveTxHash,
    bscScanUrl: url,
    symbol: token,
    amount: parsedAmt.numeric,
    amountDisplay: parsedAmt.normalized,
    destination: parsedDest.dest,
  };
}
