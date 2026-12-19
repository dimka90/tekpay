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
    minAmount: 1000,
    maxAmount: 10_000_000,
    defaultAmount: 1600,
    step: 100,
    minUsdExact: 1,
  },
  {
    code: 'KE',
    name: 'Kenya',
    currency: 'KES',
    symbol: 'KES ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'M-Pesa, Airtel',
    minAmount: 1350,
    maxAmount: 1_000_000,
    defaultAmount: 1500,
    step: 50,
    minUsdExact: 10,
  },
  {
    code: 'GH',
    name: 'Ghana',
    currency: 'GHS',
    symbol: 'GHS ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Telecel, Airtel',
    minAmount: 130,
    maxAmount: 100_000,
    defaultAmount: 150,
    step: 10,
    minUsdExact: 10,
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
    defaultAmount: 45000,
    step: 5000,
    minUsdExact: 10,
  },
  {
    code: 'TZ',
    name: 'Tanzania',
    currency: 'TZS',
    symbol: 'TZS ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'Airtel, Tigo, Halopesa',
    minAmount: 29000,
    maxAmount: 20_000_000,
    defaultAmount: 30000,
    step: 1000,
    minUsdExact: 10,
  },
  {
    code: 'RW',
    name: 'Rwanda',
    currency: 'RWF',
    symbol: 'RWF ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Airtel',
    minAmount: 15500,
    maxAmount: 10_000_000,
    defaultAmount: 16000,
    step: 500,
    minUsdExact: 10,
  },
  {
    code: 'ZM',
    name: 'Zambia',
    currency: 'ZMW',
    symbol: 'ZMW ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Airtel, Zamtel',
    minAmount: 230,
    maxAmount: 200_000,
    defaultAmount: 250,
    step: 10,
    minUsdExact: 10,
  },
  {
    code: 'CI',
    name: "Côte d'Ivoire",
    currency: 'XOF',
    symbol: 'XOF ',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'Orange, MTN, Moov',
    minAmount: 650,
    maxAmount: 5_000_000,
    defaultAmount: 1000,
    step: 500,
    minUsdExact: 1,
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
    defaultAmount: 6500,
    step: 500,
    minUsdExact: 10,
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
    defaultAmount: 6500,
    step: 500,
    minUsdExact: 10,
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
