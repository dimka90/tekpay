import { createHmac, timingSafeEqual } from 'node:crypto';
import https from 'node:https';
import { getAddress, isAddress } from 'viem';
import {
  getSwitchCountry,
  normalizeMobileMoneyPhone,
  type MobileMoneyNetworkOption,
  type SwitchChannel,
  type SwitchCountryCode,
  type SwitchCurrencyCode,
} from './switch-countries';

function resolveSwitchBaseUrl(): string | null {
  const raw = (process.env.SWITCH_BASE_URL || 'https://api.onswitch.xyz')
    .trim()
    .replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

const SWITCH_BASE_URL = resolveSwitchBaseUrl();
const SWITCH_ASSET = 'bsc:usdt';
const DEFAULT_COUNTRY = 'NG';
const DEFAULT_CURRENCY = 'NGN';
const DEFAULT_CHANNEL = 'BANK';
const TIMEOUT_MS = 25_000;
const MAX_RESPONSE_BYTES = 512 * 1024;
const REPLAY_WINDOW_MS = 5 * 60_000;
const SECONDS_CEILING = 100_000_000_000;

export interface SwitchBank {
  code: string;
  name: string;
}

export interface SwitchQuote {
  country: SwitchCountryCode;
  currency: SwitchCurrencyCode;
  channel: SwitchChannel;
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
  country: SwitchCountryCode;
  currency: SwitchCurrencyCode;
  channel: SwitchChannel;
  sourceAmount: number;
  amountNgn: number;
  usdtAmount: number;
  rate: number;
  bankName: string;
  bankCode: string | null;
  accountNumber: string;
  accountName: string;
  paymentUrl: string | null;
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
  payment_url?: string;
  checkout_url?: string;
  url?: string;
  link?: string;
  source?: { amount?: number; currency?: string };
  destination?: { amount?: number; currency?: string };
  deposit?: {
    amount?: number;
    address?: string;
    note?: string[] | string;
    expires_at?: string;
    account_number?: string;
    account_name?: string;
    bank_code?: string;
    bank_name?: string;
    payment_url?: string;
    checkout_url?: string;
    url?: string;
    link?: string;
    phone?: string;
    shortcode?: string;
    paybill?: string;
    provider?: string;
  };
}

let cachedSwitchBanks: { banks: SwitchBank[]; expiresAt: number } | null = null;

function getSwitchApiKey(): string {
  return (process.env.SWITCH_API_KEY || '').trim();
}

export function isSwitchConfigured(): boolean {
  return Boolean(getSwitchApiKey() && SWITCH_BASE_URL);
}

const BLOCKED_NAME_WORDS =
  /\b(test|testing|crypto|usdt|usdc|btc|bitcoin|eth|ethereum|bnb|binance|tron|trx|token|coin|wallet|exchange|defi|web3|blockchain)\b/gi;

export function switchBeneficiaryName(raw: string | null | undefined): string {
  const cleaned = (raw ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 ]/g, ' ')
    .replace(BLOCKED_NAME_WORDS, ' ')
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
  const trimmed = timestamp.trim();
  if (!trimmed) return true;
  const asNum = Number(trimmed);
  const sent =
    Number.isFinite(asNum) && asNum > 0
      ? asNum < SECONDS_CEILING
        ? asNum * 1000
        : asNum
      : Date.parse(trimmed);
  if (!Number.isFinite(sent)) return false;
  return Math.abs(now - sent) <= REPLAY_WINDOW_MS;
}

