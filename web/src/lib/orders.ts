import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getTekPayDataDir } from '@/lib/data-dir';
import { getAddress, isAddress } from 'viem';

export type ShopOrderMethod =
  | 'Naira'
  | 'Mobile Money'
  | 'tUSDT'
  | 'MEC'
  | 'BNB'
  | 'TRON';
export type ShopOrderStatus =
  | 'Paid'
  | 'Escrow Protected'
  | 'Pending'
  | 'Sandbox';

export interface ShopOrderRecord {
  id: string;
  orderId: string;
  merchantWallet: string;
  shopName: string;
  itemName: string;
  amountUsd: number;
  amountLabel: string;
  method: ShopOrderMethod;
  channel: string;
  payerWallet?: string | null;
  txHash?: string | null;
  explorerUrl?: string | null;
  explorerLabel?: string | null;
  status: ShopOrderStatus;
  createdAt: string;
  source?: 'recorded' | 'onchain';
}

const DATA_DIR = getTekPayDataDir();
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const MAX_STORED_ORDERS = 500;

let memoryOrders: ShopOrderRecord[] | null = null;

function ensureLoaded(): ShopOrderRecord[] {
  if (memoryOrders) return memoryOrders;
  let list: ShopOrderRecord[] = [];
  try {
    if (fs.existsSync(ORDERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        list = parsed.filter(
          (item): item is ShopOrderRecord =>
            Boolean(
              item &&
                typeof item === 'object' &&
                typeof (item as ShopOrderRecord).merchantWallet === 'string' &&
                typeof (item as ShopOrderRecord).orderId === 'string'
            )
        );
      }
    }
  } catch {
    // Graceful fallback if filesystem unavailable
  }
  memoryOrders = list;
  return list;
}

function persist(list: ShopOrderRecord[]) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${ORDERS_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, ORDERS_FILE);
  } catch {
    // Graceful fallback on read-only containers
  }
}

export function listAllShopOrders(): ShopOrderRecord[] {
  return [...ensureLoaded()].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
}

export function listOrdersByMerchant(merchantWallet: string): ShopOrderRecord[] {
  if (!isAddress(merchantWallet)) return [];
  const norm = merchantWallet.toLowerCase();
  return ensureLoaded()
    .filter((o) => o.merchantWallet.toLowerCase() === norm)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

const VALID_METHODS = new Set<ShopOrderMethod>([
  'Naira',
  'Mobile Money',
  'tUSDT',
  'MEC',
  'BNB',
  'TRON',
]);

const VALID_STATUSES = new Set<ShopOrderStatus>([
  'Paid',
  'Escrow Protected',
  'Pending',
  'Sandbox',
]);

export function recordShopOrder(input: {
  orderId: string;
  merchantWallet: string;
  shopName?: string;
  itemName?: string;
  amountUsd: number;
  amountLabel?: string;
  method?: string;
  channel?: string;
  payerWallet?: string | null;
  txHash?: string | null;
  explorerUrl?: string | null;
  explorerLabel?: string | null;
  status?: string;
}): ShopOrderRecord {
  if (!isAddress(input.merchantWallet)) {
    throw new Error('Valid merchant wallet is required.');
  }
  const merchantWallet = getAddress(input.merchantWallet);
  const orderId = String(input.orderId || '')
    .trim()
    .slice(0, 64);
  if (!orderId) {
    throw new Error('Order ID is required.');
  }

  const amountUsd = Number(input.amountUsd);
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new Error('Order amount must be greater than zero.');
  }

  const method: ShopOrderMethod = VALID_METHODS.has(
    input.method as ShopOrderMethod
  )
    ? (input.method as ShopOrderMethod)
    : 'tUSDT';

  const status: ShopOrderStatus = VALID_STATUSES.has(
    input.status as ShopOrderStatus
  )
    ? (input.status as ShopOrderStatus)
    : 'Paid';

  const txHash =
    typeof input.txHash === 'string' && input.txHash.trim().length >= 10
      ? input.txHash.trim().slice(0, 128)
      : null;

  const explorerUrl =
    typeof input.explorerUrl === 'string' &&
    /^https:\/\/[a-z0-9.-]+/i.test(input.explorerUrl.trim())
      ? input.explorerUrl.trim().slice(0, 260)
      : null;

  const list = ensureLoaded();

  // Deduplicate by orderId + txHash (idempotent retry)
  const existingIdx = list.findIndex(
    (o) =>
      o.merchantWallet.toLowerCase() === merchantWallet.toLowerCase() &&
      ((txHash && o.txHash && o.txHash.toLowerCase() === txHash.toLowerCase()) ||
        o.orderId === orderId)
  );

  const record: ShopOrderRecord = {
    id:
      existingIdx >= 0
        ? list[existingIdx].id
        : `ord_${crypto.randomBytes(6).toString('hex')}`,
    orderId,
    merchantWallet,
    shopName: String(input.shopName || 'TekPay Shop').trim().slice(0, 80),
    itemName: String(input.itemName || 'Storefront Order').trim().slice(0, 100),
    amountUsd: Number(amountUsd.toFixed(2)),
    amountLabel: String(
      input.amountLabel || `$${amountUsd.toFixed(2)}`
    )
      .trim()
      .slice(0, 48),
    method,
    channel: String(input.channel || method).trim().slice(0, 80),
    payerWallet:
      input.payerWallet && isAddress(input.payerWallet)
        ? getAddress(input.payerWallet)
        : null,
    txHash,
    explorerUrl,
    explorerLabel: input.explorerLabel
      ? String(input.explorerLabel).trim().slice(0, 32)
      : null,
    status,
    createdAt:
      existingIdx >= 0
        ? list[existingIdx].createdAt
        : new Date().toISOString(),
    source: 'recorded',
  };

  if (existingIdx >= 0) {
    list[existingIdx] = record;
  } else {
    list.unshift(record);
    if (list.length > MAX_STORED_ORDERS) {
      list.length = MAX_STORED_ORDERS;
    }
  }
  persist(list);
  return record;
}
