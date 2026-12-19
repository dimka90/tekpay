import { defineChain, type Abi, type Address } from 'viem';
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

export function explorerTxUrl(
  txHash: string,
  network: MeNetworkKind = 'testnet'
): string {
  const base = (
    network === 'mainnet' ? ME_MAINNET_EXPLORER_URL : ME_EXPLORER_URL
  ).replace(/\/$/, '');
  if (network === 'mainnet') {
    return `${base}/en-US/transactions/${txHash.replace(/^0x/i, '')}`;
  }
  return `${base}/tx/${txHash}`;
}

export function explorerAddressUrl(
  address: string,
  network: MeNetworkKind = 'testnet'
): string {
  const base = (
    network === 'mainnet' ? ME_MAINNET_EXPLORER_URL : ME_EXPLORER_URL
  ).replace(/\/$/, '');
  if (network === 'mainnet') {
    return `${base}/en-US/accountDetails/${encodeURIComponent(address)}`;
  }
  return `${base}/address/${encodeURIComponent(address)}`;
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
