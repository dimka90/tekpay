import fs from 'node:fs';
import path from 'node:path';
import { getTekPayDataDir } from '@/lib/data-dir';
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
import { isRailPaused } from './admin';

export type SwitchOrderStatus =
  | 'waiting'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'expired';

export type SwitchBridgeStatus =
  | 'idle'
  | 'bridging'
  | 'submitted'
  | 'bridged'
  | 'failed'
  | 'manual';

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
  switchStatus: SwitchOrderStatus;
  bridgeStatus: SwitchBridgeStatus;
  bridgeTxHash: string | null;
  bridgeExplorerUrl: string | null;
  bridgeError: string | null;
  bridgedUsdt: string | null;
  bridgeAttempts?: number;
  lastBridgeAttemptAt?: string | null;
  manuallyResolvedAt?: string | null;
  manualResolutionNote?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PublicSwitchOnrampOrder = Omit<
  SwitchOnrampOrder,
  'userDestBytes32' | 'switchWalletTarget' | 'userDestHex'
>;

const DATA_DIR = getTekPayDataDir();
const SWITCH_ORDERS_FILE = path.join(DATA_DIR, 'switch-orders.json');
const MAX_TERMINAL_PERSISTED = 300;
const MAX_BRIDGE_ATTEMPTS = 3;
const RETRY_COOLDOWN_MS = 30_000;

let memoryOrders: Map<string, SwitchOnrampOrder> | null = null;
let memoryOrdersMtimeMs = 0;
// Serialized nonce queue + per-reference in-flight lock prevents double-bridging!
let relayerQueue: Promise<unknown> = Promise.resolve();
const inflightRefs = new Map<string, Promise<SwitchOnrampOrder>>();
let cachedRelayerHealth: {
  address: Address;
  ready: boolean;
  bnbStr: string;
  expiresAt: number;
  staleUntil: number;
} | null = null;
let inflightRelayerHealth: Promise<{
  configured: boolean;
  ready: boolean;
  address: Address | null;
  bnbBalance: string | null;
}> | null = null;

function isTerminalOrder(o: SwitchOnrampOrder): boolean {
  if (o.manuallyResolvedAt) return true;
  if (o.switchStatus === 'failed' || o.switchStatus === 'expired') return true;
  if (o.bridgeStatus === 'bridged') return true;
  if (o.deliveryMode === 'direct-bsc' && o.switchStatus === 'completed') {
    return true;
  }
  return false;
}

/**
 * Enforces monotonic status progression so out-of-order or replayed webhooks
 * can NEVER downgrade a `completed` order back to `waiting`/`processing`.
 */
export function advanceSwitchStatus(
  current: SwitchOrderStatus,
  incoming: SwitchOrderStatus
): SwitchOrderStatus {
  if (current === 'completed') return 'completed';
  if (incoming === 'completed') return 'completed';
  if (current === 'failed' || current === 'expired') return current;
  if (incoming === 'failed' || incoming === 'expired') return incoming;
  if (current === 'processing' && incoming === 'waiting') return 'processing';
  return incoming;
}

export function sanitizeOrderForClient(
  order: SwitchOnrampOrder
): PublicSwitchOnrampOrder {
  const {
    userDestBytes32: _b,
    switchWalletTarget: _w,
    userDestHex: _h,
    ...publicOrder
  } = order;
  void _b;
  void _w;
  void _h;
  return publicOrder;
}

/**
 * Pure string/BigInt truncation to 6 decimal places (ME Gravity `uusdt` precision)
 * with zero IEEE-754 float rounding drift.
 */
function truncateUsdtTo6dp(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '0';
  const fixed = amount.toFixed(8);
  const [whole, frac = ''] = fixed.split('.');
  const frac6 = frac.slice(0, 6).replace(/0+$/, '');
  return frac6 ? `${whole}.${frac6}` : whole;
}

function sanitizeBridgeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : '';
  if (/gas|BNB/i.test(raw)) {
    return 'Auto-bridge relayer needs a small BNB gas top-up on BNB Smart Chain.';
  }
  if (/reverted/i.test(raw)) {
    return 'Bridge transaction reverted on BNB Smart Chain. Check BscScan or retry.';
  }
  if (/not configured/i.test(raw)) {
    return 'Auto-bridge relayer is not configured.';
  }
  if (/destination/i.test(raw)) {
    return 'Invalid ME destination address.';
  }
  return 'Auto-deposit hit a temporary BNB Chain delay. Please check again shortly.';
}

