export interface MultichainDepositRail {
  id: string;
  chain: string;
  chainShort: string;
  token: 'USDC' | 'USDT';
  networkNote: string;
  assetId: string;
  decimals: number;
  minUsd: number;
  defaultUsd: number;
  isEvm: boolean;
  fallbackRefundAddress: string;
}

export const BSC_USDT_ONECLICK_ASSET_ID =
  'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near';

/**
 * Live-verified 1Click Intent origin assets routing into BSC USDT (BEP-20)
 * for TekPay's automatic Meta Earth Gravity Bridge relayer.
 */
export const MULTICHAIN_DEPOSIT_RAILS: readonly MultichainDepositRail[] = [
  {
    id: 'base-usdc',
    chain: 'Base',
    chainShort: 'BASE',
    token: 'USDC',
    networkNote: 'Base Mainnet · ~30s',
    assetId: 'nep141:base-0x833589fcd6edb6e08f4c7c32d4f71b54bda02913.omft.near',
    decimals: 6,
    minUsd: 2,
    defaultUsd: 10,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'bsc-usdc',
    chain: 'BNB Chain',
    chainShort: 'BSC',
    token: 'USDC',
    networkNote: 'BEP-20 · ~30s',
    assetId: 'nep141:bnb-0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d.omdep.near',
    decimals: 18,
    minUsd: 2,
    defaultUsd: 10,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'arb-usdc',
    chain: 'Arbitrum',
    chainShort: 'ARB',
    token: 'USDC',
    networkNote: 'Arbitrum One · ~30s',
    assetId: 'nep141:arb-0xaf88d065e77c8cc2239327c5edb3a432268e5831.omft.near',
    decimals: 6,
    minUsd: 2,
    defaultUsd: 10,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'pol-usdt',
    chain: 'Polygon',
    chainShort: 'POL',
    token: 'USDT',
    networkNote: 'Polygon PoS · ~40s',
    assetId: 'nep141:pol-0xc2132d05d31c914a87c6611c10748aeb04b58e8f.omdep.near',
    decimals: 6,
    minUsd: 2,
    defaultUsd: 10,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'pol-usdc',
    chain: 'Polygon',
    chainShort: 'POL',
    token: 'USDC',
    networkNote: 'Polygon PoS · ~40s',
    assetId: 'nep141:pol-0x3c499c542cef5e3811e1192ce70d8cc03d5c3359.omdep.near',
    decimals: 6,
    minUsd: 2,
    defaultUsd: 10,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'eth-usdt',
    chain: 'Ethereum',
    chainShort: 'ETH',
    token: 'USDT',
    networkNote: 'ERC-20 · ~60s',
    assetId: 'nep141:eth-0xdac17f958d2ee523a2206206994597c13d831ec7.omft.near',
    decimals: 6,
    minUsd: 5,
    defaultUsd: 25,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'eth-usdc',
    chain: 'Ethereum',
    chainShort: 'ETH',
    token: 'USDC',
    networkNote: 'ERC-20 · ~60s',
    assetId: 'nep141:eth-0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48.omft.near',
    decimals: 6,
    minUsd: 5,
    defaultUsd: 25,
    isEvm: true,
    fallbackRefundAddress: '0x464Ea006F1D76a737Da56B576143aaEC97440089',
  },
  {
    id: 'tron-usdt',
    chain: 'TRON',
    chainShort: 'TRX',
    token: 'USDT',
    networkNote: 'TRC-20 · min $100',
    assetId: 'nep141:tron-d28a265909efecdcee7c5028585214ea0b96f015.omft.near',
    decimals: 6,
    minUsd: 100,
    defaultUsd: 100,
    isEvm: false,
    fallbackRefundAddress: 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb',
  },
] as const;

export function findMultichainRail(id?: string | null): MultichainDepositRail | null {
  if (!id) return null;
  const clean = id.trim().toLowerCase();
  return MULTICHAIN_DEPOSIT_RAILS.find((r) => r.id === clean) || null;
}
