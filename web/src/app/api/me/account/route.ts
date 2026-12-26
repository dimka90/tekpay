import https from 'node:https';
import { NextRequest, NextResponse } from 'next/server';
import { isAddress, type Address } from 'viem';
import { explorerTxUrl, ME_MAINNET_HUB_REST } from '@/lib/me-network';
import {
  floorUnitsString,
  hexToMeBech32,
  parseMeBridgeDestination,
} from '@/lib/me-bridge';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_RESPONSE_BYTES = 512 * 1024;
const CACHE_TTL_MS = 12_000;
const MAX_CACHE_ENTRIES = 200;

export interface MeMainnetTxItem {
  id: string;
  txHash: string;
  title: string;
  subtitle: string;
  amountLabel: string;
  direction: 'in' | 'out';
  status: 'Settled';
  explorerUrl: string;
  explorerLabel: 'ME Explorer';
  timestampIso: string;
}

export interface MeAccountSnapshot {
  meAddress: string;
  mainnet: {
    usdt: string;
    usdc: string;
    mec: string;
    usdtNum: number;
    usdcNum: number;
    mecNum: number;
  };
  txs: MeMainnetTxItem[];
  live: boolean;
}

const accountCache = new Map<
  string,
  { data: MeAccountSnapshot; expiresAt: number }
>();

function ipv4GetJson<T>(url: string, timeoutMs = 8500): Promise<T | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: T | null) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    const req = https.request(
      url,
      {
        method: 'GET',
        family: 4,
        timeout: timeoutMs,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'TekPay/1.0',
        },
      },
      (res) => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          finish(null);
          return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > MAX_RESPONSE_BYTES) {
            req.destroy();
            finish(null);
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          try {
            finish(JSON.parse(Buffer.concat(chunks).toString('utf8')) as T);
          } catch {
            finish(null);
          }
        });
        res.on('error', () => finish(null));
      }
    );

    req.on('timeout', () => {
      req.destroy();
      finish(null);
    });
    req.on('error', () => finish(null));
    req.end();
  });
}

async function ipv4GetJsonWithRetry<T>(url: string): Promise<T | null> {
  const first = await ipv4GetJson<T>(url, 7500);
  if (first !== null) return first;
  return ipv4GetJson<T>(url, 8500);
}

interface CosmosTxResponse {
  txhash?: string;
  code?: number;
  timestamp?: string;
  tx?: {
    body?: {
      messages?: Array<{ '@type'?: string }>;
    };
  };
  events?: Array<{
    type?: string;
    attributes?: Array<{ key?: string; value?: string }>;
  }>;
}

function parseCoinAmount(
  raw: string
): { symbol: 'USDT' | 'USDC' | 'MEC'; formatted: string } | null {
  // Handle comma-separated coins like "1057488uusdt,20000umec"
  for (const part of raw.split(',')) {
    const m = part.trim().match(/^(\d+)(uusdt|uusdc|umec)$/i);
    if (!m) continue;
    const units = BigInt(m[1]);
    const denom = m[2].toLowerCase();
    if (denom === 'uusdt') {
      const full = floorUnitsString(units, 6, 6).replace(/0+$/, '');
      const clean = full.endsWith('.')
        ? `${full}00`
        : full.includes('.') && full.split('.')[1].length === 1
          ? `${full}0`
          : full;
      return { symbol: 'USDT', formatted: clean };
    }
    if (denom === 'uusdc') {
      const full = floorUnitsString(units, 6, 6).replace(/0+$/, '');
      const clean = full.endsWith('.')
        ? `${full}00`
        : full.includes('.') && full.split('.')[1].length === 1
          ? `${full}0`
          : full;
      return { symbol: 'USDC', formatted: clean };
    }
    if (denom === 'umec') {
      return { symbol: 'MEC', formatted: floorUnitsString(units, 8, 4) };
    }
  }
  return null;
}

function parseCosmosTx(
  tx: CosmosTxResponse,
  meAddress: string,
  direction: 'in' | 'out'
): MeMainnetTxItem | null {
  const hash = (tx.txhash || '').trim();
  if (!hash || (typeof tx.code === 'number' && tx.code !== 0)) return null;

  const targetAddr = meAddress.toLowerCase();
  const events = Array.isArray(tx.events) ? tx.events : [];
  let matchedCoin: { symbol: 'USDT' | 'USDC' | 'MEC'; formatted: string } | null =
    null;

  // Cosmos AnteHandler emits gas fee (umec) as the first coin_spent event, followed by
  // the actual MsgSend/MsgSendToExternal transfer event. Prefer USDT/USDC or the last
  // matching event so we display the real transfer amount instead of the gas fee!
  for (const ev of events) {
    if (
      (direction === 'in' && ev.type === 'coin_received') ||
      (direction === 'out' && ev.type === 'coin_spent')
    ) {
      const attrs = Array.isArray(ev.attributes) ? ev.attributes : [];
      const addrKey = direction === 'in' ? 'receiver' : 'spender';
      const addrVal = attrs
        .find((a) => a.key === addrKey)
        ?.value?.toLowerCase();
      const amtVal = attrs.find((a) => a.key === 'amount')?.value || '';
      if (addrVal === targetAddr && amtVal) {
        const parsed = parseCoinAmount(amtVal);
        if (parsed) {
          if (parsed.symbol === 'USDT' || parsed.symbol === 'USDC') {
            matchedCoin = parsed;
            break;
          }
          // Keep updating so a real MEC transfer overrides the earlier AnteHandler gas fee
          matchedCoin = parsed;
        }
      }
    }
  }

  if (!matchedCoin) return null;

  const msgTypes = (tx.tx?.body?.messages || []).map((m) =>
    String(m?.['@type'] || '')
  );
  const isDepositClaim = msgTypes.some((t) =>
    /MsgSendToMeClaim|SendToMe/i.test(t)
  );

  const title =
    direction === 'in'
      ? isDepositClaim
        ? 'ME Network Deposit'
        : 'Received on ME Network'
      : 'Sent on ME Network';
  const subtitle = isDepositClaim
    ? 'Credited to ME Network Mainnet'
    : 'ME Network Mainnet';

  return {
    id: `me-${hash.slice(0, 16).toLowerCase()}`,
    txHash: hash,
    title,
    subtitle,
    amountLabel: `${direction === 'in' ? '+' : '−'}${matchedCoin.formatted} ${matchedCoin.symbol}`,
    direction,
    status: 'Settled',
    explorerUrl: explorerTxUrl(hash, 'mainnet'),
    explorerLabel: 'ME Explorer',
    timestampIso: tx.timestamp || new Date().toISOString(),
  };
}

