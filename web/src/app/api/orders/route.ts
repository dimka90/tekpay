import http from 'node:http';
import https from 'node:https';
import { NextRequest, NextResponse } from 'next/server';
import { getAddress, isAddress, keccak256, stringToHex } from 'viem';
import {
  explorerTxUrl,
  ME_SERVER_EVM_RPC,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ADDRESS,
} from '@/lib/me-network';
import {
  listOrdersByMerchant,
  recordShopOrder,
  type ShopOrderRecord,
} from '@/lib/orders';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const TRANSFER_TOPIC = keccak256(
  stringToHex('Transfer(address,address,uint256)')
);
const ORDER_LOCKED_TOPIC = keccak256(
  stringToHex(
    'OrderLocked(bytes32,address,address,address,uint256,uint64,bytes32,bytes32)'
  )
);

interface RpcLogItem {
  transactionHash?: string;
  blockNumber?: string;
  topics?: string[];
  data?: string;
}

function rpcCall<T>(method: string, params: unknown[], timeoutMs = 4500): Promise<T | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v: T | null) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
    const parsedUrl = new URL(ME_SERVER_EVM_RPC);
    const mod = parsedUrl.protocol === 'https:' ? https : http;
    const req = mod.request(
      parsedUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(body)),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          try {
            const json = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
              result?: T;
              error?: unknown;
            };
            done(json && !json.error && json.result !== undefined ? json.result : null);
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
    req.write(body);
    req.end();
  });
}

/**
 * Scans recent on-chain incoming tUSDT transfers & TekPayEscrow OrderLocked events
 * for the merchant wallet (in 9,500-block chunks respecting ME Testnet's 10k log cap).
 */
