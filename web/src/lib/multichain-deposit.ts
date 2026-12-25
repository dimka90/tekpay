import https from 'node:https';

export interface MultichainDepositRail {
  id: string;
  chain: string;
  chainShort: string;
  token: 'USDC' | 'USDT';
  networkNote: string;
  assetId: string;
  decimals: number;
  minUsd: number;
  defaultUsd: number;
  isEvm: boolean;
  fallbackRefundAddress: string;
}

export const BSC_USDT_ONECLICK_ASSET_ID =
  'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near';

/**
 * Live-verified 1Click Intent origin assets routing into BSC USDT (BEP-20)
 * for TekPay's automatic Meta Earth Gravity Bridge relayer.
 */
export const MULTICHAIN_DEPOSIT_RAILS: readonly MultichainDepositRail[] = [
  {
    id: 'base-usdc',
    chain: 'Base',
    chainShort: 'BASE',
    token: 'USDC',
    networkNote: 'Base Mainnet · ~30s',
    assetId: 'nep141:base-0x833589fcd6edb6e08f4c7c32d4f71b54bda02913.omft.near',
    decimals: 6,
    minUsd: 2,
    defaultUsd: 10,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'bsc-usdc',
    chain: 'BNB Chain',
    chainShort: 'BSC',
    token: 'USDC',
    networkNote: 'BEP-20 · ~30s',
    assetId: 'nep141:bnb-0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d.omdep.near',
    decimals: 18,
    minUsd: 2,
    defaultUsd: 10,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'arb-usdc',
    chain: 'Arbitrum',
    chainShort: 'ARB',
    token: 'USDC',
    networkNote: 'Arbitrum One · ~30s',
    assetId: 'nep141:arb-0xaf88d065e77c8cc2239327c5edb3a432268e5831.omft.near',
    decimals: 6,
    minUsd: 2,
    defaultUsd: 10,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'pol-usdt',
    chain: 'Polygon',
    chainShort: 'POL',
    token: 'USDT',
    networkNote: 'Polygon PoS · ~40s',
    assetId: 'nep141:pol-0xc2132d05d31c914a87c6611c10748aeb04b58e8f.omdep.near',
    decimals: 6,
    minUsd: 2,
    defaultUsd: 10,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'pol-usdc',
    chain: 'Polygon',
    chainShort: 'POL',
    token: 'USDC',
    networkNote: 'Polygon PoS · ~40s',
    assetId: 'nep141:pol-0x3c499c542cef5e3811e1192ce70d8cc03d5c3359.omdep.near',
    decimals: 6,
    minUsd: 2,
    defaultUsd: 10,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'eth-usdt',
    chain: 'Ethereum',
    chainShort: 'ETH',
    token: 'USDT',
    networkNote: 'ERC-20 · ~60s',
    assetId: 'nep141:eth-0xdac17f958d2ee523a2206206994597c13d831ec7.omft.near',
    decimals: 6,
    minUsd: 5,
    defaultUsd: 25,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'eth-usdc',
    chain: 'Ethereum',
    chainShort: 'ETH',
    token: 'USDC',
    networkNote: 'ERC-20 · ~60s',
    assetId: 'nep141:eth-0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48.omft.near',
    decimals: 6,
    minUsd: 5,
    defaultUsd: 25,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'tron-usdt',
    chain: 'TRON',
    chainShort: 'TRX',
    token: 'USDT',
    networkNote: 'TRC-20 · min $100',
    assetId: 'nep141:tron-d28a265909efecdcee7c5028585214ea0b96f015.omft.near',
    decimals: 6,
    minUsd: 100,
    defaultUsd: 100,
    isEvm: false,
    fallbackRefundAddress: 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb',
  },
] as const;

export function findMultichainRail(id?: string | null): MultichainDepositRail | null {
  if (!id) return null;
  const clean = id.trim().toLowerCase();
  return MULTICHAIN_DEPOSIT_RAILS.find((r) => r.id === clean) || null;
}

function toMinorUnits(amount: number, decimals: number): string {
  const fixed = amount.toFixed(Math.min(decimals, 8));
  const [whole, frac = ''] = fixed.split('.');
  const padded = frac.padEnd(decimals, '0').slice(0, decimals);
  const scale = 10n ** BigInt(decimals);
  const minor = BigInt(whole || '0') * scale + BigInt(padded || '0');
  if (minor <= 0n) throw new Error('Amount must be greater than zero.');
  return minor.toString();
}

