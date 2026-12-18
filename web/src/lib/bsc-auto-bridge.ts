import fs from 'node:fs';
import path from 'node:path';
import {
  createPublicClient,
  createWalletClient,
  fallback,
  getAddress,
  http,
  parseUnits,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  BEP20_ABI,
  BSC_BRIDGE_TOKENS,
  BSC_MAINNET_RPC_URLS,
  bscMainnetChain,
  bscScanTxUrl,
  floorUnitsString,
  ME_BSC_BRIDGE_ABI,
  ME_BSC_BRIDGE_CONTRACT,
  MIN_BRIDGE_AMOUNT,
  parseMeBridgeDestination,
} from './me-bridge';

export interface SwitchOnrampOrder {
  reference: string;
  country: string;
  currency: string;
  channel: 'BANK' | 'MOBILEMONEY';
  sourceAmount: number;
  amountNgn: number;
  expectedUsdt: number;
  rate: number;
  userDestHex: Address;
  userDestMe: string;
  userDestBytes32: Hex;
  deliveryMode: 'auto-bridge' | 'direct-bsc';
  switchWalletTarget: Address;
  bankName: string;
  accountNumber: string;
  accountName: string;
  paymentUrl: string | null;
  note: string[];
  expiresAt: string | null;
  switchStatus: 'waiting' | 'processing' | 'completed' | 'failed' | 'expired';
  bridgeStatus: 'idle' | 'bridging' | 'bridged' | 'failed' | 'manual';
  bridgeTxHash: string | null;
  bridgeExplorerUrl: string | null;
  bridgeError: string | null;
  bridgedUsdt: string | null;
  createdAt: string;
  updatedAt: string;
}

const DATA_DIR = path.join(process.cwd(), '.tekpay-data');
const SWITCH_ORDERS_FILE = path.join(DATA_DIR, 'switch-orders.json');

let memoryOrders: Map<string, SwitchOnrampOrder> | null = null;
// Serialized nonce queue + per-reference in-flight lock prevents double-bridging!
let relayerQueue: Promise<unknown> = Promise.resolve();
const inflightRefs = new Map<string, Promise<SwitchOnrampOrder>>();
let cachedRelayerHealth: {
  address: Address;
  ready: boolean;
  bnbStr: string;
  expiresAt: number;
} | null = null;

function ensureLoaded(): Map<string, SwitchOnrampOrder> {
  if (memoryOrders) return memoryOrders;
  const map = new Map<string, SwitchOnrampOrder>();
  try {
    if (fs.existsSync(SWITCH_ORDERS_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(SWITCH_ORDERS_FILE, 'utf8')
      ) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof (item as SwitchOnrampOrder).reference === 'string') {
            const ord = item as SwitchOnrampOrder;
            map.set(ord.reference, ord);
          }
        }
      }
    }
  } catch {
    // Graceful fallback on ephemeral container
  }
  memoryOrders = map;
  return map;
}

function persist(map: Map<string, SwitchOnrampOrder>) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${SWITCH_ORDERS_FILE}.${process.pid}.${Date.now()}.tmp`;
    const list = [...map.values()].slice(0, 300);
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, SWITCH_ORDERS_FILE);
  } catch {
    // Graceful fallback
  }
}

export function getSwitchOnrampOrder(
  reference: string
): SwitchOnrampOrder | null {
  return ensureLoaded().get(reference) || null;
}

export function saveSwitchOnrampOrder(order: SwitchOnrampOrder) {
  const map = ensureLoaded();
  map.set(order.reference, order);
  persist(map);
}

function getRelayerAccount() {
  const raw = (process.env.BSC_BRIDGE_RELAYER_PRIVATE_KEY || '').trim();
  if (!raw) return null;
  const key = (raw.startsWith('0x') ? raw : `0x${raw}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) return null;
  return privateKeyToAccount(key);
}

function createBscPublicClient() {
  return createPublicClient({
    chain: bscMainnetChain,
    transport: fallback(BSC_MAINNET_RPC_URLS.map((u) => http(u))),
  });
}

/**
 * Checks whether the server's BSC Auto-Bridge Relayer is configured AND funded
 * with enough BNB (>= 0.0004 BNB) to automatically call Meta Earth's BSC Bridge.
 */
