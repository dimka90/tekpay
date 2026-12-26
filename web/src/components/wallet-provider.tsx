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
import { usePathname, useRouter } from 'next/navigation';
import {
  PrivyProvider,
  useLogin,
  usePrivy,
  useWallets,
} from '@privy-io/react-auth';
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
  getBrowserMePrivateKey,
  importBrowserMeWallet,
  loadOrCreateBrowserMeWallet,
  type ClientMeWallet,
} from '@/lib/me-client-wallet';
import {
  getBrowserRpcUrl,
  getPrivyMeChain,
  getPrivyMeMainnetChain,
  isContractsDeployed,
  ME_CHAIN_ID,
  ME_CHAIN_ID_HEX,
  ME_MAINNET_CHAIN_ID,
  ME_MAINNET_CHAIN_ID_HEX,
  ME_MAINNET_EXPLORER_URL,
  meNetworkMainnet,
  meNetworkTestnet,
  TEKPAY_USD_ABI,
  TEKPAY_USD_ADDRESS,
} from '@/lib/me-network';
import {
  BSC_EXPLORER_URL,
  BSC_MAINNET_CHAIN_ID,
  BSC_MAINNET_RPC_URL,
  bscMainnetChain,
} from '@/lib/me-bridge';
import { formatWalletError } from '@/lib/wallet-errors';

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
  status:
    | 'Settled'
    | 'Escrow Locked'
    | 'Blocked'
    | 'Sandbox Settled'
    | 'Deposit Submitted';
  txHash?: string;
  explorerUrl?: string;
  explorerLabel?: string;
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
  mainnetUsdtBalance: string;
  mainnetUsdcBalance: string;
  mainnetMecBalance: string;
  legacyMainnetUsdtBalance: string;
  managedMeAddress: string | null;
  managedMeUsdtBalance: string;
  managedMeMecBalance: string;
  managedMeGasSponsored: boolean;
  getBrowserMeWallet: () => Promise<ClientMeWallet | null>;
  exportBrowserMeKey: () => string | null;
  importBrowserMeKey: (
    privateKeyInput: string
  ) => Promise<{ ok: boolean; meAddress?: string; error?: string }>;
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
  ensureMeMainnet: () => Promise<boolean>;
  ensureBscMainnet: () => Promise<boolean>;
  getWalletClient: () => Promise<ReturnType<typeof createWalletClient> | null>;
  getMeMainnetWalletClient: () => Promise<ReturnType<typeof createWalletClient> | null>;
  getBscWalletClient: () => Promise<ReturnType<typeof createWalletClient> | null>;
  refreshBalances: () => Promise<void>;
  statusMessage: string | null;
  clearStatus: () => void;
}

const DEFAULT_FX: FxRatesSnapshot = {
  base: 'USD',
  rates: { USD: 1, EUR: 0.927, NGN: 1514, MEC: 1 },
  mecUsdPrice: 1,
  source: 'fallback-snapshot',
  updatedAt: new Date(0).toISOString(),
};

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

const ACTIVITY_STORAGE_PREFIX = 'tekpay.activity.v1.';

function sanitizeActivityEntry(entry: ActivityEntry): ActivityEntry {
  const cleanTitle = entry.title.replace(/\s*→\s*ME Mainnet/gi, '').trim();
  const cleanSubtitle = entry.subtitle
    .replace(/\s*via Switch\s*·\s*Auto-bridged/gi, ' · Credited to ME Network')
    .replace(/\s*via Switch/gi, '')
    .replace(/\s*\(Switch\)/gi, '')
    .trim();
  const hideBsc =
    entry.explorerLabel === 'BscScan' && /deposit/i.test(cleanTitle);
  return {
    ...entry,
    title: cleanTitle,
    subtitle: cleanSubtitle,
    explorerUrl: hideBsc ? undefined : entry.explorerUrl,
    explorerLabel: hideBsc ? undefined : entry.explorerLabel,
  };
}

