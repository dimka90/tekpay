export type DisplayCurrency = 'USD' | 'EUR' | 'NGN';

export interface FxRatesSnapshot {
  base: 'USD';
  rates: {
    USD: number;
    EUR: number;
    NGN: number;
    MEC: number; // units of MEC per 1 USD (testnet reference)
  };
  mecUsdPrice: number;
  source: string;
  updatedAt: string;
}

const FALLBACK_RATES: FxRatesSnapshot = {
  base: 'USD',
  rates: {
    USD: 1,
    EUR: 0.93,
    NGN: 1380,
    MEC: 1,
  },
  mecUsdPrice: 1,
  source: 'fallback-snapshot',
  updatedAt: new Date(0).toISOString(),
};

let cachedFx: { data: FxRatesSnapshot; expiresAt: number } | null = null;

async function fetchCoinGeckoUsdt(): Promise<{
  ngn: number;
  eur?: number;
  source: string;
} | null> {
  try {
    const res = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=ngn,eur',
      { signal: AbortSignal.timeout(4500), cache: 'no-store' }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      tether?: { ngn?: number; eur?: number };
    };
    const ngn = Number(json.tether?.ngn);
    if (!Number.isFinite(ngn) || ngn < 500 || ngn > 5000) return null;
    const eur = Number(json.tether?.eur);
    return {
      ngn: Number(ngn.toFixed(2)),
      eur: Number.isFinite(eur) && eur > 0 ? Number(eur.toFixed(4)) : undefined,
      source: 'CoinGecko USDT/NGN (live)',
    };
  } catch {
    return null;
  }
}

async function fetchCurrencyApiUsdt(): Promise<{
  ngn: number;
  eur?: number;
  source: string;
} | null> {
  try {
    const res = await fetch(
      'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usdt.json',
      { signal: AbortSignal.timeout(4500), cache: 'no-store' }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      usdt?: { ngn?: number; eur?: number };
    };
    const ngn = Number(json.usdt?.ngn);
    if (!Number.isFinite(ngn) || ngn < 500 || ngn > 5000) return null;
    const eur = Number(json.usdt?.eur);
    return {
      ngn: Number(ngn.toFixed(2)),
      eur: Number.isFinite(eur) && eur > 0 ? Number(eur.toFixed(4)) : undefined,
      source: 'CurrencyAPI USDT/NGN (live)',
    };
  } catch {
    return null;
  }
}

async function fetchOpenErApi(): Promise<{
  ngn: number;
  eur: number;
  source: string;
} | null> {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(4500),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      result?: string;
      rates?: Record<string, number>;
    };
    if (json.result !== 'success' || !json.rates?.NGN || !json.rates?.EUR) {
      return null;
    }
    return {
      ngn: Number(json.rates.NGN.toFixed(2)),
      eur: Number(json.rates.EUR.toFixed(4)),
      source: 'open.er-api.com (live)',
    };
  } catch {
    return null;
  }
}

/**
 * Real-time USDT/NGN + USD/EUR aggregator (30s TTL):
 * Uses CoinGecko live USDT/NGN market feed first (updates every minute),
 * with fast sub-second fallbacks to CurrencyAPI USDT/NGN and ExchangeRate-API.
 */
export async function getLiveFxRates(): Promise<FxRatesSnapshot> {
  const now = Date.now();
  if (cachedFx && cachedFx.expiresAt > now) {
    return cachedFx.data;
  }

  const mecUsdPrice = Number(process.env.TEKPAY_MEC_USD_PRICE || '1') || 1;

  const choice =
    (await fetchCoinGeckoUsdt()) ||
    (await fetchCurrencyApiUsdt()) ||
    (await fetchOpenErApi());

  if (choice) {
    const snapshot: FxRatesSnapshot = {
      base: 'USD',
      rates: {
        USD: 1,
        EUR: choice.eur ?? FALLBACK_RATES.rates.EUR,
        NGN: choice.ngn,
        MEC: Number((1 / mecUsdPrice).toFixed(4)),
      },
      mecUsdPrice,
      source: choice.source,
      updatedAt: new Date().toISOString(),
    };
    cachedFx = { data: snapshot, expiresAt: now + 30 * 1000 };
    return snapshot;
  }

  return {
    ...FALLBACK_RATES,
    mecUsdPrice,
    updatedAt: new Date().toISOString(),
  };
}

export function formatNgnRate(ngnPerUsd: number): string {
  return `₦${ngnPerUsd.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatFiat(
  amountUsd: number,
  currency: DisplayCurrency,
  rates: FxRatesSnapshot['rates']
): string {
  if (currency === 'NGN') {
    const ngn = amountUsd * rates.NGN;
    return `₦${Math.round(ngn).toLocaleString('en-US')}`;
  }
  if (currency === 'EUR') {
    const eur = amountUsd * rates.EUR;
    return `€${eur.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `$${amountUsd.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
