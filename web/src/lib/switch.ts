import { createHmac, timingSafeEqual } from 'node:crypto';
import https from 'node:https';
import { isAddress } from 'viem';

const SWITCH_BASE_URL = (
  process.env.SWITCH_BASE_URL || 'https://api.onswitch.xyz'
).replace(/\/+$/, '');
const SWITCH_ASSET = 'bsc:usdt';
const COUNTRY = 'NG';
const CURRENCY = 'NGN';
const CHANNEL = 'BANK';
const TIMEOUT_MS = 25_000;
const MAX_RESPONSE_BYTES = 512 * 1024;
const REPLAY_WINDOW_MS = 5 * 60_000;
const SECONDS_CEILING = 100_000_000_000;

export interface SwitchBank {
  code: string;
  name: string;
}

export interface SwitchQuote {
  rate: number;
  settlement: string;
  expiry: string | null;
  sourceAmount: number;
  sourceCurrency: string;
  destinationAmount: number;
  destinationCurrency: string;
}

export interface SwitchOnrampInstructions {
  reference: string;
  status: string;
  amountNgn: number;
  usdtAmount: number;
  rate: number;
  bankName: string;
  bankCode: string | null;
  accountNumber: string;
  accountName: string;
  expiresAt: string | null;
  note: string[];
}

export interface SwitchOfframpInstructions {
  reference: string;
  status: string;
  usdtAmount: number;
  amountNgn: number;
  rate: number;
  depositAddress: string;
  expiresAt: string | null;
}

interface SwitchEnvelope<T> {
  success?: boolean;
  message?: string;
  data?: T | null;
}

interface SwitchRawPayment {
  status?: string;
  rate?: number;
  expiry?: string;
  settlement?: string;
  source?: { amount?: number; currency?: string };
  destination?: { amount?: number; currency?: string };
  deposit?: {
    amount?: number;
    address?: string;
    note?: string[];
    expires_at?: string;
    account_number?: string;
    account_name?: string;
    bank_code?: string;
    bank_name?: string;
  };
}

let cachedSwitchBanks: { banks: SwitchBank[]; expiresAt: number } | null = null;

function getSwitchApiKey(): string {
  return (process.env.SWITCH_API_KEY || '').trim();
}

export function isSwitchConfigured(): boolean {
  return Boolean(getSwitchApiKey());
}

export function switchBeneficiaryName(raw: string | null | undefined): string {
  const cleaned = (raw ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /[a-zA-Z]/.test(cleaned) ? cleaned.slice(0, 80) : 'TekPay Customer';
}

export function verifySwitchWebhookSignature(
  rawBody: string,
  signature: string | undefined
): boolean {
  const secret = (
    process.env.SWITCH_WEBHOOK_SECRET || getSwitchApiKey()
  ).trim();
  if (!secret || !signature) return false;
  const expected = createHmac('sha256', secret)
    .update(rawBody, 'utf8')
    .digest('hex');
  const given = Buffer.from(signature.trim(), 'utf8');
  const mine = Buffer.from(expected, 'utf8');
  return given.length === mine.length && timingSafeEqual(given, mine);
}

export function withinSwitchReplayWindow(
  timestamp: string | undefined,
  now = Date.now()
): boolean {
  if (!timestamp) return true;
  const asNum = Number(timestamp);
  const sent =
    Number.isFinite(asNum) && asNum > 0
      ? asNum < SECONDS_CEILING
        ? asNum * 1000
        : asNum
      : Date.parse(timestamp);
  if (!Number.isFinite(sent)) return true;
  return Math.abs(now - sent) <= REPLAY_WINDOW_MS;
}

function switchRequest<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown
): Promise<T> {
  const apiKey = getSwitchApiKey();
  if (!apiKey) {
    return Promise.reject(new Error('Switch live service is not configured.'));
  }

  const payload = body === undefined ? undefined : JSON.stringify(body);
  const url = `${SWITCH_BASE_URL}${path}`;

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err: Error | null, val?: T) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val as T);
    };

    const headers: Record<string, string> = {
      'x-service-key': apiKey,
      Accept: 'application/json',
    };
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(payload));
    }

    const req = https.request(
      url,
      {
        method,
        family: 4,
        headers,
        timeout: TIMEOUT_MS,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > MAX_RESPONSE_BYTES) {
            req.destroy();
            finish(new Error('Switch returned an oversized response.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          let parsed: SwitchEnvelope<T> | null = null;
          try {
            parsed = JSON.parse(
              Buffer.concat(chunks).toString('utf8')
            ) as SwitchEnvelope<T>;
          } catch {
            finish(new Error('Could not read response from Switch.'));
            return;
          }
          const ok =
            Boolean(res.statusCode && res.statusCode >= 200 && res.statusCode < 300) &&
            parsed?.success === true &&
            parsed.data !== null &&
            parsed.data !== undefined;
          if (!ok) {
            const rawMsg = String(parsed?.message || '');
            if (/minimum|at least|below|too small|less than/i.test(rawMsg)) {
              finish(
                new Error(
                  'Amount is below the minimum supported for live Naira conversion (try ₦2,000 or more).'
                )
              );
              return;
            }
            if (/account|beneficiary|bank/i.test(rawMsg)) {
              finish(
                new Error(
                  'Could not verify those bank account details. Check the bank and 10-digit account number.'
                )
              );
              return;
            }
            finish(
              new Error(
                'Live Switch service is temporarily unavailable. Try again shortly.'
              )
            );
            return;
          }
          finish(null, parsed.data as T);
        });
        res.on('error', () =>
          finish(new Error('Could not connect to Switch right now.'))
        );
      }
    );

    req.on('timeout', () => {
      req.destroy();
      finish(new Error('Switch request timed out. Please try again.'));
    });
    req.on('error', () =>
      finish(new Error('Could not connect to Switch right now.'))
    );
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