async function scanOnChainIncomingOrders(
  merchantWallet: string
): Promise<ShopOrderRecord[]> {
  try {
    const headHex = await rpcCall<string>('eth_blockNumber', []);
    if (!headHex || !/^0x[0-9a-fA-F]+$/.test(headHex)) return [];
    const head = parseInt(headHex, 16);
    const walletTopic = `0x000000000000000000000000${merchantWallet.slice(2).toLowerCase()}`;

    const chunks: Array<[number, number]> = [];
    for (let i = 0; i < 3; i++) {
      const to = head - i * 9500;
      const from = Math.max(5842820, to - 9499);
      chunks.push([from, to]);
      if (from <= 5842820) break;
    }

    const [transferLogsArr, escrowLogsArr] = await Promise.all([
      Promise.all(
        chunks.map(([f, t]) =>
          rpcCall<RpcLogItem[]>('eth_getLogs', [
            {
              fromBlock: `0x${f.toString(16)}`,
              toBlock: `0x${t.toString(16)}`,
              address: TEKPAY_USD_ADDRESS,
              topics: [TRANSFER_TOPIC, null, walletTopic],
            },
          ])
        )
      ),
      Promise.all(
        chunks.map(([f, t]) =>
          rpcCall<RpcLogItem[]>('eth_getLogs', [
            {
              fromBlock: `0x${f.toString(16)}`,
              toBlock: `0x${t.toString(16)}`,
              address: TEKPAY_ESCROW_ADDRESS,
              topics: [null, null, null, walletTopic],
            },
          ])
        )
      ),
    ]);

    const found: ShopOrderRecord[] = [];
    const now = Date.now();

    for (const log of transferLogsArr.flatMap((x) => x || [])) {
      if (!log.transactionHash || !log.data || !log.topics?.[1]) continue;
      const fromAddr = `0x${log.topics[1].slice(26)}`;
      // Skip 1,000 tUSDT faucet mints from zero address (exact 1000e6)
      const units = BigInt(log.data);
      const amount = Number(units) / 1e6;
      if (
        fromAddr.toLowerCase() === '0x0000000000000000000000000000000000000000' &&
        amount >= 999
      ) {
        continue;
      }
      if (amount <= 0) continue;
      const blockNum = log.blockNumber ? parseInt(log.blockNumber, 16) : head;
      const estAgeMs = Math.max(0, (head - blockNum) * 3000);
      found.push({
        id: `chain_${log.transactionHash.slice(2, 12)}`,
        orderId: `TX-${log.transactionHash.slice(2, 8).toUpperCase()}`,
        merchantWallet: getAddress(merchantWallet),
        shopName: 'On-chain payment',
        itemName:
          fromAddr.toLowerCase() === '0x0000000000000000000000000000000000000000'
            ? 'Naira checkout settlement'
            : 'Direct tUSDT payment',
        amountUsd: Number(amount.toFixed(2)),
        amountLabel: `${amount.toFixed(2)} tUSDT`,
        method:
          fromAddr.toLowerCase() === '0x0000000000000000000000000000000000000000'
            ? 'Naira'
            : 'tUSDT',
        channel: 'ME Network On-Chain',
        payerWallet:
          fromAddr.toLowerCase() === '0x0000000000000000000000000000000000000000'
            ? null
            : getAddress(fromAddr),
        txHash: log.transactionHash,
        explorerUrl: explorerTxUrl(log.transactionHash),
        explorerLabel: 'ME Explorer',
        status: 'Paid',
        createdAt: new Date(now - estAgeMs).toISOString(),
        source: 'onchain',
      });
    }

    for (const log of escrowLogsArr.flatMap((x) => x || [])) {
      if (!log.transactionHash || !log.data || log.data.length < 130) continue;
      // OrderLocked data: token (32b) | netAmount (32b) | expiresAt (32b) ...
      if (log.topics?.[0] && log.topics.length === 4) {
        const tokenAddr = `0x${log.data.slice(26, 66)}`.toLowerCase();
        const rawNet = BigInt(`0x${log.data.slice(66, 130)}`);
        const isMec = tokenAddr === '0x0000000000000000000000000000000000000000';
        const amount = isMec ? Number(rawNet) / 1e18 : Number(rawNet) / 1e6;
        if (amount <= 0) continue;
        const blockNum = log.blockNumber ? parseInt(log.blockNumber, 16) : head;
        const estAgeMs = Math.max(0, (head - blockNum) * 3000);
        const payerAddr = log.topics[2] ? `0x${log.topics[2].slice(26)}` : null;
        found.push({
          id: `esc_${log.transactionHash.slice(2, 12)}`,
          orderId: `ORD-${log.transactionHash.slice(2, 8).toUpperCase()}`,
          merchantWallet: getAddress(merchantWallet),
          shopName: 'Escrow order',
          itemName: 'Protected storefront payment',
          amountUsd: Number(amount.toFixed(2)),
          amountLabel: `${amount.toFixed(2)} ${isMec ? 'MEC' : 'tUSDT'}`,
          method: isMec ? 'MEC' : 'tUSDT',
          channel: 'ME Network Escrow',
          payerWallet: payerAddr && isAddress(payerAddr) ? getAddress(payerAddr) : null,
          txHash: log.transactionHash,
          explorerUrl: explorerTxUrl(log.transactionHash),
          explorerLabel: 'ME Explorer',
          status:
            log.topics[0].toLowerCase() === ORDER_LOCKED_TOPIC
              ? 'Escrow Protected'
              : 'Paid',
          createdAt: new Date(now - estAgeMs).toISOString(),
          source: 'onchain',
        });
      }
    }

    return found;
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const wallet = (searchParams.get('wallet') || '').trim();
  if (!wallet || !isAddress(wallet)) {
    return NextResponse.json({ ok: true, orders: [] });
  }

  const checksum = getAddress(wallet);
  const [recorded, onchain] = await Promise.all([
    Promise.resolve(listOrdersByMerchant(checksum)),
    scanOnChainIncomingOrders(checksum),
  ]);

  // Merge deduplicating by txHash (prefer richer recorded order metadata)
  const seen = new Map<string, ShopOrderRecord>();
  for (const o of recorded) {
    const k = o.txHash ? `tx:${o.txHash.toLowerCase()}` : `ord:${o.orderId}`;
    seen.set(k, o);
  }
  for (const o of onchain) {
    const k = o.txHash ? `tx:${o.txHash.toLowerCase()}` : `ord:${o.orderId}`;
    if (!seen.has(k)) {
      seen.set(k, o);
    }
  }

  const orders = [...seen.values()].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
  return NextResponse.json({ ok: true, orders });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Parameters<typeof recordShopOrder>[0];
    const order = recordShopOrder(body);
    return NextResponse.json({ ok: true, order });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Could not save order.',
      },
      { status: 400 }
    );
  }
}
