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

export interface MobileMoneyNetworkOption {
  code: string;
  name: string;
}

export interface SwitchCountryConfig {
  code: SwitchCountryCode;
  name: string;
  currency: SwitchCurrencyCode;
  symbol: string;
  dialCode: string;
  phonePlaceholder: string;
  channel: SwitchChannel;
  channelLabel: string;
  providers: string;
  defaultNetworks: readonly MobileMoneyNetworkOption[];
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
    dialCode: '+234',
    phonePlaceholder: '+2348012345678',
    channel: 'BANK',
    channelLabel: 'Bank Transfer',
    providers: 'All Nigerian Banks',
    defaultNetworks: [],
    minAmount: 1500,
    maxAmount: 10_000_000,
    defaultAmount: 2000,
    step: 100,
    minUsdExact: 1,
  },
  {
    code: 'KE',
    name: 'Kenya',
    currency: 'KES',
    symbol: 'KES ',
    dialCode: '+254',
    phonePlaceholder: '+254712345678',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'M-Pesa, Airtel',
    defaultNetworks: [
      { code: 'MPESA', name: 'M-Pesa' },
      { code: 'AIRTEL', name: 'Airtel Money' },
    ],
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
    dialCode: '+233',
    phonePlaceholder: '+233241234567',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Telecel, Airtel',
    defaultNetworks: [
      { code: 'MTN', name: 'MTN MoMo' },
      { code: 'TELECEL', name: 'Telecel Cash' },
      { code: 'AIRTEL', name: 'AirtelTigo' },
    ],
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
    dialCode: '+256',
    phonePlaceholder: '+256771234567',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Airtel',
    defaultNetworks: [
      { code: 'MTN', name: 'MTN MoMo' },
      { code: 'AIRTEL', name: 'Airtel Money' },
    ],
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
    dialCode: '+255',
    phonePlaceholder: '+255781234567',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'Airtel, Tigo, Halopesa',
    defaultNetworks: [
      { code: 'AIRTEL', name: 'Airtel Money' },
      { code: 'TIGO', name: 'Mixx by Yas (Tigo)' },
      { code: 'HALOPESA', name: 'Halopesa' },
    ],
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
    dialCode: '+250',
    phonePlaceholder: '+250781234567',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Airtel',
    defaultNetworks: [
      { code: 'MTN', name: 'MTN MoMo' },
      { code: 'AIRTEL', name: 'Airtel Money' },
    ],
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
    dialCode: '+260',
    phonePlaceholder: '+260961234567',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Airtel, Zamtel',
    defaultNetworks: [
      { code: 'MTN', name: 'MTN MoMo' },
      { code: 'AIRTEL', name: 'Airtel Money' },
    ],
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
    dialCode: '+225',
    phonePlaceholder: '+2250501234567',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'Orange, MTN, Moov',
    defaultNetworks: [
      { code: 'MTN', name: 'MTN MoMo' },
      { code: 'ORANGE', name: 'Orange Money' },
      { code: 'MOOV', name: 'Moov Money' },
    ],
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
    dialCode: '+221',
    phonePlaceholder: '+221771234567',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'Wave, Orange',
    defaultNetworks: [
      { code: 'WAVE', name: 'Wave' },
      { code: 'ORANGE', name: 'Orange Money' },
    ],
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
    dialCode: '+229',
    phonePlaceholder: '+229971234567',
    channel: 'MOBILEMONEY',
    channelLabel: 'Mobile Money',
    providers: 'MTN, Moov',
    defaultNetworks: [
      { code: 'MTN', name: 'MTN MoMo' },
      { code: 'MOOV', name: 'Moov Money' },
    ],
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

const PHONE_LENGTH_BY_COUNTRY: Record<SwitchCountryCode, { min: number; max: number }> = {
  NG: { min: 10, max: 10 },
  KE: { min: 9, max: 9 },
  GH: { min: 9, max: 9 },
  UG: { min: 9, max: 9 },
  TZ: { min: 9, max: 9 },
  RW: { min: 9, max: 9 },
  ZM: { min: 9, max: 9 },
  CI: { min: 10, max: 10 },
  SN: { min: 9, max: 9 },
  BJ: { min: 8, max: 10 },
};

/**
 * Normalizes and validates a Mobile Money phone number to E.164 format (+<dial><national>)
 * for the selected African country before sending it in Switch's `payer` object.
 */
export function normalizeMobileMoneyPhone(
  countryCode: SwitchCountryCode,
  rawPhone: string
): { ok: true; phone: string } | { ok: false; error: string } {
  const cfg = getSwitchCountry(countryCode);
  const dialDigits = cfg.dialCode.replace(/\D/g, '');
  const cleaned = rawPhone.replace(/[\s\-()]/g, '').trim();
  if (!cleaned) {
    return {
      ok: false,
      error: `Enter your ${cfg.name} Mobile Money number (e.g. ${cfg.phonePlaceholder}).`,
    };
  }

  let digits = cleaned.replace(/^\+/, '');
  if (!/^\d+$/.test(digits)) {
    return {
      ok: false,
      error: `Enter a valid ${cfg.name} phone number (e.g. ${cfg.phonePlaceholder}).`,
    };
  }

  if (digits.startsWith(dialDigits)) {
    digits = digits.slice(dialDigits.length);
  }
  if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  const rule = PHONE_LENGTH_BY_COUNTRY[cfg.code] || { min: 8, max: 11 };
  if (digits.length < rule.min || digits.length > rule.max) {
    return {
      ok: false,
      error: `Enter a valid ${cfg.name} Mobile Money number (e.g. ${cfg.phonePlaceholder}).`,
    };
  }

  return { ok: true, phone: `+${dialDigits}${digits}` };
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