export async function getSwitchBanks(): Promise<SwitchBank[]> {
  if (cachedSwitchBanks && Date.now() < cachedSwitchBanks.expiresAt) {
    return cachedSwitchBanks.banks;
  }
  const rows = await switchRequest<SwitchBank[]>(
    'GET',
    `/institution?country=${COUNTRY}&channel=${CHANNEL}`
  );
  const banks = rows
    .filter((r) => r?.code && r?.name)
    .map((r) => ({ code: String(r.code), name: String(r.name) }));
  cachedSwitchBanks = { banks, expiresAt: Date.now() + 60 * 60 * 1000 };
  return banks;
}

export async function lookupSwitchAccountName(
  bankCode: string,
  accountNumber: string
): Promise<string | null> {
  if (!/^\d{10}$/.test(accountNumber) || !bankCode.trim()) return null;
  const data = await switchRequest<{ account_name?: string }>(
    'POST',
    '/institution/lookup',
    {
      country: COUNTRY,
      beneficiary: {
        account_number: accountNumber,
        bank_code: bankCode.trim(),
      },
    }
  );
  return data.account_name ? String(data.account_name).trim() : null;
}

export async function getSwitchOnrampQuote(
  amountNgn: number
): Promise<SwitchQuote> {
  const data = await switchRequest<SwitchRawPayment>('POST', '/onramp/quote', {
    amount: amountNgn,
    country: COUNTRY,
    currency: CURRENCY,
    asset: SWITCH_ASSET,
    channel: CHANNEL,
    exact_output: false,
  });
  return {
    rate: Number(data.rate || 0),
    settlement: data.settlement || '30–120 seconds',
    expiry: data.expiry || null,
    sourceAmount: Number(data.source?.amount || amountNgn),
    sourceCurrency: data.source?.currency || 'NGN',
    destinationAmount: Number(data.destination?.amount || 0),
    destinationCurrency: data.destination?.currency || 'USDT',
  };
}

export async function getSwitchOfframpQuote(
  amountUsdt: number
): Promise<SwitchQuote> {
  const data = await switchRequest<SwitchRawPayment>('POST', '/offramp/quote', {
    amount: amountUsdt,
    country: COUNTRY,
    currency: CURRENCY,
    asset: SWITCH_ASSET,
    channel: CHANNEL,
    exact_output: false,
  });
  return {
    rate: Number(data.rate || 0),
    settlement: data.settlement || '30–120 seconds',
    expiry: data.expiry || null,
    sourceAmount: Number(data.source?.amount || amountUsdt),
    sourceCurrency: data.source?.currency || 'USDT',
    destinationAmount: Number(data.destination?.amount || 0),
    destinationCurrency: data.destination?.currency || 'NGN',
  };
}