const ONECLICK_BASE = (
  process.env.ONECLICK_API_URL?.trim() || 'https://1click.chaindefuser.com'
).replace(/\/+$/, '');

function oneClickRequest<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(`${ONECLICK_BASE}${path}`);
    const payload = body ? JSON.stringify(body) : undefined;
    const jwt = process.env.ONECLICK_JWT?.trim();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(payload
        ? {
            'Content-Type': 'application/json',
            'Content-Length': String(Buffer.byteLength(payload)),
          }
        : {}),
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
    };

    const req = https.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers,
        family: 4,
        timeout: 18_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: unknown = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = null;
          }
          const code = res.statusCode || 500;
          if (code < 200 || code >= 300) {
            const msg =
              (json as { message?: string; error?: string } | null)?.message ||
              (json as { error?: string } | null)?.error ||
              `Deposit quote failed (HTTP ${code}).`;
            reject(new Error(msg));
            return;
          }
          resolve(json as T);
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Deposit quote timed out. Please try again.'));
    });
    req.on('error', (err) => {
      reject(new Error(err.message || 'Could not reach deposit routing service.'));
    });
    if (payload) req.write(payload);
    req.end();
  });
}

export interface MultichainQuoteResult {
  depositAddress: string;
  amountInFormatted: string;
  amountOutFormatted: string;
  timeEstimate: number;
  deadline: string;
}

export async function createMultichainDepositQuote(params: {
  rail: MultichainDepositRail;
  amount: number;
  recipientBscAddress: string;
  refundAddress?: string;
}): Promise<MultichainQuoteResult> {
  const amountMinor = toMinorUnits(params.amount, params.rail.decimals);
  const deadline = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const refundTo =
    params.rail.isEvm && params.refundAddress && /^0x[0-9a-fA-F]{40}$/.test(params.refundAddress)
      ? params.refundAddress
      : params.rail.fallbackRefundAddress;

  const res = await oneClickRequest<{
    quote?: {
      depositAddress?: string;
      amountInFormatted?: string;
      amountOutFormatted?: string;
      timeEstimate?: number;
      deadline?: string;
    };
  }>('POST', '/v0/quote', {
    dry: false,
    swapType: 'EXACT_INPUT',
    slippageTolerance: 100,
    originAsset: params.rail.assetId,
    depositType: 'ORIGIN_CHAIN',
    destinationAsset: BSC_USDT_ONECLICK_ASSET_ID,
    amount: amountMinor,
    refundTo,
    refundType: 'ORIGIN_CHAIN',
    recipient: params.recipientBscAddress,
    recipientType: 'DESTINATION_CHAIN',
    deadline,
  });

  const q = res.quote;
  if (!q?.depositAddress) {
    throw new Error('Could not generate a deposit address right now. Please try again.');
  }
  return {
    depositAddress: q.depositAddress,
    amountInFormatted: q.amountInFormatted || String(params.amount),
    amountOutFormatted: q.amountOutFormatted || String(params.amount),
    timeEstimate: Number(q.timeEstimate || 45),
    deadline: q.deadline || deadline,
  };
}

export interface MultichainStatusResult {
  rawStatus: string;
  normalized: 'waiting' | 'processing' | 'completed' | 'failed';
  amountOutUsdt: number | null;
}

export async function getMultichainDepositStatus(
  depositAddress: string
): Promise<MultichainStatusResult> {
  const res = await oneClickRequest<{
    status?: string;
    swapDetails?: {
      amountOutFormatted?: string;
    };
  }>('GET', `/v0/status?depositAddress=${encodeURIComponent(depositAddress)}`);

  const raw = String(res?.status || 'PENDING_DEPOSIT').toUpperCase();
  let normalized: MultichainStatusResult['normalized'] = 'waiting';
  if (raw === 'SUCCESS') normalized = 'completed';
  else if (raw === 'FAILED' || raw === 'REFUNDED' || raw === 'INCOMPLETE_DEPOSIT') {
    normalized = 'failed';
  } else if (raw === 'KNOWN_DEPOSIT_TX' || raw === 'PROCESSING') {
    normalized = 'processing';
  }

  const outNum = Number(res?.swapDetails?.amountOutFormatted ?? NaN);
  return {
    rawStatus: raw,
    normalized,
    amountOutUsdt: Number.isFinite(outNum) && outNum > 0 ? outNum : null,
  };
}
