import dns from 'node:dns';
import {
  ME_CHAIN_ID,
  ME_COSMOS_CHAIN_ID,
  ME_MAINNET_CHAIN_ID,
  ME_MAINNET_COSMOS_CHAIN_ID,
  ME_MAINNET_EVM_RPC,
  ME_MAINNET_HUB_REST,
  ME_SERVER_EVM_RPC,
  ME_SERVER_HUB_REST,
  type MeNetworkKind,
} from './me-network';

dns.setDefaultResultOrder('ipv4first');

let cachedTelemetry: { data: DualNetworkTelemetry; fetchedAt: number } | null = null;
const TELEMETRY_TTL_MS = 30_000;

export interface HubDidInfo {
  did: string;
  address: string;
  status?: string;
  regionId?: string;
  kycLevel?: string;
  subAccount?: string;
}

export interface MainnetHubBalances {
  mec: string;
  usdt: string;
  usdc: string;
}

export interface MeHubVerificationResult {
  verified: boolean;
  network: MeNetworkKind | null;
  info: HubDidInfo | null;
  endpointCalled: string;
  rawResponse: unknown;
  mainnetBalances?: MainnetHubBalances | null;
}

export interface DualNetworkTelemetry {
  testnet: {
    live: boolean;
    cosmosChainId: string;
    cosmosHeight: number | null;
    evmChainId: number;
    evmBlock: number | null;
  };
  mainnet: {
    live: boolean;
    cosmosChainId: string;
    cosmosHeight: number | null;
    evmChainId: number;
    evmBlock: number | null;
    assets: {
      usdtSupply: string | null;
      usdcSupply: string | null;
      mecSupply: string | null;
    };
  };
}

function buildDidPath(query: string): string {
  const q = query.trim();
  if (q.startsWith('me1')) {
    return `/metaearth/did/did?address=${encodeURIComponent(q)}`;
  }
  if (/^0x[a-fA-F0-9]{40}$/.test(q)) {
    return `/metaearth/kyc/QuerySubAccountDidResponse?sub_account=${encodeURIComponent(q)}`;
  }
  return `/metaearth/did/didInfo?did=${encodeURIComponent(q)}`;
}

const REVOKED_DID_STATUSES = new Set([
  'revoked',
  'suspended',
  'frozen',
  'disabled',
  'inactive',
  'blocked',
  '2',
  '3',
]);

function isDidStatusActive(status?: string): boolean {
  if (!status) return true;
  return !REVOKED_DID_STATUSES.has(status.trim().toLowerCase());
}

function normalizeDidInfo(raw: unknown): HubDidInfo | null {
  if (!raw || typeof raw !== 'object' || !('info' in raw)) return null;
  const info = (raw as { info?: Record<string, unknown> | null }).info;
  if (!info || typeof info !== 'object') return null;
  const did = typeof info.did === 'string' ? info.did.trim() : '';
  if (!did) return null;

  const status = typeof info.status === 'string' ? info.status : undefined;
  if (!isDidStatusActive(status)) return null;

  const subAccount =
    typeof info.subAccount === 'string'
      ? info.subAccount
      : typeof info.sub_account === 'string'
        ? info.sub_account
        : '';

  return {
    did,
    address: typeof info.address === 'string' ? info.address : '',
    status,
    regionId:
      typeof info.regionId === 'string'
        ? info.regionId
        : typeof info.region_id === 'string'
          ? info.region_id
          : undefined,
    kycLevel:
      typeof info.kycLevel === 'string'
        ? info.kycLevel
        : typeof info.kyc_level === 'string'
          ? info.kyc_level
          : undefined,
    subAccount: subAccount || undefined,
  };
}

/**
 * Fetches live ME Network Mainnet Cosmos bank balances (`umec`, `uusdt`, `uusdc`)
 * for a verified `me1...` ME Pass address.
 */