function readStoredActivities(wallet: string): ActivityEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(
      `${ACTIVITY_STORAGE_PREFIX}${wallet.toLowerCase()}`
    );
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as ActivityEntry[])
      .filter((item) => item && typeof item.id === 'string' && typeof item.title === 'string')
      .map(sanitizeActivityEntry)
      .slice(0, 30);
  } catch {
    return [];
  }
}

function writeStoredActivities(wallet: string, list: ActivityEntry[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${ACTIVITY_STORAGE_PREFIX}${wallet.toLowerCase()}`,
      JSON.stringify(list.slice(0, 30))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function mergeActivityLists(
  existing: ActivityEntry[],
  incoming: ActivityEntry[]
): ActivityEntry[] {
  const byKey = new Map<string, ActivityEntry>();
  for (const item of [...incoming, ...existing]) {
    const clean = sanitizeActivityEntry(item);
    const key = clean.txHash
      ? `tx:${clean.txHash.toLowerCase()}`
      : `id:${clean.id}`;
    if (!byKey.has(key)) {
      byKey.set(key, clean);
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => Date.parse(b.timestampIso) - Date.parse(a.timestampIso))
    .slice(0, 30);
}

function CoreWalletProvider({
  children,
  privyConfigured,
  privyReady,
  privyAuthenticated,
  privyAddress,
  privyEmail,
  privyLogin,
  privyLogout,
  privyProviderGetter,
  privySwitchChain,
}: {
  children: ReactNode;
  privyConfigured: boolean;
  privyReady: boolean;
  privyAuthenticated: boolean;
  privyAddress: Address | null;
  privyEmail: string | null;
  privyLogin: (() => void) | null;
  privyLogout: (() => Promise<void>) | null;
  privyProviderGetter: (() => Promise<Eip1193Provider | null>) | null;
  privySwitchChain: ((targetChainId: number) => Promise<boolean>) | null;
}) {
  const router = useRouter();
  const [serverSession, setServerSession] = useState<ServerSessionState | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [chainId, setChainId] = useState<number | null>(ME_CHAIN_ID);
  const [mecBalance, setMecBalance] = useState('0.00');
  const [tUsdtBalance, setTUsdtBalance] = useState('0.00');
  const [mainnetUsdtBalance, setMainnetUsdtBalance] = useState('0.00');
  const [mainnetUsdcBalance, setMainnetUsdcBalance] = useState('0.00');
  const [mainnetMecBalance, setMainnetMecBalance] = useState('0.0000');
  const [legacyMainnetUsdtBalance, setLegacyMainnetUsdtBalance] = useState('0.00');
  const [managedMeAddress, setManagedMeAddress] = useState<string | null>(null);
  const [managedMeUsdtBalance, setManagedMeUsdtBalance] = useState('0.00');
  const [managedMeMecBalance, setManagedMeMecBalance] = useState('0.0000');
  const [managedMeGasSponsored, setManagedMeGasSponsored] = useState(false);
  const [currency, setCurrency] = useState<DisplayCurrency>('USD');
  const [fx, setFx] = useState<FxRatesSnapshot>(DEFAULT_FX);
  const [hideBalances, setHideBalances] = useState(false);
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const pathname = usePathname();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const syncedPrivyAddrRef = useRef<string | null>(null);
  const signingOutRef = useRef(false);
  const signedOutOnceRef = useRef(false);

  // Clear transient status notices on route navigation and auto-dismiss after 6s
  useEffect(() => {
    setStatusMessage(null);
  }, [pathname]);

  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 6000);
    return () => clearTimeout(t);
  }, [statusMessage]);

  // 1. Hydrate persisted HttpOnly session cookie on initial load
  useEffect(() => {
    let alive = true;
    fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => r.json())
      .then((data) => {
        if (
          alive &&
          !signingOutRef.current &&
          !signedOutOnceRef.current &&
          data?.authenticated &&
          data?.session
        ) {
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

  // 2. Reconcile stale Privy cookie: if HttpOnly cookie says provider === 'privy'
  //    but Privy itself reports ready && !authenticated, purge the stale cookie immediately.
  useEffect(() => {
    if (
      privyConfigured &&
      privyReady &&
      !privyAuthenticated &&
      serverSession?.provider === 'privy'
    ) {
      syncedPrivyAddrRef.current = null;
      setServerSession(null);
      fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      }).catch(() => {});
    }
  }, [privyConfigured, privyReady, privyAuthenticated, serverSession]);

  // 3. Auto-sync ONLY explicitly authenticated Privy logins into our signed HttpOnly cookie
  useEffect(() => {
    if (
      signingOut ||
      signingOutRef.current ||
      !privyReady ||
      !privyAuthenticated ||
      !privyAddress ||
      syncedPrivyAddrRef.current === privyAddress
    ) {
      return;
    }
    syncedPrivyAddrRef.current = privyAddress;
    signedOutOnceRef.current = false;
    fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        provider: 'privy',
        address: privyAddress,
        email: privyEmail,
      }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (!signingOutRef.current && data?.ok && data?.session) {
          setServerSession(data.session as ServerSessionState);
        }
      })
      .catch(() => {});
  }, [signingOut, privyReady, privyAuthenticated, privyAddress, privyEmail]);

  const activePrivyAddress =
    !signingOut && privyReady && privyAuthenticated ? privyAddress : null;
  const activePrivyEmail =
    !signingOut && privyReady && privyAuthenticated ? privyEmail : null;
  const activeServerSession = signingOut
    ? null
    : privyConfigured &&
        privyReady &&
        !privyAuthenticated &&
        serverSession?.provider === 'privy'
      ? null
      : serverSession;

  const address: Address | null = activePrivyAddress
    ? activePrivyAddress
    : activeServerSession?.address
      ? (activeServerSession.address as Address)
      : null;

  const authMode: WalletContextValue['authMode'] = activePrivyAddress
    ? 'privy'
    : activeServerSession?.provider || 'none';

  const email = activePrivyEmail || activeServerSession?.email || null;
  const verifiedSignature = Boolean(
    activePrivyAddress || activeServerSession?.verifiedSignature
  );

  const meIdLabel = useMemo(() => {
    if (!address) return 'Preview Mode · Sign In';
    if (activeServerSession?.meId) return `ME ID #${activeServerSession.meId}`;
    return `MEID:${address.slice(2, 6).toUpperCase()}:${address.slice(-4).toUpperCase()}`;
  }, [address, activeServerSession]);

  // Fetch live USDT/NGN & FX quotes on load + auto-refresh every 60s
  useEffect(() => {
    let alive = true;
    const pullFx = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      fetch('/api/fx', { cache: 'no-store' })
        .then((r) => r.json())
        .then((data) => {
          if (alive && data?.rates?.NGN) {
            setFx({
              base: 'USD',
              rates: data.rates,
              mecUsdPrice: data.mecUsdPrice || 1,
              switchOnrampRate:
                typeof data.switchOnrampRate === 'number'
                  ? data.switchOnrampRate
                  : undefined,
              switchOfframpRate:
                typeof data.switchOfframpRate === 'number'
                  ? data.switchOfframpRate
                  : undefined,
              source: data.source || 'live-market',
              updatedAt: data.updatedAt || new Date().toISOString(),
            });
          }
        })
        .catch(() => {});
    };

    pullFx();
    const timer = window.setInterval(pullFx, 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  // Hydrate persisted wallet activities on sign-in / reload
  useEffect(() => {
    if (!address || authMode === 'guest') return;
    const saved = readStoredActivities(address);
    if (saved.length > 0) {
      setActivities((prev) => mergeActivityLists(prev, saved));
    }
  }, [address, authMode]);

  const refreshBalances = useCallback(async () => {
    if (!address || authMode === 'guest') return;

    const readTestnet = async () => {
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
        // Keep display balance if testnet RPC read fails
      }
    };

    const readMainnet = async () => {
      try {
        // Use stable address-first scope so Privy email hydration never flips localStorage wallet keys
        const accountScope = (address || email || '').trim().toLowerCase();
        const clearManaged = () => {
          setManagedMeAddress(null);
          setManagedMeUsdtBalance('0.00');
          setManagedMeMecBalance('0.0000');
          setManagedMeGasSponsored(false);
        };

        let selfCustodyAddr: string | null = null;
        if (accountScope) {
          try {
            const clientWallet = await loadOrCreateBrowserMeWallet(accountScope);
            selfCustodyAddr = clientWallet.meAddress;
            setManagedMeAddress(selfCustodyAddr);

            const selfRes = await fetch(
              `/api/me/account?meAddress=${encodeURIComponent(selfCustodyAddr)}`,
              { cache: 'no-store' }
            );
            const selfData = (await selfRes.json()) as {
              ok?: boolean;
              live?: boolean;
              mainnet?: { usdt?: string; usdc?: string; mec?: string };
              txs?: ActivityEntry[];
            };
            if (selfRes.ok && selfData?.ok && selfData.live && selfData.mainnet) {
              const u = selfData.mainnet.usdt || '0.00';
              const m = selfData.mainnet.mec || '0.0000';
              setManagedMeUsdtBalance(u);
              setManagedMeMecBalance(m);
              // Keep Overview and Withdraw 100% unified on the spendable self-custodial ME wallet!
              setMainnetUsdtBalance(u);
              if (typeof selfData.mainnet.usdc === 'string') {
                setMainnetUsdcBalance(selfData.mainnet.usdc);
              }
              setMainnetMecBalance(m);
              setManagedMeGasSponsored(true);
            }
            if (selfRes.ok && selfData?.ok && Array.isArray(selfData.txs) && selfData.txs.length > 0) {
              setActivities((prev) => {
                const merged = mergeActivityLists(prev, selfData.txs!);
                writeStoredActivities(address, merged);
                return merged;
              });
            }
          } catch {
            clearManaged();
          }
        } else {
          clearManaged();
        }

        // Also check legacy Privy-derived ME address separately so older funds are visible without confusing spendable balance
        const res = await fetch(
          `/api/me/account?wallet=${encodeURIComponent(address)}`,
          { cache: 'no-store' }
        );
        const data = (await res.json()) as {
          ok?: boolean;
          live?: boolean;
          mainnet?: { usdt?: string; usdc?: string; mec?: string };
          txs?: ActivityEntry[];
        };
        if (res.ok && data?.ok && data.live && data.mainnet) {
          const legacyUsdt = data.mainnet.usdt || '0.00';
          setLegacyMainnetUsdtBalance(legacyUsdt);
          if (!selfCustodyAddr) {
            setMainnetUsdtBalance(legacyUsdt);
            if (typeof data.mainnet.usdc === 'string') {
              setMainnetUsdcBalance(data.mainnet.usdc);
            }
            if (typeof data.mainnet.mec === 'string') {
              setMainnetMecBalance(data.mainnet.mec);
            }
          }
        }
        if (res.ok && data?.ok && Array.isArray(data.txs) && data.txs.length > 0) {
          setActivities((prev) => {
            const merged = mergeActivityLists(prev, data.txs!);
            writeStoredActivities(address, merged);
            return merged;
          });
        }
      } catch {
        // Keep last known mainnet balance on transient blip
      }
    };

    await Promise.allSettled([readTestnet(), readMainnet()]);
  }, [address, email, authMode]);

  useEffect(() => {
    void refreshBalances();
    if (!address || authMode === 'guest') return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      void refreshBalances();
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [
    address,
    authMode,
    activeServerSession?.address,
    activeServerSession?.email,
    refreshBalances,
  ]);

  const ensureMeNetwork = useCallback(async (): Promise<boolean> => {
    if (authMode === 'privy' && privySwitchChain) {
      try {
        const ok = await privySwitchChain(ME_CHAIN_ID);
        if (ok) {
          setChainId(ME_CHAIN_ID);
          return true;
        }
      } catch {
        // Fall through to EIP-1193 provider switch
      }
    }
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
    } catch (switchErr) {
      const code = (switchErr as { code?: number })?.code;
      const msg = String((switchErr as { message?: string })?.message || '');
      const isMissingChain =
        code === 4902 || /unrecognized chain|not been added/i.test(msg);
      if (!isMissingChain) {
        setStatusMessage(
          code === 4001
            ? 'Network switch cancelled. Switch to ME Network to continue.'
            : 'Please switch your wallet to ME Network Testnet (Chain ID 400).'
        );
        return false;
      }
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
  }, [authMode, privyProviderGetter, privySwitchChain]);

  const ensureMeMainnet = useCallback(async (): Promise<boolean> => {
    if (authMode === 'privy' && privySwitchChain) {
      try {
        const ok = await privySwitchChain(ME_MAINNET_CHAIN_ID);
        if (ok) {
          setChainId(ME_MAINNET_CHAIN_ID);
          return true;
        }
      } catch {
        // Fall through to EIP-1193 provider switch
      }
    }
    const provider =
      authMode === 'privy' && privyProviderGetter
        ? await privyProviderGetter()
        : getInjectedEthereum();
    if (!provider) return false;
    try {
      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: ME_MAINNET_CHAIN_ID_HEX }],
      });
      setChainId(ME_MAINNET_CHAIN_ID);
      return true;
    } catch (switchErr) {
      const code = (switchErr as { code?: number })?.code;
      const msg = String((switchErr as { message?: string })?.message || '');
      const isMissingChain =
        code === 4902 || /unrecognized chain|not been added/i.test(msg);
      if (!isMissingChain) {
        setStatusMessage(
          code === 4001
            ? 'Network switch cancelled. Switch to ME Network Mainnet to continue.'
            : 'Please switch your wallet to ME Network Mainnet (Chain ID 2404).'
        );
        return false;
      }
      try {
        await provider.request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId: ME_MAINNET_CHAIN_ID_HEX,
              chainName: 'ME Network Mainnet',
              nativeCurrency: { name: 'Meta Earth Coin', symbol: 'MEC', decimals: 18 },
              rpcUrls: [getBrowserRpcUrl('mainnet')],
              blockExplorerUrls: [ME_MAINNET_EXPLORER_URL],
            },
          ],
        });
        setChainId(ME_MAINNET_CHAIN_ID);
        return true;
      } catch {
        setStatusMessage('Please switch your wallet to ME Network Mainnet (Chain ID 2404).');
        return false;
      }
    }
  }, [authMode, privyProviderGetter, privySwitchChain]);

  const ensureBscMainnet = useCallback(async (): Promise<boolean> => {
    if (authMode === 'privy' && privySwitchChain) {
      try {
        const ok = await privySwitchChain(BSC_MAINNET_CHAIN_ID);
        if (ok) {
          setChainId(BSC_MAINNET_CHAIN_ID);
          return true;
        }
      } catch {
        // Fall through to EIP-1193 provider switch
      }
    }
    const provider =
      authMode === 'privy' && privyProviderGetter
        ? await privyProviderGetter()
        : getInjectedEthereum();
    if (!provider) return false;
    const bscHex = `0x${BSC_MAINNET_CHAIN_ID.toString(16)}`;
    try {
      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: bscHex }],
      });
      setChainId(BSC_MAINNET_CHAIN_ID);
      return true;
    } catch (switchErr) {
      const code = (switchErr as { code?: number })?.code;
      const msg = String((switchErr as { message?: string })?.message || '');
      const isMissingChain =
        code === 4902 || /unrecognized chain|not been added/i.test(msg);
      if (!isMissingChain) {
        setStatusMessage(
          code === 4001
            ? 'Network switch cancelled. Switch to BNB Smart Chain to bridge.'
            : 'Please switch your wallet to BNB Smart Chain (Chain ID 56).'
        );
        return false;
      }
      try {
        await provider.request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId: bscHex,
              chainName: 'BNB Smart Chain',
              nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
              rpcUrls: [BSC_MAINNET_RPC_URL],
              blockExplorerUrls: [BSC_EXPLORER_URL],
            },
          ],
        });
        setChainId(BSC_MAINNET_CHAIN_ID);
        return true;
      } catch {
        setStatusMessage('Please switch your wallet to BNB Smart Chain (Chain ID 56).');
        return false;
      }
    }
  }, [authMode, privyProviderGetter, privySwitchChain]);

  // Keep local chainId state synced with external wallet network switches (e.g. BSC <-> ME)
  useEffect(() => {
    const eth = getInjectedEthereum();
    if (!eth?.on || !eth?.removeListener) return;
    const handleChainChanged = (hexId: unknown) => {
      if (typeof hexId === 'string') {
        const parsed = parseInt(hexId, 16);
        if (Number.isFinite(parsed)) setChainId(parsed);
      }
    };
    eth.on('chainChanged', handleChainChanged);
    return () => {
      eth.removeListener?.('chainChanged', handleChainChanged);
    };
  }, []);

  /**
   * Real cryptographic EIP-191 Sign-In with Ethereum (SIWE) wallet login:
   * 1. Requests accounts from MetaMask / ME Wallet.
   * 2. Fetches a server-signed challenge nonce from GET /api/auth/nonce.
   * 3. Asks the wallet to sign the human-readable challenge (0 gas).
   * 4. Verifies the signature server-side with viem verifyMessage & sets HttpOnly cookie.
   */
  const connectInjectedWallet = useCallback(async (): Promise<boolean> => {
    signingOutRef.current = false;
    signedOutOnceRef.current = false;
    setSigningOut(false);
    const eth = getInjectedEthereum();
    if (!eth) {
      await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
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
        { cache: 'no-store', credentials: 'same-origin' }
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
        credentials: 'same-origin',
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
      setStatusMessage(formatWalletError(err, 'Wallet sign-in cancelled.'));
      return false;
    }
  }, [ensureMeNetwork]);

  const signInWithEmail = useCallback(
    async (rawEmail: string): Promise<{ ok: boolean; error?: string }> => {
      signingOutRef.current = false;
      signedOutOnceRef.current = false;
      setSigningOut(false);
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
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
    signingOutRef.current = false;
    signedOutOnceRef.current = false;
    setSigningOut(false);
    if (privyConfigured && privyLogin) {
      privyLogin();
    } else {
      setStatusMessage(
        'Set NEXT_PUBLIC_PRIVY_APP_ID to enable Google OAuth popup — or sign in with Email / MetaMask below.'
      );
    }
  }, [privyConfigured, privyLogin]);

  const enterGuestDemo = useCallback(async () => {
    signingOutRef.current = false;
    signedOutOnceRef.current = false;
    setSigningOut(false);
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ provider: 'guest' }),
    });
    const data = await res.json();
    if (data?.ok && data?.session) {
      setServerSession(data.session as ServerSessionState);
    }
    setStatusMessage('Sandbox Demo session active (persists across refreshes).');
  }, []);

  const disconnect = useCallback(async () => {
    signingOutRef.current = true;
    signedOutOnceRef.current = true;
    syncedPrivyAddrRef.current = null;
    setSigningOut(true);
    setServerSession(null);
    setMecBalance('0.00');
    setTUsdtBalance('0.00');
    setMainnetUsdtBalance('0.00');
    setMainnetUsdcBalance('0.00');
    setMainnetMecBalance('0.0000');
    setLegacyMainnetUsdtBalance('0.00');
    setManagedMeAddress(null);
    setManagedMeUsdtBalance('0.00');
    setManagedMeMecBalance('0.0000');
    setManagedMeGasSponsored(false);
    setActivities([]);
    setStatusMessage(null);

    try {
      await Promise.allSettled([
        fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
        }),
        privyLogout ? privyLogout() : Promise.resolve(),
      ]);
    } finally {
      signingOutRef.current = false;
      setSigningOut(false);
      router.replace('/');
      router.refresh();
    }
  }, [privyLogout, router]);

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

  const getMeMainnetWalletClient = useCallback(async () => {
    if (!address || authMode === 'guest' || authMode === 'email') return null;
    const provider =
      authMode === 'privy' && privyProviderGetter
        ? await privyProviderGetter()
        : getInjectedEthereum();
    if (!provider) return null;
    return createWalletClient({
      account: address,
      chain: meNetworkMainnet,
      transport: custom(provider),
    });
  }, [address, authMode, privyProviderGetter]);

  const getBscWalletClient = useCallback(async () => {
    if (!address || authMode === 'guest' || authMode === 'email') return null;
    const provider =
      authMode === 'privy' && privyProviderGetter
        ? await privyProviderGetter()
        : getInjectedEthereum();
    if (!provider) return null;
    return createWalletClient({
      account: address,
      chain: bscMainnetChain,
      transport: custom(provider),
    });
  }, [address, authMode, privyProviderGetter]);

  const addActivity = useCallback(
    (entry: Omit<ActivityEntry, 'id' | 'timestampIso'>) => {
      const created: ActivityEntry = sanitizeActivityEntry({
        ...entry,
        id: `act-${Date.now().toString(36)}`,
        timestampIso: new Date().toISOString(),
      });
      setActivities((prev) => {
        const next = mergeActivityLists(prev, [created]);
        if (address && authMode !== 'guest') {
          writeStoredActivities(address, next);
        }
        return next;
      });
    },
    [address, authMode]
  );

  const getBrowserMeWallet = useCallback(async (): Promise<ClientMeWallet | null> => {
    const scope = (address || email || '').trim().toLowerCase();
    if (!scope || authMode === 'guest') return null;
    return loadOrCreateBrowserMeWallet(scope);
  }, [address, email, authMode]);

  const exportBrowserMeKey = useCallback((): string | null => {
    const scope = (address || email || '').trim().toLowerCase();
    if (!scope || authMode === 'guest') return null;
    return getBrowserMePrivateKey(scope);
  }, [address, email, authMode]);

  const importBrowserMeKey = useCallback(
    async (
      privateKeyInput: string
    ): Promise<{ ok: boolean; meAddress?: string; error?: string }> => {
      const scope = (address || email || '').trim().toLowerCase();
      if (!scope || authMode === 'guest') {
        return { ok: false, error: 'Sign in first to import your ME Network wallet.' };
      }
      try {
        const imported = await importBrowserMeWallet(scope, privateKeyInput);
        setManagedMeAddress(imported.meAddress);
        await refreshBalances();
        return { ok: true, meAddress: imported.meAddress };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Invalid private key.',
        };
      }
    },
    [email, address, authMode, refreshBalances]
  );

  return (
    <WalletContext.Provider
      value={{
        address,
        email,
        meIdLabel,
        authMode,
        verifiedSignature,
        sessionLoading: sessionLoading || (privyConfigured && !privyReady),
        privyConfigured,
        chainId,
        mecBalance,
        tUsdtBalance,
        mainnetUsdtBalance,
        mainnetUsdcBalance,
        mainnetMecBalance,
        legacyMainnetUsdtBalance,
        managedMeAddress,
        managedMeUsdtBalance,
        managedMeMecBalance,
        managedMeGasSponsored,
        getBrowserMeWallet,
        exportBrowserMeKey,
        importBrowserMeKey,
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
        ensureMeMainnet,
        ensureBscMainnet,
        getWalletClient,
        getMeMainnetWalletClient,
        getBscWalletClient,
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
  const router = useRouter();
  const pathname = usePathname();
  const { ready, authenticated, user, logout } = usePrivy();
  const { wallets } = useWallets();
  const [loggedOutLocally, setLoggedOutLocally] = useState(false);

  // Release the local logout latch once Privy itself confirms unauthenticated state
  useEffect(() => {
    if (!authenticated) {
      setLoggedOutLocally(false);
    }
  }, [authenticated]);

  const { login } = useLogin({
    onComplete: () => {
      setLoggedOutLocally(false);
      if (pathname === '/') {
        router.push('/app');
      }
    },
  });

  const isPrivyAuthed = Boolean(ready && authenticated && user && !loggedOutLocally);

  // CRITICAL: Only select a wallet when Privy is explicitly authenticated.
  // useWallets() detects injected browser wallets (e.g. MetaMask) even while
  // signed out — never leak an unauthenticated wallet into the header or session.
  const activeWallet = useMemo(() => {
    if (!isPrivyAuthed || !user) return null;
    const linkedAddr = user.wallet?.address?.toLowerCase();
    if (linkedAddr) {
      const matched = wallets.find(
        (w) => w.address.toLowerCase() === linkedAddr
      );
      if (matched) return matched;
    }
    return (
      wallets.find((w) => w.walletClientType === 'privy') ||
      wallets[0] ||
      null
    );
  }, [isPrivyAuthed, user, wallets]);

  const privyAddress = isPrivyAuthed
    ? ((activeWallet?.address || user?.wallet?.address || null) as Address | null)
    : null;
  const privyEmail = isPrivyAuthed
    ? user?.google?.email || user?.email?.address || null
    : null;

  const handlePrivyLogin = useCallback(() => {
    setLoggedOutLocally(false);
    login();
  }, [login]);

  const handlePrivyLogout = useCallback(async () => {
    setLoggedOutLocally(true);
    for (const w of wallets) {
      try {
        if (typeof w.disconnect === 'function') {
          w.disconnect();
        }
      } catch {
        // Ignore wallet-level disconnect errors
      }
    }
    if (authenticated) {
      await logout();
    }
  }, [authenticated, logout, wallets]);

  const getPrivyProvider = useCallback(async (): Promise<Eip1193Provider | null> => {
    if (!isPrivyAuthed || !activeWallet) return null;
    try {
      const p = await activeWallet.getEthereumProvider();
      return p as unknown as Eip1193Provider;
    } catch {
      return null;
    }
  }, [isPrivyAuthed, activeWallet]);

  const switchPrivyChain = useCallback(
    async (targetChainId: number): Promise<boolean> => {
      if (!isPrivyAuthed || !activeWallet) return false;
      try {
        await activeWallet.switchChain(targetChainId);
        return true;
      } catch {
        return false;
      }
    },
    [isPrivyAuthed, activeWallet]
  );

  return (
    <CoreWalletProvider
      privyConfigured={true}
      privyReady={ready}
      privyAuthenticated={isPrivyAuthed}
      privyAddress={privyAddress}
      privyEmail={privyEmail}
      privyLogin={handlePrivyLogin}
      privyLogout={handlePrivyLogout}
      privyProviderGetter={getPrivyProvider}
      privySwitchChain={switchPrivyChain}
    >
      {children}
    </CoreWalletProvider>
  );
}

export function TekPayWalletProvider({ children }: { children: ReactNode }) {
  const privyAppId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
  const privyChain = useMemo(() => getPrivyMeChain(), []);
  const privyMainnetChain = useMemo(() => getPrivyMeMainnetChain(), []);

  if (privyAppId) {
    return (
      <PrivyProvider
        appId={privyAppId}
        config={{
          loginMethods: ['google', 'email', 'wallet'],
          defaultChain: privyChain,
          supportedChains: [privyMainnetChain, privyChain, bscMainnetChain],
          embeddedWallets: {
            ethereum: {
              createOnLogin: 'users-without-wallets',
            },
          },
          appearance: {
            theme: 'light',
            accentColor: '#0d1117',
            logo: '/icon.svg',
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
      privyReady={true}
      privyAuthenticated={false}
      privyAddress={null}
      privyEmail={null}
      privyLogin={null}
      privyLogout={null}
      privyProviderGetter={null}
      privySwitchChain={null}
    >
      {children}
    </CoreWalletProvider>
  );
}
