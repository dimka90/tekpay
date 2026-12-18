import https from 'node:https';
import { NextRequest, NextResponse } from 'next/server';
import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  isAddress,
  type Address,
  type Hex,
} from 'viem';
import { ME_MAINNET_HUB_REST } from '@/lib/me-network';
import {
  BEP20_ABI,
  BSC_BRIDGE_TOKENS,
  BSC_MAINNET_CHAIN_ID,
  BSC_MAINNET_RPC_URLS,
  floorUnitsString,
  hexToMeBech32,
  ME_BSC_BRIDGE_ABI,
  ME_BSC_BRIDGE_CONTRACT,
} from '@/lib/me-bridge';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_RESPONSE_BYTES = 256 * 1024;
const HEX_UINT_RE = /^0x[0-9a-fA-F]+$/;

export interface BridgePoolTelemetry {
  contractAddress: string;
  bscChainId: number;
  bscPool: {
    usdt: number | null;
    usdc: number | null;
  };
  tronPool: {
    usdt: number | null;
    usdc: number | null;
  };
  lastObservedBscBlock: number | null;
  lastObservedEventNonce: number | null;
  bscContractEventNonce: number | null;
  nonceLag: number | null;
  activeRelayers: number;
  relayerHealthy: boolean;
  live: boolean;
  source: 'me-hub+bsc-rpc' | 'bsc-rpc' | 'me-hub' | 'unavailable';
  fetchedAtIso: string;
}

export interface BridgeWalletBalances {
  wallet: string;
  meAddress: string | null;
  bsc: {
    usdt: string | null;
    usdc: string | null;
    usdtMax: string | null;
    usdcMax: string | null;
    bnb: string | null;
  };
  meMainnet: {
    usdt: string | null;
    usdc: string | null;
    mec: string | null;
  };
  degraded: {
    bscRpc: boolean;
    meHub: boolean;
  };
}

let cachedPool: { data: BridgePoolTelemetry; expiresAt: number } | null = null;
let inflightPoolPromise: Promise<BridgePoolTelemetry> | null = null;

// Short bounded per-wallet cache (10s) to prevent upstream RPC amplification
const walletCache = new Map<
  string,
  { data: BridgeWalletBalances; expiresAt: number }
>();
const MAX_WALLET_CACHE = 200;

// Lightweight per-IP sliding window rate limiter (40 req / 60s)
const ipRateMap = new Map<string, { count: number; resetAt: number }>();
const MAX_RATE_BUCKETS = 500;

function checkRateLimit(req: NextRequest): boolean {
  const now = Date.now();
  const forwarded = req.headers.get('x-forwarded-for') || '';
  const ip =
    forwarded.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip')?.trim() ||
    'local';
  const entry = ipRateMap.get(ip);
  if (!entry || now >= entry.resetAt) {
    if (ipRateMap.size >= MAX_RATE_BUCKETS) {
      const oldestKey = ipRateMap.keys().next().value;
      if (oldestKey) ipRateMap.delete(oldestKey);
    }
    ipRateMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 40) return false;
  entry.count += 1;
  return true;
}

/**
 * IPv4-first HTTPS JSON helper (`family: 4`).
 * Avoids Node/undici Happy-Eyeballs IPv6 stalls against Cloudflare/AWS endpoints
 * (`bsc-rpc.publicnode.com` and `hub-api.me-network.me`) in Linux/container runtimes.
 */
function httpsJsonRequest<T>(
  url: string,
  options: { method?: 'GET' | 'POST'; body?: string; timeoutMs?: number } = {}
): Promise<T | null> {
  const { method = 'GET', body, timeoutMs = 6000 } = options;

  return new Promise((resolve) => {
    let settled = false;
    const done = (val: T | null) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (body) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(body));
    }

    const req = https.request(
      url,
      {
        method,
        family: 4,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          done(null);
          return;
        }
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            req.destroy();
            done(null);
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
            done(parsed);
          } catch {
            done(null);
          }
        });
        res.on('error', () => done(null));
      }
    );

    req.on('timeout', () => {
      req.destroy();
      done(null);
    });
    req.on('error', () => done(null));

    if (body) req.write(body);
    req.end();
  });
}