export async function fetchMainnetHubBalances(
  meAddress: string
): Promise<MainnetHubBalances | null> {
  if (!meAddress.startsWith('me1')) return null;
  try {
    const res = await fetch(
      `${ME_MAINNET_HUB_REST}/cosmos/bank/v1beta1/balances/${encodeURIComponent(meAddress)}`,
      { signal: AbortSignal.timeout(5000), cache: 'no-store' }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      balances?: Array<{ denom: string; amount: string }>;
    };
    const list = Array.isArray(data.balances) ? data.balances : [];
    const byDenom = (denom: string) =>
      Number(list.find((b) => b.denom === denom)?.amount || '0');
    return {
      mec: (byDenom('umec') / 1e8).toFixed(4),
      usdt: (byDenom('uusdt') / 1e6).toFixed(2),
      usdc: (byDenom('uusdc') / 1e6).toFixed(2),
    };
  } catch {
    return null;
  }
}

async function querySingleHub(
  baseRest: string,
  query: string
): Promise<{
  verified: boolean;
  info: HubDidInfo | null;
  endpointCalled: string;
  rawResponse: unknown;
}> {
  const endpointCalled = buildDidPath(query);
  try {
    const res = await fetch(`${baseRest}${endpointCalled}`, {
      signal: AbortSignal.timeout(5500),
      cache: 'no-store',
    });
    const raw = await res.json().catch(() => null);
    const info = res.ok ? normalizeDidInfo(raw) : null;
    return {
      verified: Boolean(info?.did),
      info,
      endpointCalled,
      rawResponse: raw,
    };
  } catch {
    return {
      verified: false,
      info: null,
      endpointCalled,
      rawResponse: { note: 'ME Hub DID query timed out' },
    };
  }
}

/**
 * Live ME Hub DID lookup across ME Network Mainnet (`me-chain`) and Testnet (`mechain_400-1`).
 */
export async function verifyMeIdOnHub(
  query: string,
  preference: 'auto' | 'mainnet' | 'testnet' = 'auto'
): Promise<MeHubVerificationResult> {
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      verified: false,
      network: null,
      info: null,
      endpointCalled: '',
      rawResponse: null,
    };
  }

  if (preference === 'mainnet') {
    const main = await querySingleHub(ME_MAINNET_HUB_REST, trimmed);
    const meAddr = main.info?.address || (trimmed.startsWith('me1') ? trimmed : '');
    const mainnetBalances =
      main.verified && meAddr ? await fetchMainnetHubBalances(meAddr) : null;
    return {
      verified: main.verified,
      network: main.verified ? 'mainnet' : null,
      info: main.info,
      endpointCalled: main.endpointCalled,
      rawResponse: main.rawResponse,
      mainnetBalances,
    };
  }

  if (preference === 'testnet') {
    const test = await querySingleHub(ME_SERVER_HUB_REST, trimmed);
    return {
      verified: test.verified,
      network: test.verified ? 'testnet' : null,
      info: test.info,
      endpointCalled: test.endpointCalled,
      rawResponse: test.rawResponse,
      mainnetBalances: null,
    };
  }

  // Auto mode: query Mainnet and Testnet in parallel; prioritize Mainnet verification.
  const [main, test] = await Promise.all([
    querySingleHub(ME_MAINNET_HUB_REST, trimmed),
    querySingleHub(ME_SERVER_HUB_REST, trimmed),
  ]);

  if (main.verified) {
    const meAddr = main.info?.address || (trimmed.startsWith('me1') ? trimmed : '');
    const mainnetBalances = meAddr ? await fetchMainnetHubBalances(meAddr) : null;
    return {
      verified: true,
      network: 'mainnet',
      info: main.info,
      endpointCalled: main.endpointCalled,
      rawResponse: main.rawResponse,
      mainnetBalances,
    };
  }

  if (test.verified) {
    return {
      verified: true,
      network: 'testnet',
      info: test.info,
      endpointCalled: test.endpointCalled,
      rawResponse: test.rawResponse,
      mainnetBalances: null,
    };
  }

  return {
    verified: false,
    network: null,
    info: null,
    endpointCalled: main.endpointCalled,
    rawResponse: main.rawResponse ?? test.rawResponse,
    mainnetBalances: null,
  };
}

/**
 * Live heartbeat telemetry for both ME Network Mainnet (chainId 2404) and Testnet (chainId 400).
 * Cached for 15s to keep page loads instantaneous while staying live.
 */
