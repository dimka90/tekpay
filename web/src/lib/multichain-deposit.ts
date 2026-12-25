import https from 'node:https';
import {
  BSC_USDT_ONECLICK_ASSET_ID,
  findMultichainRail,
  MULTICHAIN_DEPOSIT_RAILS,
  type MultichainDepositRail,
} from './multichain-rails';

export {
  BSC_USDT_ONECLICK_ASSET_ID,
  findMultichainRail,
  MULTICHAIN_DEPOSIT_RAILS,
  type MultichainDepositRail,
};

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