async function bscRpcCall<T = Hex>(
  method: string,
  params: unknown[],
  timeoutMs = 3500
): Promise<T | null> {
  const payload = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
  for (const rpcUrl of BSC_MAINNET_RPC_URLS) {
    const res = await httpsJsonRequest<{ result?: T; error?: unknown }>(rpcUrl, {
      method: 'POST',
      body: payload,
      timeoutMs,
    });
    if (res && res.result !== undefined && !res.error) {
      return res.result;
    }
  }
  return null;
}

async function bscEthCallUint256(to: Address, data: Hex): Promise<bigint | null> {
  const hex = await bscRpcCall<Hex>('eth_call', [{ to, data }, 'latest']);
  if (!hex || !HEX_UINT_RE.test(hex)) return null;
  try {
    return BigInt(hex);
  } catch {
    return null;
  }
}

async function bscReadBalanceOf(token: Address, account: Address): Promise<bigint | null> {
  const data = encodeFunctionData({
    abi: BEP20_ABI,
    functionName: 'balanceOf',
    args: [account],
  });
  return bscEthCallUint256(token, data);
}

async function bscReadNativeBalance(account: Address): Promise<bigint | null> {
  const hex = await bscRpcCall<Hex>('eth_getBalance', [account, 'latest']);
  if (!hex || !HEX_UINT_RE.test(hex)) return null;
  try {
    return BigInt(hex);
  } catch {
    return null;
  }
}

