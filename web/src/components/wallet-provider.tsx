'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
  getAddress,
  http,
  type Address,
} from 'viem';
import type { DisplayCurrency, FxRatesSnapshot } from '@/lib/fx';
import {
  getBrowserRpcUrl,
  getPrivyMeChain,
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

interface ServerSessionState {
  id: string;
  provider: 'privy' | 'wallet' | 'email' | 'guest';
  address: string;
  email: string | null;
  meId: string;
  verifiedSignature: boolean;
}

interface WalletContextValue {
  address: Address | null;
  email: string | null;
  meIdLabel: string;
  authMode: 'none' | 'privy' | 'wallet' | 'email' | 'guest';
  verifiedSignature: boolean;
  sessionLoading: boolean;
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
  signInWithEmail: (email: string) => Promise<{ ok: boolean; error?: string }>;
  connectInjectedWallet: () => Promise<boolean>;
  enterGuestDemo: () => Promise<void>;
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
    txHash: '0x6d13305857ed88448a1504428e143f61ab575b499811fc7230e156b52c4a01f6',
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
  const [serverSession, setServerSession] = useState<ServerSessionState | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [chainId, setChainId] = useState<number | null>(ME_CHAIN_ID);
  const [mecBalance, setMecBalance] = useState('12.50');
  const [tUsdtBalance, setTUsdtBalance] = useState('420.00');
  const [currency, setCurrency] = useState<DisplayCurrency>('USD');
  const [fx, setFx] = useState<FxRatesSnapshot>(DEFAULT_FX);
  const [hideBalances, setHideBalances] = useState(false);
  const [activities, setActivities] = useState<ActivityEntry[]>(INITIAL_ACTIVITIES);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const syncedPrivyAddrRef = useRef<string | null>(null);

  // 1. Hydrate persisted HttpOnly session cookie on initial load
  useEffect(() => {
    let alive = true;
    fetch('/api/auth/session', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (alive && data?.authenticated && data?.session) {
          setServerSession(data.session as ServerSessionState);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setSessionLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // 2. Auto-sync Privy logins into our signed HttpOnly cookie
  useEffect(() => {
    if (!privyAddress || syncedPrivyAddrRef.current === privyAddress) return;
    syncedPrivyAddrRef.current = privyAddress;
    fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'privy',
        address: privyAddress,
        email: privyEmail,
      }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data?.ok && data?.session) {
          setServerSession(data.session as ServerSessionState);
        }
      })
      .catch(() => {});
  }, [privyAddress, privyEmail]);

  const address: Address | null = privyAddress
    ? privyAddress
    : serverSession?.address
      ? (serverSession.address as Address)
      : null;

  const authMode: WalletContextValue['authMode'] = privyAddress
    ? 'privy'
    : serverSession?.provider || 'none';

  const email = privyEmail || serverSession?.email || null;
  const verifiedSignature = Boolean(
    privyAddress || serverSession?.verifiedSignature
  );

  const meIdLabel = useMemo(() => {
    if (!address) return 'Preview Mode · Sign In';
    if (serverSession?.meId) return `ME ID #${serverSession.meId}`;
    return `MEID:${address.slice(2, 6).toUpperCase()}:${address.slice(-4).toUpperCase()}`;
  }, [address, serverSession]);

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
    if (!address || authMode === 'guest' || authMode === 'email') return;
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
      // Keep display balance if RPC read fails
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

  /**
   * Real cryptographic EIP-191 Sign-In with Ethereum (SIWE) wallet login:
   * 1. Requests accounts from MetaMask / ME Wallet.
   * 2. Fetches a server-signed challenge nonce from GET /api/auth/nonce.
   * 3. Asks the wallet to sign the human-readable challenge (0 gas).
   * 4. Verifies the signature server-side with viem verifyMessage & sets HttpOnly cookie.
   */
  const connectInjectedWallet = useCallback(async (): Promise<boolean> => {
    const eth = getInjectedEthereum();
    if (!eth) {
      await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'guest' }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (d?.ok && d?.session) setServerSession(d.session);
        })
        .catch(() => {});
      setStatusMessage(
        'No browser wallet extension detected — signed into Sandbox Demo Mode (persisted session).'
      );
      return true;
    }
    try {
      const accounts = (await eth.request({
        method: 'eth_requestAccounts',
      })) as string[];
      if (!accounts?.[0]) return false;
      const checksumAddr = getAddress(accounts[0]);

      // Fetch signed challenge nonce & request EIP-191 signature
      const nonceRes = await fetch(
        `/api/auth/nonce?address=${encodeURIComponent(checksumAddr)}`,
        { cache: 'no-store' }
      );
      const nonceData = (await nonceRes.json()) as {
        nonce?: string;
        message?: string;
      };
      if (!nonceData.nonce || !nonceData.message) {
        throw new Error('Could not obtain sign-in challenge.');
      }

      const signature = (await eth.request({
        method: 'personal_sign',
        params: [nonceData.message, checksumAddr],
      })) as `0x${string}`;

      const loginRes = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'wallet',
          address: checksumAddr,
          nonce: nonceData.nonce,
          signature,
        }),
      });
      const loginData = await loginRes.json();
      if (!loginRes.ok || !loginData.ok) {
        throw new Error(loginData.error || 'Wallet signature verification failed.');
      }

      setServerSession(loginData.session as ServerSessionState);
      await ensureMeNetwork();
      setStatusMessage(
        'Signed in cryptographically (EIP-191 verified · HttpOnly session active).'
      );
      return true;
    } catch (err) {
      setStatusMessage(
        err instanceof Error && /reject|cancel|denied/i.test(err.message)
          ? 'Wallet sign-in cancelled.'
          : err instanceof Error
            ? err.message
            : 'Wallet sign-in failed.'
      );
      return false;
    }
  }, [ensureMeNetwork]);

  const signInWithEmail = useCallback(
    async (rawEmail: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: 'email', email: rawEmail }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Invalid email.' };
        }
        setServerSession(data.session as ServerSessionState);
        setStatusMessage(`Signed in as ${data.session.email} (HttpOnly session active).`);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error signing in.' };
      }
    },
    []
  );

  const connectWithPrivy = useCallback(() => {
    if (privyConfigured && privyLogin) {
      privyLogin();
    } else {
      setStatusMessage(
        'Set NEXT_PUBLIC_PRIVY_APP_ID to enable Google OAuth popup — or sign in with Email / MetaMask below.'
      );
    }
  }, [privyConfigured, privyLogin]);

  const enterGuestDemo = useCallback(async () => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'guest' }),
    });
    const data = await res.json();
    if (data?.ok && data?.session) {
      setServerSession(data.session as ServerSessionState);
    }
    setStatusMessage('Sandbox Demo session active (persists across refreshes).');
  }, []);

  const disconnect = useCallback(async () => {
    syncedPrivyAddrRef.current = null;
    setServerSession(null);
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    if (privyLogout) {
      await privyLogout().catch(() => {});
    }
    setStatusMessage('Signed out and cleared session cookie.');
  }, [privyLogout]);

  const getWalletClient = useCallback(async () => {
    if (!address || authMode === 'guest' || authMode === 'email') return null;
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
        email,
        meIdLabel,
        authMode,
        verifiedSignature,
        sessionLoading,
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
        signInWithEmail,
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
  const privyChain = useMemo(() => getPrivyMeChain(), []);

  if (privyAppId) {
    return (
      <PrivyProvider
        appId={privyAppId}
        config={{
          loginMethods: ['google', 'email', 'wallet'],
          defaultChain: privyChain,
          supportedChains: [privyChain],
          embeddedWallets: {
            ethereum: {
              createOnLogin: 'users-without-wallets',
            },
          },
          appearance: {
            theme: 'light',
            accentColor: '#0d1117',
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
