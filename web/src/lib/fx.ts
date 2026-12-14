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
  source: 'open.er-api.com (live)' | 'fallback-snapshot';
  updatedAt: string;
}

const FALLBACK_RATES: FxRatesSnapshot = {
  base: 'USD',
  rates: {
    USD: 1,
    EUR: 0.927,
    NGN: 1380,
    MEC: 1,
  },
  mecUsdPrice: 1,
  source: 'fallback-snapshot',
  updatedAt: new Date().toISOString(),
};

let cachedFx: { data: FxRatesSnapshot; expiresAt: number } | null = null;

export async function getLiveFxRates(): Promise<FxRatesSnapshot> {
  const now = Date.now();
  if (cachedFx && cachedFx.expiresAt > now) {
    return cachedFx.data;
  }

  const mecUsdPrice = Number(process.env.TEKPAY_MEC_USD_PRICE || '1') || 1;

  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(6000),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`FX HTTP ${res.status}`);
    const json = (await res.json()) as {
      result?: string;
      rates?: Record<string, number>;
    };
    if (json.result !== 'success' || !json.rates?.NGN || !json.rates?.EUR) {
      throw new Error('Incomplete FX payload');
    }

    const snapshot: FxRatesSnapshot = {
      base: 'USD',
      rates: {
        USD: 1,
        EUR: Number(json.rates.EUR.toFixed(4)),
        NGN: Number(json.rates.NGN.toFixed(2)),
        MEC: Number((1 / mecUsdPrice).toFixed(4)),
      },
      mecUsdPrice,
      source: 'open.er-api.com (live)',
      updatedAt: new Date().toISOString(),
    };

    cachedFx = { data: snapshot, expiresAt: now + 5 * 60 * 1000 };
    return snapshot;
  } catch {
    return {
      ...FALLBACK_RATES,
      mecUsdPrice,
      updatedAt: new Date().toISOString(),
    };
  }
}

export function formatFiat(amountUsd: number, currency: DisplayCurrency, rates: FxRatesSnapshot['rates']): string {
  if (currency === 'NGN') {
    const ngn = amountUsd * rates.NGN;
    return `₦${Math.round(ngn).toLocaleString('en-US')}`;
  }
  if (currency === 'EUR') {
    const eur = amountUsd * rates.EUR;
    return `€${eur.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `$${amountUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