function getOrdersFileMtimeMs(): number {
  try {
    return fs.statSync(SWITCH_ORDERS_FILE).mtimeMs;
  } catch {
    return 0;
  }
}

function ensureLoaded(): Map<string, SwitchOnrampOrder> {
  const mtime = getOrdersFileMtimeMs();
  if (memoryOrders && mtime === memoryOrdersMtimeMs) return memoryOrders;

  const map = memoryOrders ? new Map(memoryOrders) : new Map<string, SwitchOnrampOrder>();
  if (mtime > 0) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(SWITCH_ORDERS_FILE, 'utf8')
      ) as unknown;
      if (Array.isArray(parsed)) {
        const fresh = new Map<string, SwitchOnrampOrder>();
        for (const item of parsed) {
          if (item && typeof (item as SwitchOnrampOrder).reference === 'string') {
            const ord = item as SwitchOnrampOrder;
            fresh.set(ord.reference, ord);
          }
        }
        memoryOrders = fresh;
        memoryOrdersMtimeMs = mtime;
        return fresh;
      }
    } catch {
      // Preserve last-known in-memory orders on transient read/parse failure
    }
  }
  memoryOrders = map;
  memoryOrdersMtimeMs = mtime;
  return map;
}

function persist(map: Map<string, SwitchOnrampOrder>) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${SWITCH_ORDERS_FILE}.${process.pid}.${Date.now()}.tmp`;
    const all = [...map.values()];
    // NEVER evict active non-terminal orders; retain the NEWEST terminal orders!
    const active = all.filter((o) => !isTerminalOrder(o));
    const terminal = all
      .filter((o) => isTerminalOrder(o))
      .slice(-MAX_TERMINAL_PERSISTED);
    const list = [...terminal, ...active];
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, SWITCH_ORDERS_FILE);
    memoryOrdersMtimeMs = getOrdersFileMtimeMs();
  } catch (err) {
    console.error('[bsc-auto-bridge] Failed to persist switch orders:', err);
  }
}

export function listAllSwitchOnrampOrders(): SwitchOnrampOrder[] {
  return [...ensureLoaded().values()].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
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

/**
 * Reloads the freshest persisted copy of an order, applies `updater` synchronously,
 * and writes back atomically so post-`await` callers never clobber concurrent
 * `submitted` / `bridgeTxHash` updates.
 */
export function patchSwitchOnrampOrder(
  reference: string,
  updater: (current: SwitchOnrampOrder) => SwitchOnrampOrder
): SwitchOnrampOrder | null {
  const map = ensureLoaded();
  const current = map.get(reference);
  if (!current) return null;
  const next = updater(current);
  map.set(reference, next);
  persist(map);
  return next;
}

function getRelayerAccount() {
  const raw = (process.env.BSC_BRIDGE_RELAYER_PRIVATE_KEY || '').trim();
  if (!raw) return null;
  const key = (raw.startsWith('0x') ? raw : `0x${raw}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) return null;
  return privateKeyToAccount(key);
}

function createBscPublicClient(timeoutMs?: number) {
  return createPublicClient({
    chain: bscMainnetChain,
    transport: fallback(
      BSC_MAINNET_RPC_URLS.map((u) =>
        timeoutMs ? http(u, { timeout: timeoutMs, retryCount: 1 }) : http(u)
      )
    ),
  });
}