async function fetchBridgePoolTelemetryFresh(): Promise<BridgePoolTelemetry> {
  const base = ME_MAINNET_HUB_REST.replace(/\/$/, '');
  const nonceCallData = encodeFunctionData({
    abi: ME_BSC_BRIDGE_ABI,
    functionName: 'state_lastEventNonce',
  });

  const [
    bscTokens,
    tronTokens,
    bscHeight,
    bscRelayers,
    rpcBridgeUsdt,
    rpcBridgeUsdc,
    rpcNonceRaw,
    rpcBlockHex,
  ] = await Promise.all([
    httpsJsonRequest<{
      bridge_tokens?: Array<{ symbol?: string; denom?: string; supply?: string }>;
    }>(`${base}/gravity/v1/bridge_tokens?chain_name=bsc`, { timeoutMs: 6500 }),
    httpsJsonRequest<{
      bridge_tokens?: Array<{ symbol?: string; denom?: string; supply?: string }>;
    }>(`${base}/gravity/v1/bridge_tokens?chain_name=tron`, { timeoutMs: 6500 }),
    httpsJsonRequest<{
      external_block_height?: string;
      last_observed_event_nonce?: string;
    }>(`${base}/gravity/v1/last_observed_block_height?chain_name=bsc`, {
      timeoutMs: 6500,
    }),
    httpsJsonRequest<{
      relayer_set?: { members?: Array<{ power?: string }> };
    }>(`${base}/gravity/v1/current_relayer_set?chain_name=bsc`, {
      timeoutMs: 6500,
    }),
    bscReadBalanceOf(BSC_BRIDGE_TOKENS.USDT.address, ME_BSC_BRIDGE_CONTRACT),
    bscReadBalanceOf(BSC_BRIDGE_TOKENS.USDC.address, ME_BSC_BRIDGE_CONTRACT),
    bscRpcCall<Hex>('eth_call', [{ to: ME_BSC_BRIDGE_CONTRACT, data: nonceCallData }, 'latest']),
    bscRpcCall<Hex>('eth_blockNumber', []),
  ]);

  const parseSupply6 = (
    list: Array<{ symbol?: string; denom?: string; supply?: string }> | undefined,
    symbol: string
  ): number | null => {
    const row = (list || []).find(
      (t) =>
        (t.symbol || '').toUpperCase() === symbol.toUpperCase() ||
        (t.denom || '').toLowerCase() === `u${symbol.toLowerCase()}`
    );
    if (!row?.supply || !/^\d+$/.test(row.supply)) return null;
    const floored = Number(floorUnitsString(BigInt(row.supply), 6, 2));
    return Number.isFinite(floored) ? floored : null;
  };

  let rpcEventNonce: number | null = null;
  if (rpcNonceRaw && HEX_UINT_RE.test(rpcNonceRaw)) {
    try {
      const decoded = decodeFunctionResult({
        abi: ME_BSC_BRIDGE_ABI,
        functionName: 'state_lastEventNonce',
        data: rpcNonceRaw,
      });
      rpcEventNonce = Number(decoded);
    } catch {
      rpcEventNonce = null;
    }
  }

  let rpcBlockNum: number | null = null;
  if (rpcBlockHex && HEX_UINT_RE.test(rpcBlockHex)) {
    try {
      rpcBlockNum = Number(BigInt(rpcBlockHex));
    } catch {
      rpcBlockNum = null;
    }
  }

  const hubEventNonce =
    bscHeight?.last_observed_event_nonce &&
    /^\d+$/.test(bscHeight.last_observed_event_nonce)
      ? Number(bscHeight.last_observed_event_nonce)
      : null;

  const hubUsdt = parseSupply6(bscTokens?.bridge_tokens, 'USDT');
  const hubUsdc = parseSupply6(bscTokens?.bridge_tokens, 'USDC');
  const rpcUsdt =
    rpcBridgeUsdt !== null ? Number(floorUnitsString(rpcBridgeUsdt, 18, 2)) : null;
  const rpcUsdc =
    rpcBridgeUsdc !== null ? Number(floorUnitsString(rpcBridgeUsdc, 18, 2)) : null;

  const hasHub = Boolean(bscTokens?.bridge_tokens?.length || hubEventNonce !== null);
  const hasRpc = rpcUsdt !== null || rpcUsdc !== null || rpcEventNonce !== null;
  const activeRelayers = bscRelayers?.relayer_set?.members?.length || 0;

  const nonceLag =
    rpcEventNonce !== null && hubEventNonce !== null
      ? Math.max(0, rpcEventNonce - hubEventNonce)
      : null;

  const relayerHealthy =
    (hasHub ? activeRelayers > 0 : hasRpc) && (nonceLag === null || nonceLag <= 5);

  const source: BridgePoolTelemetry['source'] =
    hasHub && hasRpc
      ? 'me-hub+bsc-rpc'
      : hasHub
        ? 'me-hub'
        : hasRpc
          ? 'bsc-rpc'
          : 'unavailable';

  const data: BridgePoolTelemetry = {
    contractAddress: ME_BSC_BRIDGE_CONTRACT,
    bscChainId: BSC_MAINNET_CHAIN_ID,
    bscPool: {
      usdt: hubUsdt ?? rpcUsdt,
      usdc: hubUsdc ?? rpcUsdc,
    },
    tronPool: {
      usdt: parseSupply6(tronTokens?.bridge_tokens, 'USDT'),
      usdc: parseSupply6(tronTokens?.bridge_tokens, 'USDC'),
    },
    lastObservedBscBlock:
      bscHeight?.external_block_height && /^\d+$/.test(bscHeight.external_block_height)
        ? Number(bscHeight.external_block_height)
        : rpcBlockNum,
    lastObservedEventNonce: hubEventNonce ?? rpcEventNonce,
    bscContractEventNonce: rpcEventNonce,
    nonceLag,
    activeRelayers,
    relayerHealthy,
    live: hasHub || hasRpc,
    source,
    fetchedAtIso: new Date().toISOString(),
  };

  cachedPool = {
    data,
    expiresAt: Date.now() + (data.live ? 30_000 : 5_000),
  };
  return data;
}

async function getBridgePoolTelemetry(): Promise<BridgePoolTelemetry> {
  if (cachedPool && Date.now() < cachedPool.expiresAt) {
    return cachedPool.data;
  }
  if (!inflightPoolPromise) {
    inflightPoolPromise = fetchBridgePoolTelemetryFresh().finally(() => {
      inflightPoolPromise = null;
    });
  }
  return inflightPoolPromise;
}