export async function initiateSwitchOnramp(params: {
  reference: string;
  amountNgn: number;
  walletAddress: string;
  holderName?: string;
  callbackUrl?: string;
}): Promise<SwitchOnrampInstructions> {
  if (!isAddress(params.walletAddress)) {
    throw new Error('A valid EVM wallet address is required.');
  }
  const data = await switchRequest<SwitchRawPayment>(
    'POST',
    '/onramp/initiate',
    {
      amount: params.amountNgn,
      country: COUNTRY,
      currency: CURRENCY,
      asset: SWITCH_ASSET,
      channel: CHANNEL,
      beneficiary: {
        holder_type: 'INDIVIDUAL',
        holder_name: switchBeneficiaryName(params.holderName),
        wallet_address: params.walletAddress,
      },
      reference: params.reference,
      ...(params.callbackUrl ? { callback_url: params.callbackUrl } : {}),
      exact_output: false,
    }
  );

  const dep = data.deposit;
  if (!dep?.account_number) {
    throw new Error('Switch did not return a bank transfer account. Please try again.');
  }

  return {
    reference: params.reference,
    status: String(data.status || 'AWAITING_DEPOSIT').toUpperCase(),
    amountNgn: Number(data.source?.amount || params.amountNgn),
    usdtAmount: Number(data.destination?.amount || 0),
    rate: Number(data.rate || 0),
    bankName: dep.bank_name || 'Bank Transfer',
    bankCode: dep.bank_code || null,
    accountNumber: dep.account_number,
    accountName: dep.account_name || 'Switch Escrow',
    expiresAt: dep.expires_at || null,
    note: Array.isArray(dep.note) ? dep.note : [],
  };
}

export async function initiateSwitchOfframp(params: {
  reference: string;
  amountUsdt: number;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  refundAddress: string;
  callbackUrl?: string;
}): Promise<SwitchOfframpInstructions> {
  if (!isAddress(params.refundAddress)) {
    throw new Error('A valid refund wallet address is required.');
  }
  const data = await switchRequest<SwitchRawPayment>(
    'POST',
    '/offramp/initiate',
    {
      amount: params.amountUsdt,
      country: COUNTRY,
      currency: CURRENCY,
      asset: SWITCH_ASSET,
      channel: CHANNEL,
      beneficiary: {
        account_number: params.accountNumber,
        bank_code: params.bankCode,
        holder_type: 'INDIVIDUAL',
        holder_name: switchBeneficiaryName(params.accountName),
      },
      reference: params.reference,
      refund_address: params.refundAddress,
      narration: `TekPay withdrawal to ${switchBeneficiaryName(params.accountName)}`,
      ...(params.callbackUrl ? { callback_url: params.callbackUrl } : {}),
      exact_output: false,
    }
  );

  const dep = data.deposit;
  if (!dep?.address || !isAddress(dep.address, { strict: false })) {
    throw new Error('Switch did not return a usable BSC deposit address.');
  }

  return {
    reference: params.reference,
    status: String(data.status || 'AWAITING_DEPOSIT').toUpperCase(),
    usdtAmount: Number(data.source?.amount || params.amountUsdt),
    amountNgn: Number(data.destination?.amount || 0),
    rate: Number(data.rate || 0),
    depositAddress: dep.address,
    expiresAt: dep.expires_at || null,
  };
}

export async function getSwitchPaymentStatus(reference: string): Promise<{
  rawStatus: string;
  normalized: 'waiting' | 'processing' | 'completed' | 'failed' | 'expired';
  destinationAmount: number | null;
}> {
  const qs = new URLSearchParams({ reference }).toString();
  const data = await switchRequest<SwitchRawPayment>(
    'GET',
    `/payment/status?${qs}`
  );
  const word = String(data.status || '').toUpperCase();
  let normalized: 'waiting' | 'processing' | 'completed' | 'failed' | 'expired' =
    'processing';
  if (word === 'COMPLETED') normalized = 'completed';
  else if (word === 'AWAITING_DEPOSIT') normalized = 'waiting';
  else if (word === 'FAILED' || word === 'REVERSED' || word === 'BLOCKED')
    normalized = 'failed';
  else if (word.includes('EXPIRE')) normalized = 'expired';

  return {
    rawStatus: word || 'UNKNOWN',
    normalized,
    destinationAmount:
      typeof data.destination?.amount === 'number'
        ? data.destination.amount
        : null,
  };
}