export async function getDualNetworkTelemetry(): Promise<DualNetworkTelemetry> {
  if (cachedTelemetry && Date.now() - cachedTelemetry.fetchedAt < TELEMETRY_TTL_MS) {
    return cachedTelemetry.data;
  }

  const [testHub, testEvm, mainHub, mainEvm, mainSupply] = await Promise.allSettled([
    fetch(`${ME_SERVER_HUB_REST}/cosmos/base/tendermint/v1beta1/blocks/latest`, {
      signal: AbortSignal.timeout(9000),
      cache: 'no-store',
    }).then((r) => r.json()),
    fetch(ME_SERVER_EVM_RPC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
      signal: AbortSignal.timeout(9000),
      cache: 'no-store',
    }).then((r) => r.json()),
    fetch(`${ME_MAINNET_HUB_REST}/cosmos/base/tendermint/v1beta1/blocks/latest`, {
      signal: AbortSignal.timeout(9000),
      cache: 'no-store',
    }).then((r) => r.json()),
    fetch(ME_MAINNET_EVM_RPC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'eth_blockNumber', params: [] }),
      signal: AbortSignal.timeout(9000),
      cache: 'no-store',
    }).then((r) => r.json()),
    fetch(`${ME_MAINNET_HUB_REST}/cosmos/bank/v1beta1/supply`, {
      signal: AbortSignal.timeout(9000),
      cache: 'no-store',
    }).then((r) => r.json()),
  ]);

  let testCosmosHeight: number | null = null;
  let testCosmosChainId = ME_COSMOS_CHAIN_ID;
  if (testHub.status === 'fulfilled') {
    const header = testHub.value?.block?.header;
    if (header?.height) testCosmosHeight = Number(header.height);
    if (header?.chain_id) testCosmosChainId = String(header.chain_id);
  }
  const testEvmBlock =
    testEvm.status === 'fulfilled' && typeof testEvm.value?.result === 'string'
      ? Number.parseInt(testEvm.value.result, 16)
      : null;

  let mainCosmosHeight: number | null = null;
  let mainCosmosChainId = ME_MAINNET_COSMOS_CHAIN_ID;
  if (mainHub.status === 'fulfilled') {
    const header = mainHub.value?.block?.header;
    if (header?.height) mainCosmosHeight = Number(header.height);
    if (header?.chain_id) mainCosmosChainId = String(header.chain_id);
  }
  const mainEvmBlock =
    mainEvm.status === 'fulfilled' && typeof mainEvm.value?.result === 'string'
      ? Number.parseInt(mainEvm.value.result, 16)
      : null;

  let usdtSupply: string | null = null;
  let usdcSupply: string | null = null;
  let mecSupply: string | null = null;
  if (mainSupply.status === 'fulfilled' && Array.isArray(mainSupply.value?.supply)) {
    const list = mainSupply.value.supply as Array<{ denom: string; amount: string }>;
    const getAmt = (d: string) => list.find((item) => item.denom === d)?.amount;
    const rawUsdt = getAmt('uusdt');
    const rawUsdc = getAmt('uusdc');
    const rawMec = getAmt('umec');
    if (rawUsdt) usdtSupply = (Number(rawUsdt) / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (rawUsdc) usdcSupply = (Number(rawUsdc) / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (rawMec) mecSupply = (Number(rawMec) / 1e8).toLocaleString('en-US', { maximumFractionDigits: 0 });
  }

  const result: DualNetworkTelemetry = {
    testnet: {
      live: testCosmosHeight !== null || testEvmBlock !== null,
      cosmosChainId: testCosmosChainId,
      cosmosHeight: testCosmosHeight,
      evmChainId: ME_CHAIN_ID,
      evmBlock: testEvmBlock,
    },
    mainnet: {
      live: mainCosmosHeight !== null || mainEvmBlock !== null,
      cosmosChainId: mainCosmosChainId,
      cosmosHeight: mainCosmosHeight,
      evmChainId: ME_MAINNET_CHAIN_ID,
      evmBlock: mainEvmBlock,
      assets: {
        usdtSupply,
        usdcSupply,
        mecSupply,
      },
    },
  };

  if (result.mainnet.live || result.testnet.live) {
    cachedTelemetry = { data: result, fetchedAt: Date.now() };
  }
  return result;
}