export async function getBscAutoBridgeRelayerStatus(): Promise<{
  configured: boolean;
  ready: boolean;
  address: Address | null;
  bnbBalance: string | null;
}> {
  const account = getRelayerAccount();
  if (!account) {
    return { configured: false, ready: false, address: null, bnbBalance: null };
  }
  if (cachedRelayerHealth && Date.now() < cachedRelayerHealth.expiresAt) {
    return {
      configured: true,
      ready: cachedRelayerHealth.ready,
      address: cachedRelayerHealth.address,
      bnbBalance: cachedRelayerHealth.bnbStr,
    };
  }
  try {
    const publicClient = createBscPublicClient();
    const bnbBal = await publicClient.getBalance({ address: account.address });
    const bnbStr = floorUnitsString(bnbBal, 18, 4);
    const ready = bnbBal >= parseUnits('0.0004', 18);
    cachedRelayerHealth = {
      address: account.address,
      ready,
      bnbStr,
      expiresAt: Date.now() + 60_000,
    };
    return { configured: true, ready, address: account.address, bnbBalance: bnbStr };
  } catch {
    return {
      configured: true,
      ready: false,
      address: account.address,
      bnbBalance: null,
    };
  }
}

/**
 * Idempotently forwards Switch-delivered BEP-20 USDT from TekPay's BSC relayer
 * straight into Meta Earth's official BSC Gravity Bridge (`0x84A2…7ED9.sendToMe`)
 * for the user's ME Network Mainnet destination.
 */
