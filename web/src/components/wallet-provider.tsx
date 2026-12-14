'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { PrivyProvider, usePrivy, useWallets } from '@privy-io/react-auth';
import {
  createPublicClient,
  createWalletClient,
  custom,
  formatEther,
  formatUnits,
  http,
  type Address,
} from 'viem';
import type { DisplayCurrency, FxRatesSnapshot } from '@/lib/fx';
import {
  getBrowserRpcUrl,
  isContractsDeployed,
  ME_CHAIN_ID,
  ME_CHAIN_ID_HEX,
  meNetworkTestnet,
  TEKPAY_USD_ABI,
  TEKPAY_USD_ADDRESS,
} from '@/lib/me-network';

interface Eip1193Provider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?: (event: string, cb: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, cb: (...args: unknown[]) => void) => void;
}

export interface ActivityEntry {
  id: string;
  title: string;
  subtitle: string;
  amountLabel: string;
  direction: 'out' | 'in' | 'guard';
  status: 'Settled' | 'Escrow Locked' | 'Blocked' | 'Sandbox Settled';
  txHash?: string;
  timestampIso: string;
}

interface WalletContextValue {
  address: Address | null;
  email: string | null;
  meIdLabel: string;
  authMode: 'none' | 'privy' | 'injected' | 'guest';
  privyConfigured: boolean;
  chainId: number | null;
  mecBalance: string;
  tUsdtBalance: string;
  currency: DisplayCurrency;
  setCurrency: (c: DisplayCurrency) => void;
  fx: FxRatesSnapshot;
  hideBalances: boolean;
  toggleHideBalances: () => void;
  activities: ActivityEntry[];
  addActivity: (entry: Omit<ActivityEntry, 'id' | 'timestampIso'>) => void;
  connectWithPrivy: () => void;
  connectInjectedWallet: () => Promise<void>;
  enterGuestDemo: () => void;
  disconnect: () => Promise<void>;
  ensureMeNetwork: () => Promise<boolean>;
  getWalletClient: () => Promise<ReturnType<typeof createWalletClient> | null>;
  refreshBalances: () => Promise<void>;
  statusMessage: string | null;
  clearStatus: () => void;
}

const DEFAULT_FX: FxRatesSnapshot = {
  base: 'USD',
  rates: { USD: 1, EUR: 0.927, NGN: 1380, MEC: 1 },
  mecUsdPrice: 1,
  source: 'fallback-snapshot',
  updatedAt: new Date(0).toISOString(),
};

const INITIAL_ACTIVITIES: ActivityEntry[] = [
  {
    id: 'act-init-1',
    title: 'Kola Commerce Storefront',
    subtitle: 'ME ID Verified Escrow · HARBOR-WELCOME-15 (-15%)',
    amountLabel: '-21.25 tUSDT',
    direction: 'out',
    status: 'Settled',
    timestampIso: '2026-12-14T10:15:00.000Z',
  },
  {
    id: 'act-init-2',
    title: 'Rogue AI Payee Blocked',
    subtitle: 'TekPayEscrow reverted RecipientNotVerifiedMeId',
    amountLabel: '0.00 tUSDT',
    direction: 'guard',
    status: 'Blocked',
    timestampIso: '2026-12-14T09:42:00.000Z',
  },
];

const WalletContext = createContext<WalletContextValue | null>(null);

export function useTekPayWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error('useTekPayWallet must be used within TekPayWalletProvider');
  }
  return ctx;
}

function getInjectedEthereum(): Eip1193Provider | null {
  if (typeof window === 'undefined') return null;
  const eth = (window as unknown as { ethereum?: Eip1193Provider }).ethereum;
  return eth || null;
}

