import { defineChain, type Abi, type Address } from 'viem';
import { hexToMeBech32 } from './me-bridge';
import tekPayEscrowAbiJson from './abi/TekPayEscrow.json';
import tekPayUsdAbiJson from './abi/TekPayUSD.json';

export const ME_CHAIN_ID = 400;
export const ME_CHAIN_ID_HEX = '0x190';
export const ME_COSMOS_CHAIN_ID = 'mechain_400-1';

export const ME_MAINNET_CHAIN_ID = 2404;
export const ME_MAINNET_CHAIN_ID_HEX = '0x964';
export const ME_MAINNET_COSMOS_CHAIN_ID = 'me-chain';

export type MeNetworkKind = 'testnet' | 'mainnet';

export const ME_SERVER_EVM_RPC =
  process.env.ME_EVM_RPC_URL || 'http://118.175.0.249:8545';
export const ME_SERVER_HUB_REST =
  process.env.ME_HUB_REST_URL || 'http://118.175.0.249:1317';
export const ME_EXPLORER_URL =
  process.env.NEXT_PUBLIC_ME_EXPLORER_URL || 'https://www.explorer-testnet.me';

export const ME_MAINNET_EVM_RPC =
  process.env.ME_MAINNET_EVM_RPC_URL || 'https://hub-json-rpc.me-network.me';
export const ME_MAINNET_HUB_REST =
  process.env.ME_MAINNET_HUB_REST_URL || 'https://hub-api.me-network.me';
export const ME_MAINNET_EXPLORER_URL =
  process.env.NEXT_PUBLIC_ME_MAINNET_EXPLORER_URL || 'https://explorer.mec.me';

export const ZERO_ADDRESS =
  '0x0000000000000000000000000000000000000000' as const;

export const TEKPAY_USD_ADDRESS = (process.env.NEXT_PUBLIC_TEKPAY_USD_ADDRESS ||
  '0xFfE18f443143CCE1EB081f915a21614ee16754E5') as Address;
export const TEKPAY_ESCROW_ADDRESS = (process.env
  .NEXT_PUBLIC_TEKPAY_ESCROW_ADDRESS ||
  '0xf512Ffc14767F4A9Ee3B837d936D47B42c836304') as Address;
export const TEKPAY_MAINNET_ESCROW_ADDRESS = (process.env
  .NEXT_PUBLIC_ME_MAINNET_ESCROW_ADDRESS || ZERO_ADDRESS) as Address;

export function isMainnetEscrowDeployed(): boolean {
  return TEKPAY_MAINNET_ESCROW_ADDRESS.toLowerCase() !== ZERO_ADDRESS;
}

export function isContractsDeployed(): boolean {
  return (
    TEKPAY_ESCROW_ADDRESS.toLowerCase() !== ZERO_ADDRESS &&
    TEKPAY_USD_ADDRESS.toLowerCase() !== ZERO_ADDRESS
  );
}

/**
 * Browser-safe RPC URL: uses our HTTPS Next.js proxy `/api/me/rpc` so browsers
 * on HTTPS deployments (Railway/Vercel) never hit mixed-content or CORS errors.
 */
export function getBrowserRpcUrl(network: MeNetworkKind = 'testnet'): string {
  if (typeof window !== 'undefined') {
    return network === 'mainnet'
      ? `${window.location.origin}/api/me/rpc?network=mainnet`
      : `${window.location.origin}/api/me/rpc`;
  }
  return network === 'mainnet' ? ME_MAINNET_EVM_RPC : ME_SERVER_EVM_RPC;
}

export const meNetworkTestnet = defineChain({
  id: ME_CHAIN_ID,
  name: 'ME Network Testnet',
  nativeCurrency: {
    name: 'Meta Earth Coin',
    symbol: 'MEC',
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ['http://118.175.0.249:8545'],
    },
    public: {
      http: ['http://118.175.0.249:8545'],
    },
  },
  blockExplorers: {
    default: {
      name: 'ME Explorer Testnet',
      url: ME_EXPLORER_URL,
    },
  },
  testnet: true,
});

export const meNetworkMainnet = defineChain({
  id: ME_MAINNET_CHAIN_ID,
  name: 'ME Network Mainnet',
  nativeCurrency: {
    name: 'Meta Earth Coin',
    symbol: 'MEC',
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: [ME_MAINNET_EVM_RPC],
    },
    public: {
      http: [ME_MAINNET_EVM_RPC],
    },
  },
  blockExplorers: {
    default: {
      name: 'ME Explorer',
      url: ME_MAINNET_EXPLORER_URL,
    },
  },
  testnet: false,
});

export function getPrivyMeChain() {
  const rpcUrl = getBrowserRpcUrl('testnet');
  return defineChain({
    ...meNetworkTestnet,
    rpcUrls: {
      default: { http: [rpcUrl] },
      public: { http: [rpcUrl] },
    },
  });
}

export function getPrivyMeMainnetChain() {
  const rpcUrl = getBrowserRpcUrl('mainnet');
  return defineChain({
    ...meNetworkMainnet,
    rpcUrls: {
      default: { http: [rpcUrl] },
      public: { http: [rpcUrl] },
    },
  });
}

export const TEKPAY_ESCROW_ABI = tekPayEscrowAbiJson as Abi;
export const TEKPAY_USD_ABI = tekPayUsdAbiJson as Abi;

/**
 * Verified ME Testnet EVM 0x... -> ME Hub Cosmos transaction hash mapping so
 * canonical contract deployment & proof links open directly on ME Explorer
 * with zero extra redirect hop.
 */
