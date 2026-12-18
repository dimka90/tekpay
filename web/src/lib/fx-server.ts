import {
  FALLBACK_FX_RATES,
  type FxRatesSnapshot,
} from './fx';
import {
  getSwitchOfframpQuote,
  getSwitchOnrampQuote,
  isSwitchConfigured,
} from './switch';

const FX_CACHE_TTL_MS = 60_000;
const FX_STALE_TTL_MS = 10 * 60_000;
const EUR_CACHE_TTL_MS = 30 * 60_000;

let cachedFx: { data: FxRatesSnapshot; expiresAt: number; staleUntil: number } | null = null;
let cachedEur: { rate: number; expiresAt: number } | null = null;
let inflightFx: Promise<FxRatesSnapshot> | null = null;

async function fetchSwitchUsdtNgn(): Promise<{
  ngn: number;
  onrampRate: number;
  offrampRate?: number;
  source: string;
} | null> {
  if (!isSwitchConfigured()) return null;
  try {
    const [onRes, offRes] = await Promise.allSettled([
      getSwitchOnrampQuote({ amount: 10, country: 'NG', exactOutput: true }),
      getSwitchOfframpQuote(10),
    ]);

    const onRate =
      onRes.status === 'fulfilled' && Number.isFinite(onRes.value.rate)
        ? Number(onRes.value.rate.toFixed(2))
        : 0;
    const offRate =
      offRes.status === 'fulfilled' && Number.isFinite(offRes.value.rate)
        ? Number(offRes.value.rate.toFixed(2))
        : 0;

    const primary = onRate > 500 && onRate < 5000
      ? onRate
      : offRate > 500 && offRate < 5000
        ? offRate
        : 0;

    if (!primary) return null;

    return {
      ngn: primary,
      onrampRate: onRate > 500 && onRate < 5000 ? onRate : primary,
      offrampRate: offRate > 500 && offRate < 5000 ? offRate : undefined,
      source: 'Switch USDT/NGN (live)',
    };
  } catch {
    return null;
  }
}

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
      signal: AbortSignal.timeout(2000),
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

async function resolveEurRate(now: number): Promise<number> {
  if (cachedEur && cachedEur.expiresAt > now) {
    return cachedEur.rate;
  }
  const er = await fetchOpenErApi();
  if (er?.eur && Number.isFinite(er.eur) && er.eur > 0) {
    cachedEur = { rate: er.eur, expiresAt: now + EUR_CACHE_TTL_MS };
    return er.eur;
  }
  return cachedEur?.rate ?? FALLBACK_FX_RATES.rates.EUR;
}

function startFxRefresh(): Promise<FxRatesSnapshot> {
  if (inflightFx) return inflightFx;

  const job = (async (): Promise<FxRatesSnapshot> => {
    const mecUsdPrice = Number(process.env.TEKPAY_MEC_USD_PRICE || '1') || 1;

    // Fetch live Switch USDT/NGN and EUR in parallel so EUR never adds serial wait
    const [switchRate, eur] = await Promise.all([
      fetchSwitchUsdtNgn(),
      resolveEurRate(Date.now()),
    ]);
    if (switchRate) {
      const doneAt = Date.now();
      const snapshot: FxRatesSnapshot = {
        base: 'USD',
        rates: {
          USD: 1,
          EUR: eur,
          NGN: switchRate.ngn,
          MEC: Number((1 / mecUsdPrice).toFixed(4)),
        },
        mecUsdPrice,
        switchOnrampRate: switchRate.onrampRate,
        switchOfframpRate: switchRate.offrampRate,
        source: switchRate.source,
        updatedAt: new Date(doneAt).toISOString(),
      };
      cachedFx = {
        data: snapshot,
        expiresAt: doneAt + FX_CACHE_TTL_MS,
        staleUntil: doneAt + FX_STALE_TTL_MS,
      };
      return snapshot;
    }

    // Fallbacks when Switch is unconfigured or unreachable
    const choice =
      (await fetchCoinGeckoUsdt()) ||
      (await fetchCurrencyApiUsdt()) ||
      (await fetchOpenErApi());

    if (choice) {
      const doneAt = Date.now();
      const resolvedEur = choice.eur ?? FALLBACK_FX_RATES.rates.EUR;
      cachedEur = { rate: resolvedEur, expiresAt: doneAt + EUR_CACHE_TTL_MS };
      const snapshot: FxRatesSnapshot = {
        base: 'USD',
        rates: {
          USD: 1,
          EUR: resolvedEur,
          NGN: choice.ngn,
          MEC: Number((1 / mecUsdPrice).toFixed(4)),
        },
        mecUsdPrice,
        source: choice.source,
        updatedAt: new Date(doneAt).toISOString(),
      };
      cachedFx = {
        data: snapshot,
        expiresAt: doneAt + FX_CACHE_TTL_MS,
        staleUntil: doneAt + FX_STALE_TTL_MS,
      };
      return snapshot;
    }

    if (cachedFx?.data) {
      return cachedFx.data;
    }

    return {
      ...FALLBACK_FX_RATES,
      mecUsdPrice,
      updatedAt: new Date().toISOString(),
    };
  })().finally(() => {
    inflightFx = null;
  });

  inflightFx = job;
  return job;
}

/**
 * Real-time USDT/NGN + USD/EUR aggregator (60s fresh + 10m stale-while-revalidate):
 * Uses Switch's live USDT/NGN settlement quote first whenever SWITCH_API_KEY
 * is configured, serving cached values immediately while refreshing in background.
 */
export async function getLiveFxRates(): Promise<FxRatesSnapshot> {
  const now = Date.now();
  if (cachedFx && cachedFx.expiresAt > now) {
    return cachedFx.data;
  }
  if (cachedFx && cachedFx.staleUntil > now) {
    void startFxRefresh();
    return cachedFx.data;
  }
  return startFxRefresh();
}

/**
 * Latency-bounded FX read for chat turns: returns cached FX in 0ms if warm,
 * or waits up to `timeoutMs` on cold start before falling back cleanly.
 */
export async function getFastFxSnapshot(
  timeoutMs = 1500
): Promise<FxRatesSnapshot> {
  const now = Date.now();
  if (cachedFx && cachedFx.staleUntil > now) {
    if (cachedFx.expiresAt <= now) void startFxRefresh();
    return cachedFx.data;
  }
  return Promise.race([
    startFxRefresh(),
    new Promise<FxRatesSnapshot>((resolve) =>
      setTimeout(
        () =>
          resolve({
            ...FALLBACK_FX_RATES,
            updatedAt: new Date().toISOString(),
          }),
        timeoutMs
      )
    ),
  ]);
}