function CoreWalletProvider({
  children,
  privyConfigured,
  privyAddress,
  privyEmail,
  privyLogin,
  privyLogout,
  privyProviderGetter,
}: {
  children: ReactNode;
  privyConfigured: boolean;
  privyAddress: Address | null;
  privyEmail: string | null;
  privyLogin: (() => void) | null;
  privyLogout: (() => Promise<void>) | null;
  privyProviderGetter: (() => Promise<Eip1193Provider | null>) | null;
}) {
  const [injectedAddress, setInjectedAddress] = useState<Address | null>(null);
  const [guestMode, setGuestMode] = useState(false);
  const [chainId, setChainId] = useState<number | null>(ME_CHAIN_ID);
  const [mecBalance, setMecBalance] = useState('12.50');
  const [tUsdtBalance, setTUsdtBalance] = useState('420.00');
  const [currency, setCurrency] = useState<DisplayCurrency>('USD');
  const [fx, setFx] = useState<FxRatesSnapshot>(DEFAULT_FX);
  const [hideBalances, setHideBalances] = useState(false);
  const [activities, setActivities] = useState<ActivityEntry[]>(INITIAL_ACTIVITIES);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const address: Address | null = privyAddress
    ? privyAddress
    : injectedAddress
      ? injectedAddress
      : guestMode
        ? ('0x464Ea006F1D76a737Da56B576143aaEC97440089' as Address)
        : null;

  const authMode: WalletContextValue['authMode'] = privyAddress
    ? 'privy'
    : injectedAddress
      ? 'injected'
      : guestMode
        ? 'guest'
        : 'none';

  const meIdLabel = useMemo(() => {
    if (!address) return 'Preview Mode · Connect Wallet';
    if (authMode === 'guest') return 'MEID:TEKFIR:GUEST:DEMO';
    return `MEID:${address.slice(2, 6).toUpperCase()}:${address.slice(-4).toUpperCase()}`;
  }, [address, authMode]);

  // Fetch live FX quotes on load
  useEffect(() => {
    let alive = true;
    fetch('/api/fx')
      .then((r) => r.json())
      .then((data) => {
        if (alive && data?.rates?.NGN) {
          setFx({
            base: 'USD',
            rates: data.rates,
            mecUsdPrice: data.mecUsdPrice || 1,
            source: data.source || 'open.er-api.com (live)',
            updatedAt: data.updatedAt || new Date().toISOString(),
          });
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const refreshBalances = useCallback(async () => {
    if (!address || authMode === 'guest') return;
    try {
      const publicClient = createPublicClient({
        chain: meNetworkTestnet,
        transport: http(getBrowserRpcUrl()),
      });
      const bal = await publicClient.getBalance({ address });
      setMecBalance(Number(formatEther(bal)).toFixed(4));

      if (isContractsDeployed()) {
        const tokenBal = (await publicClient.readContract({
          address: TEKPAY_USD_ADDRESS,
          abi: TEKPAY_USD_ABI,
          functionName: 'balanceOf',
          args: [address],
        })) as bigint;
        setTUsdtBalance(Number(formatUnits(tokenBal, 6)).toFixed(2));
      }
    } catch {
      // Keep current display balance if RPC read fails
    }
  }, [address, authMode]);

  useEffect(() => {
    void refreshBalances();
  }, [refreshBalances]);

  const ensureMeNetwork = useCallback(async (): Promise<boolean> => {
    const provider =
      authMode === 'privy' && privyProviderGetter
        ? await privyProviderGetter()
        : getInjectedEthereum();
    if (!provider) return false;
    try {
      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: ME_CHAIN_ID_HEX }],
      });
      setChainId(ME_CHAIN_ID);
      return true;
    } catch {
      try {
        await provider.request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId: ME_CHAIN_ID_HEX,
              chainName: 'ME Network Testnet',
              nativeCurrency: { name: 'Meta Earth Coin', symbol: 'MEC', decimals: 18 },
              rpcUrls: [getBrowserRpcUrl()],
              blockExplorerUrls: ['https://www.explorer-testnet.me'],
            },
          ],
        });
        setChainId(ME_CHAIN_ID);
        return true;
      } catch {
        setStatusMessage('Please switch your wallet to ME Network Testnet (Chain ID 400).');
        return false;
      }
    }
  }, [authMode, privyProviderGetter]);

  const connectInjectedWallet = useCallback(async () => {
    const eth = getInjectedEthereum();
    if (!eth) {
      setGuestMode(true);
      setStatusMessage(
        'No browser wallet extension detected — opened Sandbox Demo Mode so you can test every feature right away.'
      );
      return;
    }
    try {
      const accounts = (await eth.request({
        method: 'eth_requestAccounts',
      })) as string[];
      if (accounts?.[0]) {
        setInjectedAddress(accounts[0] as Address);
        setGuestMode(false);
        await ensureMeNetwork();
        setStatusMessage('Connected to ME Network Testnet (Chain ID 400).');
      }
    } catch {
      setStatusMessage('Wallet connection cancelled.');
    }
  }, [ensureMeNetwork]);

  const connectWithPrivy = useCallback(() => {
    if (privyConfigured && privyLogin) {
      privyLogin();
    } else {
      setGuestMode(true);
      setStatusMessage(
        'Privy Google/Email login activates automatically when NEXT_PUBLIC_PRIVY_APP_ID is set. Sandbox Demo Mode enabled so you can explore right now.'
      );
    }
  }, [privyConfigured, privyLogin]);

  const enterGuestDemo = useCallback(() => {
    setGuestMode(true);
    setStatusMessage('Sandbox Demo Wallet active — all live ME Network reads, NUBAN & AI Guard rails are ready.');
  }, []);

  const disconnect = useCallback(async () => {
    setInjectedAddress(null);
    setGuestMode(false);
    if (privyLogout) {
      await privyLogout().catch(() => {});
    }
    setStatusMessage('Signed out.');
  }, [privyLogout]);

  const getWalletClient = useCallback(async () => {
    if (!address || authMode === 'guest') return null;
    const provider =
      authMode === 'privy' && privyProviderGetter
        ? await privyProviderGetter()
        : getInjectedEthereum();
    if (!provider) return null;
    return createWalletClient({
      account: address,
      chain: meNetworkTestnet,
      transport: custom(provider),
    });
  }, [address, authMode, privyProviderGetter]);

  const addActivity = useCallback(
    (entry: Omit<ActivityEntry, 'id' | 'timestampIso'>) => {
      setActivities((prev) => [
        {
          ...entry,
          id: `act-${Date.now().toString(36)}`,
          timestampIso: new Date().toISOString(),
        },
        ...prev,
      ]);
    },
    []
  );

  return (
    <WalletContext.Provider
      value={{
        address,
        email: privyEmail,
        meIdLabel,
        authMode,
        privyConfigured,
        chainId,
        mecBalance,
        tUsdtBalance,
        currency,
        setCurrency,
        fx,
        hideBalances,
        toggleHideBalances: () => setHideBalances((v) => !v),
        activities,
        addActivity,
        connectWithPrivy,
        connectInjectedWallet,
        enterGuestDemo,
        disconnect,
        ensureMeNetwork,
        getWalletClient,
        refreshBalances,
        statusMessage,
        clearStatus: () => setStatusMessage(null),
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

function PrivyBridge({ children }: { children: ReactNode }) {
  const { user, login, logout } = usePrivy();
  const { wallets } = useWallets();

  const activeWallet = wallets[0];
  const privyAddress = (activeWallet?.address || user?.wallet?.address || null) as Address | null;
  const privyEmail = user?.google?.email || user?.email?.address || null;

  const getPrivyProvider = useCallback(async (): Promise<Eip1193Provider | null> => {
    if (!activeWallet) return null;
    try {
      const p = await activeWallet.getEthereumProvider();
      return p as unknown as Eip1193Provider;
    } catch {
      return null;
    }
  }, [activeWallet]);

  return (
    <CoreWalletProvider
      privyConfigured={true}
      privyAddress={privyAddress}
      privyEmail={privyEmail}
      privyLogin={login}
      privyLogout={logout}
      privyProviderGetter={getPrivyProvider}
    >
      {children}
    </CoreWalletProvider>
  );
}

export function TekPayWalletProvider({ children }: { children: ReactNode }) {
  const privyAppId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();

  if (privyAppId) {
    return (
      <PrivyProvider
        appId={privyAppId}
        config={{
          loginMethods: ['google', 'email', 'wallet'],
          defaultChain: meNetworkTestnet,
          supportedChains: [meNetworkTestnet],
          embeddedWallets: {
            ethereum: {
              createOnLogin: 'users-without-wallets',
            },
          },
          appearance: {
            theme: 'light',
            accentColor: '#0c4b37',
          },
        }}
      >
        <PrivyBridge>{children}</PrivyBridge>
      </PrivyProvider>
    );
  }

  return (
    <CoreWalletProvider
      privyConfigured={false}
      privyAddress={null}
      privyEmail={null}
      privyLogin={null}
      privyLogout={null}
      privyProviderGetter={null}
    >
      {children}
    </CoreWalletProvider>
  );
}