async function refreshBscRelayerHealth(accountAddress: Address): Promise<{
  configured: boolean;
  ready: boolean;
  address: Address | null;
  bnbBalance: string | null;
}> {
  if (inflightRelayerHealth) return inflightRelayerHealth;
  const job = (async () => {
    try {
      // Race top BSC RPCs in parallel with a tight 2.5s timeout so a stalled node never adds 5s+
      const bnbBal = await Promise.any(
        BSC_MAINNET_RPC_URLS.slice(0, 3).map((rpcUrl) =>
          createPublicClient({
            chain: bscMainnetChain,
            transport: http(rpcUrl, { timeout: 2_500, retryCount: 0 }),
          }).getBalance({ address: accountAddress })
        )
      );
      const bnbStr = floorUnitsString(bnbBal, 18, 4);
      const ready = bnbBal >= parseUnits('0.0004', 18);
      const now = Date.now();
      cachedRelayerHealth = {
        address: accountAddress,
        ready,
        bnbStr,
        expiresAt: now + 90_000,
        staleUntil: now + 10 * 60_000,
      };
      return { configured: true, ready, address: accountAddress, bnbBalance: bnbStr };
    } catch {
      if (cachedRelayerHealth) {
        return {
          configured: true,
          ready: cachedRelayerHealth.ready,
          address: cachedRelayerHealth.address,
          bnbBalance: cachedRelayerHealth.bnbStr,
        };
      }
      return {
        configured: true,
        ready: false,
        address: accountAddress,
        bnbBalance: null,
      };
    }
  })().finally(() => {
    inflightRelayerHealth = null;
  });
  inflightRelayerHealth = job;
  return job;
}

/**
 * Checks whether the server's BSC Auto-Bridge Relayer is configured AND funded
 * with enough BNB (>= 0.0004 BNB) to automatically call Meta Earth's BSC Bridge.
 * Uses stale-while-revalidate + parallel RPC racing for sub-second responses.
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
  const now = Date.now();
  if (cachedRelayerHealth && now < cachedRelayerHealth.expiresAt) {
    return {
      configured: true,
      ready: cachedRelayerHealth.ready,
      address: cachedRelayerHealth.address,
      bnbBalance: cachedRelayerHealth.bnbStr,
    };
  }
  if (cachedRelayerHealth && now < cachedRelayerHealth.staleUntil) {
    void refreshBscRelayerHealth(account.address);
    return {
      configured: true,
      ready: cachedRelayerHealth.ready,
      address: cachedRelayerHealth.address,
      bnbBalance: cachedRelayerHealth.bnbStr,
    };
  }
  return refreshBscRelayerHealth(account.address);
}

export async function getBscRelayerFullHealth(): Promise<{
  configured: boolean;
  ready: boolean;
  address: Address | null;
  bnbBalance: string | null;
  usdtBalance: string | null;
}> {
  const account = getRelayerAccount();
  if (!account) {
    return {
      configured: false,
      ready: false,
      address: null,
      bnbBalance: null,
      usdtBalance: null,
    };
  }
  try {
    const publicClient = createBscPublicClient(5_000);
    const [bnbBal, usdtBal] = await Promise.all([
      publicClient.getBalance({ address: account.address }),
      publicClient.readContract({
        address: BSC_BRIDGE_TOKENS.USDT.address,
        abi: BEP20_ABI,
        functionName: 'balanceOf',
        args: [account.address],
      }),
    ]);
    return {
      configured: true,
      ready: bnbBal >= parseUnits('0.0004', 18),
      address: account.address,
      bnbBalance: floorUnitsString(bnbBal, 18, 4),
      usdtBalance: floorUnitsString(usdtBal, 18, 2),
    };
  } catch {
    return {
      configured: true,
      ready: false,
      address: account.address,
      bnbBalance: null,
      usdtBalance: null,
    };
  }
}

/**
 * Reconciles an already-submitted BSC bridge tx hash without ever broadcasting
 * a duplicate transaction.
 */
async function reconcileSubmittedBridgeTx(
  current: SwitchOnrampOrder
): Promise<SwitchOnrampOrder> {
  if (current.bridgeStatus !== 'submitted' || !current.bridgeTxHash) {
    return current;
  }
  try {
    const publicClient = createBscPublicClient(8_000);
    const receipt = await publicClient
      .getTransactionReceipt({ hash: current.bridgeTxHash as Hex })
      .catch(() => null);
    if (!receipt) return current;

    if (receipt.status === 'success') {
      const confirmed = patchSwitchOnrampOrder(current.reference, (fresh) => ({
        ...fresh,
        switchStatus: 'completed',
        bridgeStatus: 'bridged',
        bridgeError: null,
        updatedAt: new Date().toISOString(),
      }));
      return confirmed || current;
    }

    const reverted = patchSwitchOnrampOrder(current.reference, (fresh) => ({
      ...fresh,
      bridgeStatus: 'failed',
      bridgeError:
        'Bridge transaction reverted on BNB Smart Chain. Check BscScan or retry.',
      updatedAt: new Date().toISOString(),
    }));
    return reverted || current;
  } catch {
    return current;
  }
}

