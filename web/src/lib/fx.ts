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
  switchOnrampRate?: number;
  switchOfframpRate?: number;
  source: string;
  updatedAt: string;
}

export const FALLBACK_FX_RATES: FxRatesSnapshot = {
  base: 'USD',
  rates: {
    USD: 1,
    EUR: 0.93,
    NGN: 1514,
    MEC: 1,
  },
  mecUsdPrice: 1,
  source: 'fallback-snapshot',
  updatedAt: new Date(0).toISOString(),
};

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