export async function GET(req: NextRequest) {
  const walletParam = (req.nextUrl.searchParams.get('wallet') || '').trim();
  const meParam = (req.nextUrl.searchParams.get('meAddress') || '').trim();
  const bypassCache = req.nextUrl.searchParams.get('fresh') === '1';

  let meAddress: string | null = null;
  const rawInput = meParam || walletParam;
  if (rawInput) {
    if (isAddress(rawInput)) {
      meAddress = hexToMeBech32(rawInput as Address);
    } else {
      const parsed = parseMeBridgeDestination(rawInput);
      if (parsed.ok && parsed.dest.meAddress) meAddress = parsed.dest.meAddress;
    }
  }

  if (!meAddress) {
    return NextResponse.json(
      { ok: false, error: 'Valid wallet or me1… address is required.' },
      { status: 400 }
    );
  }

  const cached = accountCache.get(meAddress);
  if (!bypassCache && cached && Date.now() < cached.expiresAt) {
    return NextResponse.json({ ok: true, ...cached.data });
  }

  const base = ME_MAINNET_HUB_REST.replace(/\/$/, '');
  const encAddr = encodeURIComponent(meAddress);
  const [balResp, recvResp, spentResp] = await Promise.all([
    ipv4GetJsonWithRetry<{
      balances?: Array<{ denom: string; amount: string }>;
    }>(`${base}/cosmos/bank/v1beta1/balances/${encAddr}`),
    ipv4GetJsonWithRetry<{ tx_responses?: CosmosTxResponse[] }>(
      `${base}/cosmos/tx/v1beta1/txs?events=coin_received.receiver%3D%27${encAddr}%27&pagination.limit=12&order_by=ORDER_BY_DESC`
    ),
    ipv4GetJsonWithRetry<{ tx_responses?: CosmosTxResponse[] }>(
      `${base}/cosmos/tx/v1beta1/txs?events=coin_spent.spender%3D%27${encAddr}%27&pagination.limit=12&order_by=ORDER_BY_DESC`
    ),
  ]);

  const live = Boolean(balResp && Array.isArray(balResp.balances));
  const rawList = balResp?.balances || [];
  const readDenom = (denom: string, exp: number, dp: number) => {
    const row = rawList.find((b) => b.denom === denom);
    if (!row || !/^\d+$/.test(row.amount)) {
      return { str: `0.${'0'.repeat(dp)}`, num: 0 };
    }
    const big = BigInt(row.amount);
    return {
      str: floorUnitsString(big, exp, dp),
      num: Number(big) / Math.pow(10, exp),
    };
  };

  const usdt = readDenom('uusdt', 6, 2);
  const usdc = readDenom('uusdc', 6, 2);
  const mec = readDenom('umec', 8, 4);

  const txMap = new Map<string, MeMainnetTxItem>();
  for (const rawTx of recvResp?.tx_responses || []) {
    const parsed = parseCosmosTx(rawTx, meAddress, 'in');
    if (parsed && !txMap.has(parsed.txHash)) txMap.set(parsed.txHash, parsed);
  }
  for (const rawTx of spentResp?.tx_responses || []) {
    const parsed = parseCosmosTx(rawTx, meAddress, 'out');
    if (parsed && !txMap.has(parsed.txHash)) txMap.set(parsed.txHash, parsed);
  }

  const txs = Array.from(txMap.values())
    .sort((a, b) => Date.parse(b.timestampIso) - Date.parse(a.timestampIso))
    .slice(0, 15);

  const snapshot: MeAccountSnapshot = {
    meAddress,
    mainnet: {
      usdt: usdt.str,
      usdc: usdc.str,
      mec: mec.str,
      usdtNum: usdt.num,
      usdcNum: usdc.num,
      mecNum: mec.num,
    },
    txs,
    live,
  };

  if (live) {
    if (accountCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = accountCache.keys().next().value;
      if (oldest) accountCache.delete(oldest);
    }
    accountCache.set(meAddress, {
      data: snapshot,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
  } else if (cached) {
    return NextResponse.json({ ok: true, ...cached.data });
  }

  return NextResponse.json({ ok: true, ...snapshot });
}