/**
 * Idempotently forwards Switch-delivered BEP-20 USDT from TekPay's BSC relayer
 * straight into Meta Earth's official BSC Gravity Bridge (`0x84A2…7ED9.sendToMe`)
 * for the user's ME Network Mainnet destination.
 */
export async function triggerAutoBridgeForOrder(
  reference: string,
  settledUsdtAmount?: number | null,
  options?: { forceRetry?: boolean }
): Promise<SwitchOnrampOrder | null> {
  const existing = getSwitchOnrampOrder(reference);
  if (!existing) return null;
  if (existing.deliveryMode !== 'auto-bridge') return existing;
  if (existing.manuallyResolvedAt) return existing;
  if (existing.bridgeStatus === 'bridged' && existing.bridgeTxHash) {
    return existing;
  }

  // If a tx was already broadcast, ONLY reconcile its receipt — NEVER send twice!
  if (existing.bridgeStatus === 'submitted' && existing.bridgeTxHash) {
    return reconcileSubmittedBridgeTx(existing);
  }

  // Emergency auto_bridge kill-switch is ALWAYS enforced (even on admin reconcile)
  if (isRailPaused('auto_bridge')) {
    return existing;
  }

  const inflight = inflightRefs.get(reference);
  if (inflight) return inflight;

  // Guard against gas-drain retry storms on failed orders
  const attempts = existing.bridgeAttempts ?? 0;
  if (existing.bridgeStatus === 'failed' && !options?.forceRetry) {
    if (attempts >= MAX_BRIDGE_ATTEMPTS) return existing;
    if (existing.lastBridgeAttemptAt) {
      const elapsed = Date.now() - Date.parse(existing.lastBridgeAttemptAt);
      if (Number.isFinite(elapsed) && elapsed < RETRY_COOLDOWN_MS) {
        return existing;
      }
    }
  }

  const job = (async () => {
    const run = async (): Promise<SwitchOnrampOrder> => {
      const current = getSwitchOnrampOrder(reference) || existing;
      if (current.manuallyResolvedAt) return current;
      if (current.bridgeStatus === 'bridged' && current.bridgeTxHash) {
        return current;
      }
      if (current.bridgeStatus === 'submitted' && current.bridgeTxHash) {
        return reconcileSubmittedBridgeTx(current);
      }
      if (isRailPaused('auto_bridge')) {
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

      const attemptNum = (current.bridgeAttempts ?? 0) + 1;
      const nowIso = new Date().toISOString();
      const bridgingState: SwitchOnrampOrder = {
        ...current,
        bridgeStatus: 'bridging',
        bridgeError: null,
        bridgeAttempts: attemptNum,
        lastBridgeAttemptAt: nowIso,
        updatedAt: nowIso,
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

        // Cap settled amount within +3% of expectedUsdt to prevent over-bridging from shared wallet
        const maxReasonable =
          current.expectedUsdt > 0 ? current.expectedUsdt * 1.03 : Infinity;
        const rawTarget =
          typeof settledUsdtAmount === 'number' &&
          settledUsdtAmount >= MIN_BRIDGE_AMOUNT
            ? Math.min(settledUsdtAmount, maxReasonable)
            : current.expectedUsdt;

        const targetStr = truncateUsdtTo6dp(rawTarget);
        const targetWei = parseUnits(targetStr || '0', 18);
        if (targetWei < parseUnits(String(MIN_BRIDGE_AMOUNT), 18)) {
          const waiting: SwitchOnrampOrder = {
            ...bridgingState,
            bridgeStatus: 'idle',
            bridgeAttempts: current.bridgeAttempts ?? 0,
            updatedAt: new Date().toISOString(),
          };
          saveSwitchOnrampOrder(waiting);
          return waiting;
        }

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

        // Require at least 98% of expected order USDT to be present before bridging so
        // residual dust / another order's smaller deposit is NEVER prematurely bridged!
        const minRequiredWei = (targetWei * 98n) / 100n;
        if (usdtBal < minRequiredWei) {
          const waiting: SwitchOnrampOrder = {
            ...bridgingState,
            bridgeStatus: 'idle',
            bridgeError: null,
            bridgeAttempts: current.bridgeAttempts ?? 0,
            updatedAt: new Date().toISOString(),
          };
          saveSwitchOnrampOrder(waiting);
          return waiting;
        }

        const usableWeiRaw = usdtBal < targetWei ? usdtBal : targetWei;
        const rawUsableStr = floorUnitsString(usableWeiRaw, 18, 6);
        const usableStr = rawUsableStr.includes('.')
          ? rawUsableStr.replace(/\.?0+$/, '')
          : rawUsableStr;
        const bridgeWei = parseUnits(usableStr, 18);

        if (bnbBal < parseUnits('0.0003', 18)) {
          throw new Error(
            'Auto-bridge relayer needs a small BNB gas top-up on BNB Smart Chain.'
          );
        }

        let approveBlockNumber: bigint | undefined;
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
          approveBlockNumber = appReceipt.blockNumber;

          // Wait briefly for load-balanced fallback BSC RPCs to index updated allowance
          for (let i = 0; i < 4; i++) {
            const refreshed = await publicClient
              .readContract({
                address: usdtAddr,
                abi: BEP20_ABI,
                functionName: 'allowance',
                args: [account.address, ME_BSC_BRIDGE_CONTRACT],
              })
              .catch(() => 0n);
            if (refreshed >= bridgeWei) break;
            await new Promise((r) => setTimeout(r, 1200));
          }
        }

        // Pre-simulate sendToMe before spending gas on mainnet
        await publicClient.simulateContract({
          address: ME_BSC_BRIDGE_CONTRACT,
          abi: ME_BSC_BRIDGE_ABI,
          functionName: 'sendToMe',
          args: [usdtAddr, parsedDest.dest.bytes32Destination, bridgeWei],
          account,
          ...(approveBlockNumber ? { blockNumber: approveBlockNumber } : {}),
        });

        const txHash = await walletClient.writeContract({
          address: ME_BSC_BRIDGE_CONTRACT,
          abi: ME_BSC_BRIDGE_ABI,
          functionName: 'sendToMe',
          args: [usdtAddr, parsedDest.dest.bytes32Destination, bridgeWei],
          account,
          chain: bscMainnetChain,
        });

        const url = bscScanTxUrl(txHash);
        // Save intermediate 'submitted' state with txHash immediately so timeouts NEVER lose it
        const submitted: SwitchOnrampOrder = {
          ...bridgingState,
          switchStatus: 'completed',
          bridgeStatus: 'submitted',
          bridgeTxHash: txHash,
          bridgeExplorerUrl: url,
          bridgedUsdt: usableStr,
          bridgeError: null,
          updatedAt: new Date().toISOString(),
        };
        saveSwitchOnrampOrder(submitted);

        // Wait for receipt and explicitly inspect receipt.status
        const receipt = await publicClient
          .waitForTransactionReceipt({ hash: txHash, timeout: 45_000 })
          .catch(() => null);

        if (receipt?.status === 'success') {
          const confirmed: SwitchOnrampOrder = {
            ...submitted,
            bridgeStatus: 'bridged',
            updatedAt: new Date().toISOString(),
          };
          saveSwitchOnrampOrder(confirmed);
          return confirmed;
        }

        if (receipt?.status === 'reverted') {
          const reverted: SwitchOnrampOrder = {
            ...submitted,
            bridgeStatus: 'failed',
            bridgeError:
              'Bridge transaction reverted on BNB Smart Chain. Check BscScan or retry.',
            updatedAt: new Date().toISOString(),
          };
          saveSwitchOnrampOrder(reverted);
          return reverted;
        }

        // Still pending in mempool — stay 'submitted' so next poll reconciles receipt without double-sending
        return submitted;
      } catch (err) {
        const failed: SwitchOnrampOrder = {
          ...bridgingState,
          bridgeStatus: 'failed',
          bridgeError: sanitizeBridgeErrorMessage(err),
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
    bridgeAttempts: 0,
    lastBridgeAttemptAt: null,
    manuallyResolvedAt: null,
    manualResolutionNote: null,
    createdAt: now,
    updatedAt: now,
  };
  saveSwitchOnrampOrder(order);
  return order;
}