export async function triggerAutoBridgeForOrder(
  reference: string,
  settledUsdtAmount?: number | null
): Promise<SwitchOnrampOrder | null> {
  const existing = getSwitchOnrampOrder(reference);
  if (!existing) return null;
  if (existing.deliveryMode !== 'auto-bridge') return existing;
  if (existing.bridgeStatus === 'bridged' && existing.bridgeTxHash) {
    return existing;
  }

  const inflight = inflightRefs.get(reference);
  if (inflight) return inflight;

  const job = (async () => {
    const run = async (): Promise<SwitchOnrampOrder> => {
      const current = getSwitchOnrampOrder(reference) || existing;
      if (current.bridgeStatus === 'bridged' && current.bridgeTxHash) {
        return current;
      }

      const account = getRelayerAccount();
      if (!account) {
        const failed: SwitchOnrampOrder = {
          ...current,
          bridgeStatus: 'failed',
          bridgeError: 'Auto-bridge relayer is not configured.',
          updatedAt: new Date().toISOString(),
        };
        saveSwitchOnrampOrder(failed);
        return failed;
      }

      const parsedDest = parseMeBridgeDestination(current.userDestMe);
      if (!parsedDest.ok) {
        const failed: SwitchOnrampOrder = {
          ...current,
          bridgeStatus: 'failed',
          bridgeError: 'Invalid ME destination address.',
          updatedAt: new Date().toISOString(),
        };
        saveSwitchOnrampOrder(failed);
        return failed;
      }

      const bridgingState: SwitchOnrampOrder = {
        ...current,
        bridgeStatus: 'bridging',
        bridgeError: null,
        updatedAt: new Date().toISOString(),
      };
      saveSwitchOnrampOrder(bridgingState);

      try {
        const publicClient = createBscPublicClient();
        const walletClient = createWalletClient({
          account,
          chain: bscMainnetChain,
          transport: fallback(BSC_MAINNET_RPC_URLS.map((u) => http(u))),
        });

        const usdtAddr = BSC_BRIDGE_TOKENS.USDT.address;
        const targetUsdt =
          typeof settledUsdtAmount === 'number' && settledUsdtAmount >= MIN_BRIDGE_AMOUNT
            ? settledUsdtAmount
            : current.expectedUsdt;

        // Floor to 6 decimal places (ME Gravity uusdt precision) so zero dust is lost
        const targetStr = (Math.floor(targetUsdt * 1e6) / 1e6)
          .toFixed(6)
          .replace(/\.?0+$/, '');
        const targetWei = parseUnits(targetStr || '0', 18);

        const [usdtBal, bnbBal, allowance] = await Promise.all([
          publicClient.readContract({
            address: usdtAddr,
            abi: BEP20_ABI,
            functionName: 'balanceOf',
            args: [account.address],
          }),
          publicClient.getBalance({ address: account.address }),
          publicClient.readContract({
            address: usdtAddr,
            abi: BEP20_ABI,
            functionName: 'allowance',
            args: [account.address, ME_BSC_BRIDGE_CONTRACT],
          }),
        ]);

        // Use min(targetWei, available relayer balance) floored to 6dp so Switch micro-fee variance never fails!
        const usableWeiRaw = usdtBal < targetWei ? usdtBal : targetWei;
        const usableStr = floorUnitsString(usableWeiRaw, 18, 6).replace(
          /\.?0+$/,
          ''
        );
        const usableNum = Number(usableStr);
        if (!Number.isFinite(usableNum) || usableNum < MIN_BRIDGE_AMOUNT) {
          // Switch may still be broadcasting the BSC USDT transfer — stay pending/idle so next poll retries!
          const waiting: SwitchOnrampOrder = {
            ...current,
            bridgeStatus: 'idle',
            bridgeError: null,
            updatedAt: new Date().toISOString(),
          };
          saveSwitchOnrampOrder(waiting);
          return waiting;
        }

        if (bnbBal < parseUnits('0.0003', 18)) {
          throw new Error(
            'Auto-bridge relayer needs a small BNB gas top-up on BNB Smart Chain.'
          );
        }

        const bridgeWei = parseUnits(usableStr, 18);

        if (allowance < bridgeWei) {
          const approveHash = await walletClient.writeContract({
            address: usdtAddr,
            abi: BEP20_ABI,
            functionName: 'approve',
            args: [ME_BSC_BRIDGE_CONTRACT, bridgeWei],
            account,
            chain: bscMainnetChain,
          });
          const appReceipt = await publicClient.waitForTransactionReceipt({
            hash: approveHash,
            timeout: 90_000,
          });
          if (appReceipt.status !== 'success') {
            throw new Error('Relayer USDT approval reverted on BNB Chain.');
          }
        }

        const txHash = await walletClient.writeContract({
          address: ME_BSC_BRIDGE_CONTRACT,
          abi: ME_BSC_BRIDGE_ABI,
          functionName: 'sendToMe',
          args: [usdtAddr, parsedDest.dest.bytes32Destination, bridgeWei],
          account,
          chain: bscMainnetChain,
        });

        const url = bscScanTxUrl(txHash);
        // Save txHash immediately before waiting for confirmation so timeout never loses it!
        const submitted: SwitchOnrampOrder = {
          ...current,
          switchStatus: 'completed',
          bridgeStatus: 'bridged',
          bridgeTxHash: txHash,
          bridgeExplorerUrl: url,
          bridgedUsdt: usableStr,
          bridgeError: null,
          updatedAt: new Date().toISOString(),
        };
        saveSwitchOnrampOrder(submitted);

        // Wait briefly for BSC confirmation (don't overwrite saved hash on timeout)
        await publicClient
          .waitForTransactionReceipt({ hash: txHash, timeout: 45_000 })
          .catch(() => null);

        return submitted;
      } catch (err) {
        const failed: SwitchOnrampOrder = {
          ...current,
          bridgeStatus: 'failed',
          bridgeError:
            err instanceof Error
              ? err.message
              : 'Auto-bridge to ME Network failed.',
          updatedAt: new Date().toISOString(),
        };
        saveSwitchOnrampOrder(failed);
        return failed;
      }
    };

    // Serialize relayer txs to prevent BSC nonce collisions
    const queued = relayerQueue.then(run, run);
    relayerQueue = queued.catch(() => {});
    return queued;
  })().finally(() => {
    inflightRefs.delete(reference);
  });

  inflightRefs.set(reference, job);
  return job;
}

export function createInitialSwitchOrder(params: {
  reference: string;
  country: string;
  currency: string;
  channel: 'BANK' | 'MOBILEMONEY';
  sourceAmount: number;
  amountNgn: number;
  expectedUsdt: number;
  rate: number;
  userDestHex: Address;
  userDestMe: string;
  userDestBytes32: Hex;
  deliveryMode: 'auto-bridge' | 'direct-bsc';
  switchWalletTarget: Address;
  bankName: string;
  accountNumber: string;
  accountName: string;
  paymentUrl: string | null;
  note: string[];
  expiresAt: string | null;
}): SwitchOnrampOrder {
  const now = new Date().toISOString();
  const order: SwitchOnrampOrder = {
    ...params,
    userDestHex: getAddress(params.userDestHex),
    switchWalletTarget: getAddress(params.switchWalletTarget),
    switchStatus: 'waiting',
    bridgeStatus: params.deliveryMode === 'auto-bridge' ? 'idle' : 'manual',
    bridgeTxHash: null,
    bridgeExplorerUrl: null,
    bridgeError: null,
    bridgedUsdt: null,
    createdAt: now,
    updatedAt: now,
  };
  saveSwitchOnrampOrder(order);
  return order;
}
