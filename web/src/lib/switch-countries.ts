export type SwitchCountryCode =
  | 'NG'
  | 'KE'
  | 'GH'
  | 'UG'
  | 'TZ'
  | 'RW'
  | 'ZM'
  | 'CI'
  | 'SN'
  | 'BJ';

export type SwitchCurrencyCode =
  | 'NGN'
  | 'KES'
  | 'GHS'
  | 'UGX'
  | 'TZS'
  | 'RWF'
  | 'ZMW'
  | 'XOF';

export type SwitchChannel = 'BANK' | 'MOBILEMONEY';

export interface SwitchCountryConfig {
  code: SwitchCountryCode;
  name: string;
  currency: SwitchCurrencyCode;
  symbol: string;
  channel: SwitchChannel;
  channelLabel: string;
  providers: string;
  minAmount: number;
  maxAmount: number;
  defaultAmount: number;
  step: number;
  minUsdExact: number;
}

export const SWITCH_AFRICAN_COUNTRIES: readonly SwitchCountryConfig[] = [
  {
    code: 'NG',
    name: 'Nigeria',
    currency: 'NGN',
    symbol: '₦',
    channel: 'BANK',
    channelLabel: 'Bank Transfer',
    providers: 'All Nigerian Banks',
    minAmount: 2000,
    maxAmount: 10_000_000,
    defaultAmount: 5000,
    step: 500,
    minUsdExact: 2,
  },
  {
    code: 'KE',
    name: 'Kenya',
    currency: 'KES',
    symbol: 'KES ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'M-Pesa, Airtel',
    minAmount: 1500,
    maxAmount: 1_000_000,
    defaultAmount: 2000,
    step: 250,
    minUsdExact: 11,
  },
  {
    code: 'GH',
    name: 'Ghana',
    currency: 'GHS',
    symbol: 'GHS ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Telecel, Airtel',
    minAmount: 150,
    maxAmount: 100_000,
    defaultAmount: 200,
    step: 25,
    minUsdExact: 11,
  },
  {
    code: 'UG',
    name: 'Uganda',
    currency: 'UGX',
    symbol: 'UGX ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Airtel',
    minAmount: 45000,
    maxAmount: 25_000_000,
    defaultAmount: 50000,
    step: 5000,
    minUsdExact: 11,
  },
  {
    code: 'TZ',
    name: 'Tanzania',
    currency: 'TZS',
    symbol: 'TZS ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'Airtel, Tigo, Halopesa',
    minAmount: 30000,
    maxAmount: 20_000_000,
    defaultAmount: 40000,
    step: 5000,
    minUsdExact: 11,
  },
  {
    code: 'RW',
    name: 'Rwanda',
    currency: 'RWF',
    symbol: 'RWF ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Airtel',
    minAmount: 16000,
    maxAmount: 10_000_000,
    defaultAmount: 20000,
    step: 2000,
    minUsdExact: 11,
  },
  {
    code: 'ZM',
    name: 'Zambia',
    currency: 'ZMW',
    symbol: 'ZMW ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Airtel, Zamtel',
    minAmount: 250,
    maxAmount: 200_000,
    defaultAmount: 300,
    step: 50,
    minUsdExact: 11,
  },
  {
    code: 'CI',
    name: "Côte d'Ivoire",
    currency: 'XOF',
    symbol: 'XOF ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'Orange, MTN, Moov',
    minAmount: 1000,
    maxAmount: 5_000_000,
    defaultAmount: 5000,
    step: 1000,
    minUsdExact: 2,
  },
  {
    code: 'SN',
    name: 'Senegal',
    currency: 'XOF',
    symbol: 'XOF ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'Wave, Orange',
    minAmount: 6500,
    maxAmount: 5_000_000,
    defaultAmount: 10000,
    step: 1000,
    minUsdExact: 11,
  },
  {
    code: 'BJ',
    name: 'Benin',
    currency: 'XOF',
    symbol: 'XOF ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Moov',
    minAmount: 6500,
    maxAmount: 5_000_000,
    defaultAmount: 10000,
    step: 1000,
    minUsdExact: 11,
  },
] as const;

export function findSwitchCountry(
  code?: string | null
): SwitchCountryConfig | null {
  if (!code || !String(code).trim()) return SWITCH_AFRICAN_COUNTRIES[0];
  const upper = String(code).trim().toUpperCase();
  return SWITCH_AFRICAN_COUNTRIES.find((c) => c.code === upper) || null;
}

export function getSwitchCountry(
  code?: string | null
): SwitchCountryConfig {
  return findSwitchCountry(code) || SWITCH_AFRICAN_COUNTRIES[0];
}

export function formatSwitchCurrency(
  amount: number,
  countryOrCode: SwitchCountryConfig | string
): string {
  const cfg =
    typeof countryOrCode === 'string'
      ? getSwitchCountry(countryOrCode)
      : countryOrCode;
  const rounded =
    cfg.currency === 'GHS' || cfg.currency === 'ZMW'
      ? Number(amount.toFixed(2))
      : Math.round(amount);
  const formatted = rounded.toLocaleString('en-US', {
    maximumFractionDigits: cfg.currency === 'GHS' || cfg.currency === 'ZMW' ? 2 : 0,
  });
  return `${cfg.symbol}${formatted}`;
}