function switchRequest<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown
): Promise<T> {
  const apiKey = getSwitchApiKey();
  if (!apiKey || !SWITCH_BASE_URL) {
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
            const safeLogMsg = rawMsg
              .replace(/\d{7,}/g, '[redacted]')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 240);
            console.warn(
              `[switch] ${method} ${path.split('?')[0]} refused (${res.statusCode}): ${safeLogMsg || 'empty'}`
            );
            const minMatch = rawMsg.match(
              /Minimum amount per transaction is [0-9,.\s]+[A-Z]{3}/i
            );
            if (minMatch) {
              finish(new Error(`${minMatch[0]}.`));
              return;
            }
            if (/minimum|at least|below|too small|less than/i.test(rawMsg)) {
              finish(
                new Error(
                  'Amount is below the minimum supported for this payment method.'
                )
              );
              return;
            }
            if (/^name\b|crypto related terms/i.test(rawMsg)) {
              finish(
                new Error(
                  'Use a plain alphabetic name (letters and spaces only, no crypto keywords).'
                )
              );
              return;
            }
            if (/not enabled|not supported/i.test(rawMsg)) {
              finish(
                new Error(
                  'This country or payout channel is not enabled on the current Switch key.'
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
                'Bank payout service is temporarily unavailable. Try again shortly.'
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
    `/institution?country=${DEFAULT_COUNTRY}&channel=${DEFAULT_CHANNEL}`
  );
  const banks = rows
    .filter((r) => r?.code && r?.name)
    .map((r) => ({ code: String(r.code), name: String(r.name) }));
  cachedSwitchBanks = { banks, expiresAt: Date.now() + 60 * 60 * 1000 };
  return banks;
}

const cachedMobileProviders = new Map<
  string,
  { providers: MobileMoneyNetworkOption[]; expiresAt: number }
>();

export async function getSwitchMobileProviders(
  countryCode: SwitchCountryCode
): Promise<MobileMoneyNetworkOption[]> {
  const cfg = getSwitchCountry(countryCode);
  if (cfg.channel !== 'MOBILEMONEY') return [];
  const cached = cachedMobileProviders.get(cfg.code);
  if (cached && Date.now() < cached.expiresAt) return cached.providers;

  try {
    const rows = await switchRequest<Array<{ code?: string; name?: string }>>(
      'GET',
      `/institution?country=${cfg.code}&channel=MOBILEMONEY`
    );
    const live = Array.isArray(rows)
      ? rows
          .filter((r) => r?.code && r?.name)
          .map((r) => ({ code: String(r.code).trim(), name: String(r.name).trim() }))
      : [];
    const providers = live.length > 0 ? live : [...cfg.defaultNetworks];
    cachedMobileProviders.set(cfg.code, {
      providers,
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
    return providers;
  } catch {
    return [...cfg.defaultNetworks];
  }
}

let cachedCoverageMinUsd: { map: Map<string, number>; expiresAt: number } | null = null;

export async function getSwitchOnrampMinUsd(
  countryCode: SwitchCountryCode
): Promise<number> {
  const cfg = getSwitchCountry(countryCode);
  if (cachedCoverageMinUsd && Date.now() < cachedCoverageMinUsd.expiresAt) {
    return cachedCoverageMinUsd.map.get(cfg.code) ?? cfg.minUsdExact;
  }
  try {
    const data = await switchRequest<unknown>('GET', '/coverage?direction=ONRAMP');
    const rows: Array<Record<string, unknown>> = Array.isArray(data)
      ? (data as Array<Record<string, unknown>>)
      : Array.isArray((data as { countries?: unknown })?.countries)
        ? ((data as { countries: Array<Record<string, unknown>> }).countries)
        : [];
    const map = new Map<string, number>();
    for (const row of rows) {
      const code = String(row.country || row.code || '').trim().toUpperCase();
      const rawMin = Number(
        row.min_amount ??
          row.minAmount ??
          row.min_usd ??
          row.minUsd ??
          (row.limits as { min?: number } | undefined)?.min ??
          NaN
      );
      if (code && Number.isFinite(rawMin) && rawMin > 0) {
        map.set(code, rawMin);
      }
    }
    cachedCoverageMinUsd = { map, expiresAt: Date.now() + 15 * 60 * 1000 };
    return map.get(cfg.code) ?? cfg.minUsdExact;
  } catch {
    return cfg.minUsdExact;
  }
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
      country: DEFAULT_COUNTRY,
      beneficiary: {
        account_number: accountNumber,
        bank_code: bankCode.trim(),
      },
    }
  );
  return data.account_name ? String(data.account_name).trim() : null;
}

export async function getSwitchOnrampQuote(params: {
  amount: number;
  country?: string;
  exactOutput?: boolean;
}): Promise<SwitchQuote> {
  const cfg = getSwitchCountry(params.country);
  const exactOutput = Boolean(params.exactOutput);
  const data = await switchRequest<SwitchRawPayment>('POST', '/onramp/quote', {
    amount: params.amount,
    country: cfg.code,
    currency: cfg.currency,
    asset: SWITCH_ASSET,
    channel: cfg.channel,
    exact_output: exactOutput,
  });
  return {
    country: cfg.code,
    currency: cfg.currency,
    channel: cfg.channel,
    rate: Number(data.rate || 0),
    settlement: data.settlement || '30–120 seconds',
    expiry: data.expiry || null,
    sourceAmount: Number(data.source?.amount || (exactOutput ? 0 : params.amount)),
    sourceCurrency: data.source?.currency || cfg.currency,
    destinationAmount: Number(
      data.destination?.amount || (exactOutput ? params.amount : 0)
    ),
    destinationCurrency: data.destination?.currency || 'USDT',
  };
}

export async function getSwitchOfframpQuote(
  amountUsdt: number
): Promise<SwitchQuote> {
  const data = await switchRequest<SwitchRawPayment>('POST', '/offramp/quote', {
    amount: amountUsdt,
    country: DEFAULT_COUNTRY,
    currency: DEFAULT_CURRENCY,
    asset: SWITCH_ASSET,
    channel: DEFAULT_CHANNEL,
    exact_output: false,
  });
  return {
    country: 'NG',
    currency: 'NGN',
    channel: 'BANK',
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
  amount: number;
  country?: string;
  exactOutput?: boolean;
  walletAddress: string;
  holderName?: string;
  mobileNetwork?: string;
  mobileNumber?: string;
  callbackUrl?: string;
}): Promise<SwitchOnrampInstructions> {
  if (!isAddress(params.walletAddress)) {
    throw new Error('A valid EVM wallet address is required.');
  }
  const cfg = getSwitchCountry(params.country);
  const exactOutput = Boolean(params.exactOutput);

  let payer: { mobile_network: string; mobile_number: string } | undefined;
  if (cfg.channel === 'MOBILEMONEY') {
    const normalized = normalizeMobileMoneyPhone(
      cfg.code,
      String(params.mobileNumber || '')
    );
    if (!normalized.ok) {
      throw new Error(normalized.error);
    }
    const networkCode =
      String(params.mobileNetwork || '').trim() ||
      cfg.defaultNetworks[0]?.code ||
      'MTN';
    payer = {
      mobile_network: networkCode,
      mobile_number: normalized.phone,
    };
  }

  const data = await switchRequest<SwitchRawPayment>(
    'POST',
    '/onramp/initiate',
    {
      amount: params.amount,
      country: cfg.code,
      currency: cfg.currency,
      asset: SWITCH_ASSET,
      channel: cfg.channel,
      beneficiary: {
        holder_type: 'INDIVIDUAL',
        holder_name: switchBeneficiaryName(params.holderName),
        wallet_address: params.walletAddress,
      },
      ...(payer ? { payer } : {}),
      reference: params.reference,
      ...(params.callbackUrl ? { callback_url: params.callbackUrl } : {}),
      exact_output: exactOutput,
    }
  );

  const dep = data.deposit;
  const rawPaymentUrl =
    dep?.payment_url ||
    dep?.checkout_url ||
    dep?.url ||
    dep?.link ||
    data.payment_url ||
    data.checkout_url ||
    data.url ||
    data.link ||
    null;
  const paymentUrl =
    rawPaymentUrl && /^https:\/\//i.test(String(rawPaymentUrl).trim())
      ? String(rawPaymentUrl).trim()
      : null;

  const accountNumber = String(
    dep?.account_number || dep?.paybill || dep?.shortcode || dep?.phone || ''
  ).trim();
  const noteList = Array.isArray(dep?.note)
    ? dep.note.map((x) => String(x)).filter(Boolean)
    : typeof dep?.note === 'string' && dep.note.trim()
      ? [dep.note.trim()]
      : [];

  if (!accountNumber && !paymentUrl && noteList.length === 0) {
    throw new Error(
      'Switch did not return payment instructions for this country. Please try again.'
    );
  }

  const sourceAmount = Number(
    data.source?.amount || dep?.amount || (exactOutput ? 0 : params.amount)
  );
  const usdtAmount = Number(
    data.destination?.amount || (exactOutput ? params.amount : 0)
  );

  return {
    reference: params.reference,
    status: String(data.status || 'AWAITING_DEPOSIT').toUpperCase(),
    country: cfg.code,
    currency: cfg.currency,
    channel: cfg.channel,
    sourceAmount,
    amountNgn: sourceAmount,
    usdtAmount,
    rate: Number(data.rate || 0),
    bankName:
      dep?.bank_name ||
      dep?.provider ||
      (cfg.channel === 'MOBILEMONEY'
        ? `${cfg.name} Mobile Money`
        : 'Bank Transfer'),
    bankCode: dep?.bank_code || null,
    accountNumber,
    accountName: dep?.account_name || 'Switch Escrow',
    paymentUrl,
    expiresAt: dep?.expires_at || data.expiry || null,
    note: noteList,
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
      country: DEFAULT_COUNTRY,
      currency: DEFAULT_CURRENCY,
      asset: SWITCH_ASSET,
      channel: DEFAULT_CHANNEL,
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
    depositAddress: getAddress(dep.address.toLowerCase()),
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
  else if (
    word === 'FAILED' ||
    word === 'REVERSED' ||
    word === 'BLOCKED' ||
    word === 'REJECTED' ||
    word.includes('CANCEL')
  )
    normalized = 'failed';
  else if (word.includes('EXPIRE') || word.includes('TIMEOUT') || word === 'TIMED_OUT')
    normalized = 'expired';

  return {
    rawStatus: word || 'UNKNOWN',
    normalized,
    destinationAmount:
      typeof data.destination?.amount === 'number'
        ? data.destination.amount
        : null,
  };
}