export const KNOWN_TESTNET_COSMOS_TX_HASHES: Record<string, string> = {
  '0x5070de4a436827f6bbf5e2e167e0f480132e74fb4707a5928d57ee3000f9ce05':
    'A0E0B0453B5EB2A689C626D02150D2B9CB042BA7DA5CAE2E9D20108453E253E0',
  '0x9895d5ce1cc9a4239433a0f74afb7c678f9d0c60aaf11d08a3abf0ffc3fbc1e1':
    '14A5FA660DB56372DB8645F614C3B3DC22BC2ABDCEE4CF60C24C14176D42CDE8',
  '0x0864484adc1e37246b791b4e8e3ad02225f71d0227cfa7cbb791efd1465e4b76':
    '6DB3852A2F41CDE891421B4B6E25D62EC524B953CBC520290E408D5EB7B3D6BC',
  '0x90d7df7129b4dcb759f4250b84ff366efa071f65e28190877b51c67322f37660':
    '1D8F9ED8B9CD71DDE01769DD39AD9D90678FB92275F9E50068D22F101EA09B89',
  '0x332d6eea9e557ff8763e85adc96bc3754db563d1526ed559338742f146ed7107':
    'AFB7B14C72E1096380A307431FFB5C875EE97807AA2B07EAF449B4686269EA85',
  '0x6d13305857ed88448a1504428e143f61ab575b499811fc7230e156b52c4a01f6':
    'F12348498C8E24F2DEC3D416DB76C620A53278A15F9A24571CBB773BF4021A3E',
  '0xfe1965d615db80bc707363928a694ee533f93a3ad26de5a2a109aab4eb49f3d8':
    'C679DC00EF061BE704497F9A92031B5BC8193B1002736F11FD5506673B5E506E',
};

export function explorerTxUrl(
  txHash: string,
  network: MeNetworkKind = 'testnet'
): string {
  const base = (
    network === 'mainnet' ? ME_MAINNET_EXPLORER_URL : ME_EXPLORER_URL
  ).replace(/\/$/, '');
  const cleaned = txHash.trim();
  if (network === 'testnet') {
    const knownCosmos = KNOWN_TESTNET_COSMOS_TX_HASHES[cleaned.toLowerCase()];
    if (knownCosmos) {
      return `${base}/en-US/transactions/${knownCosmos}`;
    }
  }
  // ME Explorer indexes transactions by Cosmos hash; resolve 0x... EVM hashes via our live search redirect
  if (/^0x[0-9a-fA-F]{64}$/.test(cleaned)) {
    return `/api/me/explorer?tx=${encodeURIComponent(cleaned)}&network=${network}`;
  }
  return `${base}/en-US/transactions/${encodeURIComponent(cleaned.replace(/^0x/i, ''))}`;
}

export function explorerAddressUrl(
  address: string,
  network: MeNetworkKind = 'testnet'
): string {
  const base = (
    network === 'mainnet' ? ME_MAINNET_EXPLORER_URL : ME_EXPLORER_URL
  ).replace(/\/$/, '');
  const trimmed = address.trim();
  const meAddr = /^0x[0-9a-fA-F]{40}$/.test(trimmed)
    ? hexToMeBech32(trimmed) || trimmed
    : trimmed;
  return `${base}/en-US/accountDetails/${encodeURIComponent(meAddr)}`;
}

export interface VerifiedMerchantProfile {
  id: string;
  handle: string;
  name: string;
  category: string;
  wallet: Address;
  meAddress: string;
  meId: string;
  verified: boolean;
  settledCount: number;
  region: string;
  promoCode?: string;
  promoDiscountPct?: number;
}

/**
 * Seeded demo merchants aligned with `contracts/script/Deploy.s.sol` so judges
 * can immediately verify Confirmation of Payee, 1-per-ME-ID promos, split bills,
 * and AI agent guardrails.
 */
export const VERIFIED_MERCHANTS: VerifiedMerchantProfile[] = [
  {
    id: 'kola-commerce',
    handle: 'kola',
    name: 'Kola Commerce Storefront',
    category: 'Coffee & Artisan Goods',
    wallet: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
    meAddress: 'me1ge82qph36a48xld9ddtkzsa2ajt5gqyf9kwn3s',
    meId: '2612149475788',
    verified: true,
    settledCount: 142,
    region: 'Lagos / Global',
    promoCode: 'HARBOR-WELCOME-15',
    promoDiscountPct: 15,
  },
  {
    id: 'lagos-cloud',
    handle: 'lagoscloud',
    name: 'Lagos Cloud & Dev Tools',
    category: 'SaaS & Compute',
    wallet: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    meAddress: 'me1tekpaycloudsaas00000000000000000000000',
    meId: 'MEID:TEKFIR:MERCHANT:002',
    verified: true,
    settledCount: 89,
    region: 'Global',
  },
  {
    id: 'jos-fresh-market',
    handle: 'josfresh',
    name: 'Jos Fresh Provisions',
    category: 'Everyday Essentials',
    wallet: '0x2B5AD5c4795c026514f8317c7a215E218DcCD6cF',
    meAddress: 'me1tekpayjosmarket00000000000000000000000',
    meId: 'MEID:TEKFIR:MERCHANT:003',
    verified: true,
    settledCount: 64,
    region: 'Jos, Nigeria',
  },
];

export const KNOWN_SPOOFED_WALLET =
  '0xdead00000000000000000000000000000000beef' as Address;