async function getWalletBridgeBalances(wallet: Address): Promise<BridgeWalletBalances> {
  const key = wallet.toLowerCase();
  const cached = walletCache.get(key);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const meAddress = hexToMeBech32(wallet);
  const [bscUsdt, bscUsdc, bscBnb, meMainnetBal] = await Promise.all([
    bscReadBalanceOf(BSC_BRIDGE_TOKENS.USDT.address, wallet),
    bscReadBalanceOf(BSC_BRIDGE_TOKENS.USDC.address, wallet),
    bscReadNativeBalance(wallet),
    meAddress
      ? httpsJsonRequest<{
          balances?: Array<{ denom: string; amount: string }>;
        }>(
          `${ME_MAINNET_HUB_REST.replace(/\/$/, '')}/cosmos/bank/v1beta1/balances/${encodeURIComponent(meAddress)}`,
          { timeoutMs: 6500 }
        )
      : Promise.resolve(null),
  ]);

  const meHubOk = Boolean(meMainnetBal && Array.isArray(meMainnetBal.balances));
  const findMeCoin = (denom: string, exp: number, dp: number): string | null => {
    if (!meHubOk) return null;
    const entry = (meMainnetBal?.balances || []).find((b) => b.denom === denom);
    if (!entry || !/^\d+$/.test(entry.amount)) {
      return `0.${'0'.repeat(dp)}`;
    }
    return floorUnitsString(BigInt(entry.amount), exp, dp);
  };

  const bscRpcDegraded = bscUsdt === null || bscUsdc === null || bscBnb === null;

  const data: BridgeWalletBalances = {
    wallet,
    meAddress,
    bsc: {
      usdt: bscUsdt !== null ? floorUnitsString(bscUsdt, 18, 2) : null,
      usdc: bscUsdc !== null ? floorUnitsString(bscUsdc, 18, 2) : null,
      usdtMax:
        bscUsdt !== null
          ? floorUnitsString(bscUsdt, 18, 6).replace(/\.?0+$/, '') || '0'
          : null,
      usdcMax:
        bscUsdc !== null
          ? floorUnitsString(bscUsdc, 18, 6).replace(/\.?0+$/, '') || '0'
          : null,
      bnb: bscBnb !== null ? floorUnitsString(bscBnb, 18, 4) : null,
    },
    meMainnet: {
      usdt: findMeCoin('uusdt', 6, 2),
      usdc: findMeCoin('uusdc', 6, 2),
      mec: findMeCoin('umec', 8, 4),
    },
    degraded: {
      bscRpc: bscRpcDegraded,
      meHub: !meHubOk,
    },
  };

  if (walletCache.size >= MAX_WALLET_CACHE) {
    const oldestKey = walletCache.keys().next().value;
    if (oldestKey) walletCache.delete(oldestKey);
  }
  walletCache.set(key, {
    data,
    expiresAt: Date.now() + (bscRpcDegraded || !meHubOk ? 3_000 : 10_000),
  });
  return data;
}

export async function GET(req: NextRequest) {
  if (!checkRateLimit(req)) {
    return NextResponse.json(
      { ok: false, error: 'Too many bridge telemetry requests. Try again shortly.' },
      { status: 429 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const rawWallet = (searchParams.get('wallet') || '').trim();
    const validWallet = rawWallet && isAddress(rawWallet) ? getAddress(rawWallet) : null;

    // Fetch pool telemetry & wallet balances concurrently to minimize latency
    const [pool, walletBalances] = await Promise.all([
      getBridgePoolTelemetry(),
      validWallet ? getWalletBridgeBalances(validWallet) : Promise.resolve(null),
    ]);

    return NextResponse.json({
      ok: true,
      pool,
      walletBalances,
    });
  } catch {
    return NextResponse.json(
      {
        ok: true,
        pool: {
          contractAddress: ME_BSC_BRIDGE_CONTRACT,
          bscChainId: BSC_MAINNET_CHAIN_ID,
          bscPool: { usdt: null, usdc: null },
          tronPool: { usdt: null, usdc: null },
          lastObservedBscBlock: null,
          lastObservedEventNonce: null,
          bscContractEventNonce: null,
          nonceLag: null,
          activeRelayers: 0,
          relayerHealthy: false,
          live: false,
          source: 'unavailable',
          fetchedAtIso: new Date().toISOString(),
        } satisfies BridgePoolTelemetry,
        walletBalances: null,
      },
      { status: 200 }
    );
  }
}
