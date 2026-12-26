'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Search,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useTekPayWallet } from '@/components/wallet-provider';
import {
  ReceiptModal,
  type ReceiptModalData,
} from '@/components/receipt-modal';
import { InlineCryptoDepositCard } from '@/components/workspace/ask-bank-cards';
import {
  InlineMetaEarthBridgePanel,
  type DepositCryptoChain,
} from '@/components/workspace/me-bridge-panel';
import {
  SwitchLiveOfframpCard,
  SwitchLiveOnrampCard,
} from '@/components/workspace/switch-rails';
import type { NigerianBank, NubanResolutionResult } from '@/lib/banks';
import { formatNgnRate } from '@/lib/fx';
import { parseMeBridgeDestination } from '@/lib/me-bridge';
import { signBrowserMsgBankSend } from '@/lib/me-client-wallet';
import { explorerTxUrl, isContractsDeployed } from '@/lib/me-network';
import { lockBankCashoutEscrowOnChain } from '@/lib/onchain-escrow';
import { sendP2POnChain } from '@/lib/onchain-p2p';
import { formatWalletError } from '@/lib/wallet-errors';
import { openPaystackInApp } from '@/lib/paystack-inline';

interface PaystackDepositSession {
  reference: string;
  accessCode: string;
  authorizationUrl: string;
  paystackMode: 'test' | 'live';
  amountNgn: number;
  token: 'tUSDT' | 'MEC';
  tokenAmount: string;
}

interface DepositSettlement {
  reference: string;
  amountNgn: number;
  token: 'tUSDT' | 'MEC';
  tokenAmount: string;
  mintTxHash?: string;
  gasDripAmountMec?: string;
  channel?: string;
  settledAtIso?: string;
}

interface CashoutSettlement {
  reference: string;
  recipientCode: string;
  amountNgn: number;
  bankName: string;
  accountName: string;
  accountNumber?: string;
  lockTxHash: string;
  releaseTxHash?: string;
  settledAtIso?: string;
}

export interface BankTabPrefill {
  direction?: 'withdraw' | 'deposit';
  depositNgn?: string;
  withdrawAmount?: string;
  accountNumber?: string;
}

export function BankTab({
  mode,
  prefill,
}: {
  mode?: 'withdraw' | 'deposit';
  prefill?: BankTabPrefill | null;
} = {}) {
  const {
    address,
    email,
    authMode,
    mecBalance,
    tUsdtBalance,
    managedMeAddress,
    managedMeUsdtBalance,
    managedMeMecBalance,
    getBrowserMeWallet,
    fx,
    connectWithPrivy,
    ensureMeNetwork,
    getWalletClient,
    addActivity,
    refreshBalances,
  } = useTekPayWallet();
  const [direction, setDirection] = useState<'withdraw' | 'deposit'>(
    mode ?? prefill?.direction ?? 'withdraw'
  );
  const activeDirection: 'withdraw' | 'deposit' = mode ?? direction;
  const hasRealWallet = Boolean(address && authMode !== 'guest');

  // Banks directory
  const [banks, setBanks] = useState<NigerianBank[]>([]);
  const [bankTotal, setBankTotal] = useState<number>(301);
  const [bankSearch, setBankSearch] = useState('');
  const [selectedBank, setSelectedBank] = useState<NigerianBank | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const bankBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (bankBoxRef.current && !bankBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropdownOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [dropdownOpen]);

  // Withdraw (Nigerian Bank OR Crypto Wallet)
  const [withdrawRail, setWithdrawRail] = useState<'bank' | 'wallet'>('bank');
  const [accountNumber, setAccountNumber] = useState(prefill?.accountNumber ?? '');
  const [resolving, setResolving] = useState(false);
  const [nubanResult, setNubanResult] = useState<NubanResolutionResult | null>(null);
  const [nubanError, setNubanError] = useState<string | null>(null);
  const [withdrawToken, setWithdrawToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [withdrawAmount, setWithdrawAmount] = useState(prefill?.withdrawAmount ?? '50');
  const [cashoutStep, setCashoutStep] = useState<string>('');
  const [cashoutError, setCashoutError] = useState<string | null>(null);
  const [cashoutReceipt, setCashoutReceipt] = useState<CashoutSettlement | null>(
    null
  );

  // Crypto Wallet withdrawal state
  const [cryptoDest, setCryptoDest] = useState('');
  const [cryptoMemo, setCryptoMemo] = useState('');
  const [cryptoAmount, setCryptoAmount] = useState('10');
  const [cryptoToken, setCryptoToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [cryptoBusy, setCryptoBusy] = useState(false);
  const [cryptoStep, setCryptoStep] = useState('');
  const [cryptoError, setCryptoError] = useState<string | null>(null);
  const [cryptoReceipt, setCryptoReceipt] = useState<{
    txHash: string;
    amount: string;
    token: 'USDT' | 'tUSDT' | 'MEC';
    recipient: string;
    network?: 'mainnet' | 'testnet';
  } | null>(null);

  // Deposit (Naira/Africa Bank & MoMo, Direct ME Network / BNB / TRON Crypto, OR Testnet)
  const [depositSource, setDepositSource] = useState<'naira' | 'crypto' | 'bridge'>('naira');
  const [bridgeInitialChain, setBridgeInitialChain] = useState<DepositCryptoChain>('me');
  const [depositNgn, setDepositNgn] = useState(prefill?.depositNgn ?? '5000');
  const [depositToken, setDepositToken] = useState<'tUSDT' | 'MEC'>('tUSDT');
  const [depositSession, setDepositSession] =
    useState<PaystackDepositSession | null>(null);
  const [depositReceipt, setDepositReceipt] =
    useState<DepositSettlement | null>(null);
  const [depositError, setDepositError] = useState<string | null>(null);
  const [receiptModal, setReceiptModal] = useState<ReceiptModalData | null>(null);
  const [busy, setBusy] = useState(false);

  // Dual-mode Live (Switch) vs Testnet (Paystack) Naira rails
  const [switchConfig, setSwitchConfig] = useState<{
    configured: boolean;
    autoBridgeReady: boolean;
  }>({ configured: false, autoBridgeReady: false });
  const [nairaRailMode, setNairaRailMode] = useState<'live' | 'testnet'>('live');
  const showLiveSwitch = switchConfig.configured && nairaRailMode === 'live';
  const useMainnetMeWallet = nairaRailMode === 'live' && Boolean(managedMeAddress);

  useEffect(() => {
    fetch('/api/switch/config', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (data?.ok) {
          setSwitchConfig({
            configured: Boolean(data.configured),
            autoBridgeReady: Boolean(data.autoBridgeReady),
          });
        }
      })
      .catch(() => {});
  }, []);

  // Support deep link ?tab=bank&rail=bridge(&chain=tron)&mode=testnet
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const rail = params.get('rail');
    if (params.get('mode') === 'testnet') {
      setNairaRailMode('testnet');
    }
    if (params.get('chain') === 'tron') {
      setBridgeInitialChain('tron');
    } else if (params.get('chain') === 'bsc') {
      setBridgeInitialChain('bsc');
    } else if (params.get('chain') === 'me') {
      setBridgeInitialChain('me');
    }
    if (rail === 'bridge') {
      setDirection('deposit');
      setDepositSource('bridge');
    } else if (rail === 'crypto') {
      setDirection('deposit');
      setDepositSource('crypto');
    } else if (params.get('direction') === 'deposit') {
      setDirection('deposit');
    }
  }, []);

  // Auto-verify Paystack redirect callback (?tab=bank&reference=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const psRef = url.searchParams.get('reference') || url.searchParams.get('trxref');
    if (!psRef) return;

    setDirection('deposit');
    setNairaRailMode('testnet');
    url.searchParams.delete('reference');
    url.searchParams.delete('trxref');
    window.history.replaceState({}, '', url.pathname + url.search);

    setBusy(true);
    fetch('/api/paystack/deposit/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference: psRef }),
    })
      .then((r) => r.json())
      .then(async (data) => {
        if (!data.ok) {
          setDepositError(data.error || 'Could not verify Paystack payment.');
          return;
        }
        setDepositReceipt({
          reference: data.reference,
          amountNgn: data.amountNgn,
          token: data.token,
          tokenAmount: data.tokenAmount,
          mintTxHash: data.mintTxHash,
          gasDripAmountMec: data.gasDripAmountMec,
          channel: data.channel,
        });
        addActivity({
          title: `Paystack Deposit (${data.reference})`,
          subtitle: `₦${Number(data.amountNgn).toLocaleString('en-US')} → ME Network Testnet`,
          amountLabel: `+${data.tokenAmount} ${data.token}`,
          direction: 'in',
          status: data.onChainMinted ? 'Settled' : 'Sandbox Settled',
          txHash: data.mintTxHash,
        });
        await refreshBalances();
      })
      .catch(() => {
        setDepositError('Network error verifying Paystack deposit.');
      })
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!prefill) return;
    if (prefill.direction) setDirection(prefill.direction);
    if (prefill.depositNgn) setDepositNgn(prefill.depositNgn);
    if (prefill.withdrawAmount) setWithdrawAmount(prefill.withdrawAmount);
    if (prefill.accountNumber) setAccountNumber(prefill.accountNumber);
  }, [prefill]);

  useEffect(() => {
    fetch('/api/banks')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.banks)) {
          setBanks(data.banks);
          setBankTotal(data.totalCount || data.banks.length);
          const defaultBank =
            data.banks.find((b: NigerianBank) => /gtbank|guaranty/i.test(b.name)) ||
            data.banks[0];
          if (defaultBank) setSelectedBank(defaultBank);
        }
      })
      .catch(() => {});
  }, []);

  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return banks.slice(0, 40);
    return banks
      .filter(
        (b) =>
          b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [banks, bankSearch]);

  async function resolveNuban(override?: { bank: NigerianBank; account: string }) {
    const targetBank = override?.bank ?? selectedBank;
    const targetAccount = override?.account ?? accountNumber;
    if (!targetBank || targetAccount.length !== 10) return;
    setNubanError(null);
    setNubanResult(null);
    setResolving(true);
    try {
      const res = await fetch('/api/banks/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountNumber: targetAccount,
          bankCode: targetBank.code,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setNubanError(data.error || 'Could not verify NUBAN account.');
      } else {
        setNubanResult(data as NubanResolutionResult);
      }
    } catch {
      setNubanError('Network error resolving account.');
    } finally {
      setResolving(false);
    }
  }

  function fillPaystackTestAccount() {
    const testBank =
      banks.find((b) => b.code === '001') || {
        name: 'Paystack Test Bank (Sandbox · 0001234567)',
        code: '001',
        slug: 'paystack-test-bank',
      };
    setSelectedBank(testBank);
    setBankSearch(testBank.name);
    setDropdownOpen(false);
    setAccountNumber('0001234567');
    void resolveNuban({ bank: testBank, account: '0001234567' });
  }

  const withdrawNum = Math.max(0, Number(withdrawAmount) || 0);
  const ngnReceive = Math.round(withdrawNum * fx.rates.NGN);

  async function executeOnChainCashout() {
    if (!nubanResult || !selectedBank || withdrawNum <= 0) return;
    if (!hasRealWallet || !address) {
      connectWithPrivy();
      return;
    }

    setBusy(true);
    setCashoutError(null);
    setCashoutReceipt(null);
    setCashoutStep('Switching to ME Network…');
    try {
      await ensureMeNetwork();
      const walletClient = await getWalletClient();
      if (!walletClient) {
        throw new Error('Wallet client unavailable. Reconnect and try again.');
      }

      const { orderId, lockTxHash } = await lockBankCashoutEscrowOnChain({
        walletClient,
        account: address,
        token: withdrawToken,
        tokenAmount: withdrawNum,
        bankCode: selectedBank.code,
        accountNumber: nubanResult.accountNumber,
        onStatus: setCashoutStep,
      });

      setCashoutStep('Registering Paystack payout…');
      const res = await fetch('/api/paystack/cashout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          lockTxHash,
          amountNgn: ngnReceive,
          token: withdrawToken,
          tokenAmount: withdrawNum.toFixed(2),
          bankCode: selectedBank.code,
          bankName: selectedBank.name,
          accountNumber: nubanResult.accountNumber,
          accountName: nubanResult.accountName,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not settle Paystack cashout.');
      }

      setCashoutReceipt({
        reference: data.reference,
        recipientCode: data.recipientCode,
        amountNgn: ngnReceive,
        bankName: selectedBank.name,
        accountName: nubanResult.accountName,
        accountNumber: nubanResult.accountNumber,
        lockTxHash: data.lockTxHash,
        releaseTxHash: data.releaseTxHash,
        settledAtIso: data.settledAtIso || new Date().toISOString(),
      });
      addActivity({
        title: `Bank Payout → ${nubanResult.accountName}`,
        subtitle: `${selectedBank.name} · ₦${ngnReceive.toLocaleString('en-US')}`,
        amountLabel: `-${withdrawNum.toFixed(2)} ${withdrawToken}`,
        direction: 'out',
        status: 'Settled',
        txHash: data.lockTxHash,
      });
      await refreshBalances();
    } catch (err) {
      setCashoutError(
        formatWalletError(
          err,
          'Bank payout transaction could not be completed.'
        )
      );
    } finally {
      setBusy(false);
      setCashoutStep('');
    }
  }

  async function executeCryptoWithdraw() {
    setCryptoError(null);
    setCryptoReceipt(null);
    const parsedDest = parseMeBridgeDestination(cryptoDest);
    if (!parsedDest.ok) {
      setCryptoError('Enter a valid destination wallet address (0x… or me1…).');
      return;
    }
    const amt = Number(cryptoAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setCryptoError('Enter an amount greater than zero.');
      return;
    }
    if (!address || authMode === 'guest') {
      connectWithPrivy();
      return;
    }

    setCryptoBusy(true);
    setCryptoStep(
      useMainnetMeWallet
        ? 'Signing ME Network Mainnet transfer…'
        : 'Confirm withdrawal in wallet…'
    );
    try {
      // In Live mode with TekPay's self-custodial browser ME Network wallet, sign locally & broadcast!
      if (useMainnetMeWallet) {
        const mainnetToken = cryptoToken === 'MEC' ? 'MEC' : 'USDT';
        const avail =
          mainnetToken === 'MEC'
            ? Number(managedMeMecBalance) || 0
            : Number(managedMeUsdtBalance) || 0;
        if (mainnetToken === 'USDT' && amt > avail) {
          throw new Error(`Insufficient ME Network USDT. Available: ${avail.toFixed(2)} USDT.`);
        }
        if (mainnetToken === 'MEC' && amt + 0.00015 > avail) {
          throw new Error(
            `Insufficient ME Network MEC (need ${amt} + 0.00015 gas). Available: ${avail.toFixed(4)} MEC.`
          );
        }
        const browserWallet = await getBrowserMeWallet();
        if (!browserWallet) {
          throw new Error('Could not access your browser ME Network wallet.');
        }

        const prepRes = await fetch('/api/me/tx/prepare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            senderMeAddress: browserWallet.meAddress,
            kind: 'send',
            sponsorGas: mainnetToken === 'USDT',
          }),
        });
        const prep = await prepRes.json();
        if (!prepRes.ok || !prep.ok) {
          throw new Error(prep.error || 'Could not prepare ME Network transfer.');
        }

        const txBytesBase64 = await signBrowserMsgBankSend({
          wallet: browserWallet,
          toMeAddress: parsedDest.dest.meAddress,
          denom: mainnetToken === 'MEC' ? 'umec' : 'uusdt',
          amountUnits: String(
            Math.round(amt * (mainnetToken === 'MEC' ? 1e8 : 1e6))
          ),
          accountNumber: BigInt(prep.accountNumber),
          sequence: BigInt(prep.sequence),
          memo: cryptoMemo.trim() || undefined,
        });

        const bcRes = await fetch('/api/me/tx/broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ txBytesBase64 }),
        });
        const bc = (await bcRes.json()) as {
          ok?: boolean;
          txHash?: string;
          error?: string;
        };
        if (!bcRes.ok || !bc.ok || !bc.txHash) {
          throw new Error(bc.error || 'ME Network transfer could not be broadcast.');
        }
        const toLabel = parsedDest.dest.meAddress;
        setCryptoReceipt({
          txHash: bc.txHash,
          amount: amt.toFixed(mainnetToken === 'MEC' ? 4 : 2),
          token: mainnetToken,
          recipient: toLabel,
          network: 'mainnet',
        });
        setCryptoAmount('');
        setCryptoMemo('');
        addActivity({
          title: `Send ${mainnetToken} (ME Mainnet)`,
          subtitle: `To ${toLabel.slice(0, 10)}…${toLabel.slice(-6)}`,
          amountLabel: `-${amt.toFixed(mainnetToken === 'MEC' ? 4 : 2)} ${mainnetToken}`,
          direction: 'out',
          status: 'Settled',
          txHash: bc.txHash,
          explorerUrl: explorerTxUrl(bc.txHash, 'mainnet'),
        });
        await refreshBalances();
        return;
      }

      const canSignOnChain = Boolean(
        (authMode === 'wallet' || authMode === 'privy') && isContractsDeployed()
      );
      if (canSignOnChain) {
        const onMe = await ensureMeNetwork();
        if (!onMe) {
          throw new Error('Switch your wallet to ME Network to withdraw.');
        }
      }
      const walletClient = await getWalletClient();
      if (!walletClient || !isContractsDeployed()) {
        throw new Error(
          'Connect MetaMask or a Privy wallet to withdraw tokens on-chain.'
        );
      }

      const res = await sendP2POnChain({
        walletClient,
        account: address,
        recipient: parsedDest.dest.hexAddress,
        token: cryptoToken,
        amount: amt,
        mode: 'direct',
        onStatus: (s) => setCryptoStep(s),
      });

      setCryptoReceipt({
        txHash: res.txHash,
        amount: amt.toFixed(cryptoToken === 'MEC' ? 4 : 2),
        token: cryptoToken,
        recipient: parsedDest.dest.hexAddress,
      });
      addActivity({
        title: `Withdraw ${cryptoToken}`,
        subtitle: `To ${parsedDest.dest.hexAddress.slice(0, 8)}…${parsedDest.dest.hexAddress.slice(-6)}`,
        amountLabel: `-${amt.toFixed(2)} ${cryptoToken}`,
        direction: 'out',
        status: 'Settled',
        txHash: res.txHash,
      });
      await refreshBalances();
    } catch (err) {
      setCryptoError(formatWalletError(err, 'Withdrawal could not be completed.'));
    } finally {
      setCryptoBusy(false);
      setCryptoStep('');
    }
  }

  const depNgnNum = Math.max(100, Number(depositNgn) || 0);
  const depTokenAmt =
    depositToken === 'MEC'
      ? Math.min(0.1, depNgnNum / fx.rates.NGN).toFixed(4)
      : (depNgnNum / fx.rates.NGN).toFixed(2);

  async function verifyPaystackDeposit(
    refOverride?: string,
    tokenOverride?: 'tUSDT' | 'MEC'
  ) {
    const ref = refOverride || depositSession?.reference;
    const tok = tokenOverride || depositSession?.token || depositToken;
    if (!ref) return;
    setBusy(true);
    setDepositError(null);
    try {
      const res = await fetch('/api/paystack/deposit/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference: ref,
          walletAddress: address || undefined,
          token: tok,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(
          data.error || 'Finish checkout on Paystack first, then verify.'
        );
      }
      setDepositReceipt({
        reference: data.reference,
        amountNgn: data.amountNgn,
        token: data.token,
        tokenAmount: data.tokenAmount,
        mintTxHash: data.mintTxHash,
        gasDripAmountMec: data.gasDripAmountMec,
        channel: data.channel,
        settledAtIso: data.settledAtIso || new Date().toISOString(),
      });
      addActivity({
        title: `Paystack Deposit (${data.reference})`,
        subtitle: `₦${Number(data.amountNgn).toLocaleString('en-US')} → ME Network Testnet`,
        amountLabel: `+${data.tokenAmount} ${data.token}`,
        direction: 'in',
        status: data.onChainMinted ? 'Settled' : 'Sandbox Settled',
        txHash: data.mintTxHash,
      });
      await refreshBalances();
    } catch (err) {
      setDepositError(
        err instanceof Error ? err.message : 'Unable to verify Paystack deposit.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function startPaystackDeposit() {
    if (!hasRealWallet || !address) {
      connectWithPrivy();
      return;
    }
    setBusy(true);
    setDepositError(null);
    setDepositReceipt(null);
    try {
      const res = await fetch('/api/paystack/deposit/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountNgn: depNgnNum,
          token: depositToken,
          walletAddress: address,
          email: email || undefined,
          returnPath: '/app?tab=deposit',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not initialize Paystack Checkout.');
      }
      const sess: PaystackDepositSession = {
        reference: data.reference,
        accessCode: data.accessCode,
        authorizationUrl: data.authorizationUrl,
        paystackMode: data.paystackMode || 'test',
        amountNgn: data.amountNgn,
        token: depositToken,
        tokenAmount: data.tokenAmount,
      };
      setDepositSession(sess);

      await openPaystackInApp({
        accessCode: sess.accessCode,
        fallbackUrl: sess.authorizationUrl,
        onSuccess: (ref) => {
          void verifyPaystackDeposit(ref || sess.reference, sess.token);
        },
        onCancel: () => {
          setBusy(false);
        },
        onError: (msg) => {
          setDepositError(msg);
          setBusy(false);
        },
      });
    } catch (err) {
      setDepositError(
        err instanceof Error ? err.message : 'Unable to start Paystack Checkout.'
      );
    } finally {
      setBusy(false);
    }
  }

  function renderRailModeHeader(context: 'deposit' | 'withdraw') {
    if (!switchConfig.configured) return null;
    const isLive = nairaRailMode === 'live';
    return (
      <div className="border-b border-[#f1f3f6] px-5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <span className="text-xs font-semibold text-[#0f172a]">
          {isLive
            ? context === 'deposit'
              ? 'Bank & Mobile Money (10 countries)'
              : 'Nigerian Bank Payout'
            : context === 'deposit'
              ? 'Testnet Deposit'
              : 'Testnet Payout'}
        </span>
        <div
          role="group"
          aria-label="Naira rail mode"
          className="inline-grid grid-cols-2 rounded-lg bg-[#eef1f5] p-0.5 text-[11.5px]"
        >
          <button
            type="button"
            aria-pressed={isLive}
            onClick={() => setNairaRailMode('live')}
            className={`rounded-md px-3 py-1 font-semibold transition-colors cursor-pointer ${
              isLive
                ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                : 'text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            Live
          </button>
          <button
            type="button"
            aria-pressed={!isLive}
            onClick={() => setNairaRailMode('testnet')}
            className={`rounded-md px-3 py-1 font-semibold transition-colors cursor-pointer ${
              !isLive
                ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                : 'text-[#525d6d] hover:text-[#0f172a]'
            }`}
          >
            Testnet
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Clean Single-Purpose Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            {activeDirection === 'deposit' ? 'Deposit' : 'Withdraw'}
          </h1>
          <p className="mt-0.5 text-xs text-[#525d6d] tabular-nums">
            {activeDirection === 'deposit'
              ? switchConfig.configured
                ? '10 African countries (Bank & MoMo), ME Network (MEC), BNB Chain, TRON, or Testnet'
                : `Naira, ME Network (MEC), BNB Chain, TRON, or Testnet · ${formatNgnRate(fx.rates.NGN)} / USD`
              : withdrawRail === 'wallet'
                ? useMainnetMeWallet
                  ? 'Send ME Network Mainnet USDT or MEC to any wallet'
                  : 'Send tUSDT or MEC to any external wallet'
                : showLiveSwitch
                  ? 'Instant payouts to any Nigerian bank'
                  : `${bankTotal} Nigerian banks · ${formatNgnRate(fx.rates.NGN)} / USD`}
          </p>
        </div>

        {!mode && (
          <div
            role="tablist"
            aria-label="Bank bridge direction"
            className="inline-grid grid-cols-2 w-full sm:w-auto rounded-xl bg-[#f3f5f8] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeDirection === 'withdraw'}
              onClick={() => setDirection('withdraw')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                activeDirection === 'withdraw'
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              <span className="whitespace-nowrap">Withdraw to Bank</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeDirection === 'deposit'}
              onClick={() => setDirection('deposit')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                activeDirection === 'deposit'
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="whitespace-nowrap">Deposit</span>
            </button>
          </div>
        )}
      </div>

      {/* WITHDRAW FLOW */}
      {activeDirection === 'withdraw' ? (
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="Withdraw destination"
            className="grid grid-cols-2 w-full sm:w-auto sm:inline-flex items-center rounded-xl bg-[#eef1f5] p-1 text-xs gap-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={withdrawRail === 'bank'}
              onClick={() => setWithdrawRail('bank')}
              className={`rounded-lg px-3.5 py-1.5 font-semibold text-center whitespace-nowrap transition-colors cursor-pointer ${
                withdrawRail === 'bank'
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              Nigerian Bank
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={withdrawRail === 'wallet'}
              onClick={() => setWithdrawRail('wallet')}
              className={`rounded-lg px-3.5 py-1.5 font-semibold text-center whitespace-nowrap transition-colors cursor-pointer ${
                withdrawRail === 'wallet'
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              Crypto Wallet
            </button>
          </div>

          {withdrawRail === 'wallet' ? (
            <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
              <div className="p-5 sm:p-6 space-y-4">
                <div>
                  <label
                    htmlFor="crypto-withdraw-dest"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Destination wallet (0x… or me1…)
                  </label>
                  <input
                    id="crypto-withdraw-dest"
                    type="text"
                    value={cryptoDest}
                    onChange={(e) => {
                      setCryptoDest(e.target.value);
                      setCryptoError(null);
                    }}
                    placeholder="0x… or me1… address"
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                  />
                </div>

                {useMainnetMeWallet && (
                  <div>
                    <label
                      htmlFor="crypto-withdraw-memo"
                      className="block text-xs font-semibold text-[#525d6d]"
                    >
                      Memo <span className="font-normal text-[#94a3b8]">(optional — required for exchanges)</span>
                    </label>
                    <input
                      id="crypto-withdraw-memo"
                      type="text"
                      maxLength={80}
                      value={cryptoMemo}
                      onChange={(e) => setCryptoMemo(e.target.value)}
                      placeholder="Paste memo if sending to an exchange or shared wallet"
                      className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-xs font-mono text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                    />
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <label
                      htmlFor="crypto-withdraw-amount"
                      className="font-semibold text-[#525d6d]"
                    >
                      Amount
                    </label>
                    {address && (
                      <div className="flex items-center gap-2 text-[11.5px] text-[#64748b] tabular-nums">
                        <span>
                          Available:{' '}
                          <strong className="font-mono font-semibold text-[#0f172a]">
                            {useMainnetMeWallet
                              ? cryptoToken === 'MEC'
                                ? `${managedMeMecBalance} MEC`
                                : `${managedMeUsdtBalance} USDT`
                              : cryptoToken === 'MEC'
                                ? `${mecBalance} MEC`
                                : `${tUsdtBalance} tUSDT`}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const max =
                              useMainnetMeWallet
                                ? cryptoToken === 'MEC'
                                  ? Math.max(0, Number(managedMeMecBalance) - 0.01).toFixed(4)
                                  : managedMeUsdtBalance
                                : cryptoToken === 'MEC'
                                  ? Math.max(0, Number(mecBalance) - 0.001).toFixed(4)
                                  : tUsdtBalance;
                            setCryptoAmount(max);
                            setCryptoError(null);
                          }}
                          className="font-semibold text-[#0f4c81] hover:underline cursor-pointer"
                        >
                          Max
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] p-1.5 focus-within:bg-white focus-within:border-[#0d1117] focus-within:ring-[3px] focus-within:ring-[#0d1117]/[0.07] transition-[border-color,box-shadow,background-color] duration-150">
                    <input
                      id="crypto-withdraw-amount"
                      type="number"
                      min="0.01"
                      step="any"
                      value={cryptoAmount}
                      onChange={(e) => {
                        setCryptoAmount(e.target.value);
                        setCryptoError(null);
                      }}
                      placeholder="10.00"
                      className="flex-1 min-w-0 border-0 bg-transparent px-2.5 py-1.5 text-base font-mono font-bold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums focus:outline-none"
                    />
                    <div
                      role="group"
                      aria-label="Crypto withdrawal asset"
                      className="inline-grid grid-cols-2 rounded-lg bg-[#e9edf3] p-0.5 shrink-0"
                    >
                      {(['tUSDT', 'MEC'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          aria-pressed={cryptoToken === t}
                          onClick={() => {
                            setCryptoToken(t);
                            setCryptoError(null);
                          }}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                            cryptoToken === t
                              ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                              : 'text-[#525d6d] hover:text-[#0f172a]'
                          }`}
                        >
                          {t === 'tUSDT' && useMainnetMeWallet ? 'USDT' : t}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {cryptoError && (
                  <p
                    role="alert"
                    className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-xs text-[#991b1b]"
                  >
                    {cryptoError}
                  </p>
                )}

                {cryptoReceipt && (
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-4 py-3 text-xs space-y-1.5">
                    <p className="font-semibold text-emerald-900 flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                      <span>
                        Sent {cryptoReceipt.amount} {cryptoReceipt.token} to{' '}
                        {cryptoReceipt.recipient.slice(0, 8)}…
                        {cryptoReceipt.recipient.slice(-6)}
                      </span>
                    </p>
                    <a
                      href={explorerTxUrl(cryptoReceipt.txHash, cryptoReceipt.network || 'testnet')}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
                    >
                      <span>View on ME Explorer</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </div>

              <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-[#525d6d]">
                  Instant direct transfer on ME Network
                </p>
                {!hasRealWallet ? (
                  <button
                    type="button"
                    onClick={connectWithPrivy}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                  >
                    <Wallet className="h-4 w-4 shrink-0" />
                    <span>Sign in to withdraw</span>
                  </button>
                ) : cryptoReceipt ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCryptoReceipt(null);
                      setCryptoError(null);
                      setCryptoAmount('');
                      setCryptoMemo('');
                    }}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-5 py-2.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f3f5f8] transition-colors cursor-pointer"
                  >
                    <span>Send another</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={cryptoBusy || !cryptoDest.trim() || Number(cryptoAmount) <= 0}
                    onClick={() => void executeCryptoWithdraw()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
                  >
                    {cryptoBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    )}
                    <span>
                      {cryptoBusy
                        ? cryptoStep || 'Withdrawing…'
                        : `Withdraw ${Number(cryptoAmount) > 0 ? Number(cryptoAmount).toFixed(2) : ''} ${cryptoToken === 'tUSDT' && useMainnetMeWallet ? 'USDT' : cryptoToken}`}
                    </span>
                  </button>
                )}
              </div>
            </section>
          ) : showLiveSwitch ? (
            <SwitchLiveOfframpCard headerSlot={renderRailModeHeader('withdraw')} />
          ) : (
        <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
          {renderRailModeHeader('withdraw')}
          <div className="p-5 sm:p-6 space-y-5">
            {/* Searchable Bank Combobox */}
            <div className="relative" ref={bankBoxRef}>
              <label
                htmlFor="bank-search-input"
                className="block text-xs font-semibold text-[#525d6d]"
              >
                Bank
              </label>
              <div className="mt-1.5 relative">
                <Search className="h-4 w-4 text-[#525d6d] absolute left-3.5 top-3 pointer-events-none" />
                <input
                  id="bank-search-input"
                  type="text"
                  role="combobox"
                  aria-expanded={dropdownOpen}
                  aria-controls="bank-options-listbox"
                  value={dropdownOpen ? bankSearch : selectedBank?.name || bankSearch}
                  onFocus={() => {
                    setDropdownOpen(true);
                    setBankSearch('');
                  }}
                  onChange={(e) => {
                    setBankSearch(e.target.value);
                    setDropdownOpen(true);
                  }}
                  placeholder="Search OPay, GTBank, Kuda, Moniepoint, Access…"
                  className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] pl-10 pr-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
              </div>

              {dropdownOpen && (
                <div
                  id="bank-options-listbox"
                  role="listbox"
                  className="absolute z-30 mt-1.5 max-h-60 w-full overflow-y-auto rounded-xl border border-[#e5e9f0] bg-white shadow-[0_10px_28px_rgba(15,23,42,0.08)] divide-y divide-[#f1f3f6]"
                >
                  {filteredBanks.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-[#525d6d]">
                      No matching bank found. Try another name or bank code.
                    </p>
                  ) : (
                    filteredBanks.map((b) => (
                      <button
                        key={`${b.code}-${b.name}`}
                        type="button"
                        role="option"
                        aria-selected={selectedBank?.code === b.code}
                        onClick={() => {
                          setSelectedBank(b);
                          setBankSearch(b.name);
                          setDropdownOpen(false);
                          setNubanResult(null);
                        }}
                        className="w-full flex items-center justify-between px-4 py-2.5 text-left text-xs hover:bg-[#f8f9fb] cursor-pointer"
                      >
                        <span className="font-medium text-[#0f172a]">{b.name}</span>
                        <span className="font-mono text-[#525d6d]">{b.code}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* 10-Digit NUBAN Account Verification */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="nuban-account-input"
                  className="text-xs font-semibold text-[#525d6d]"
                >
                  Account number
                </label>
                <button
                  type="button"
                  onClick={fillPaystackTestAccount}
                  className="text-xs font-medium text-[#0f4c81] hover:underline cursor-pointer"
                >
                  Use test account
                </button>
              </div>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="nuban-account-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  value={accountNumber}
                  onChange={(e) => {
                    setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
                    setNubanResult(null);
                    setNubanError(null);
                  }}
                  placeholder="0001234567"
                  className="flex-1 min-w-0 rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono text-[#0f172a] placeholder:text-[#94a3b8] hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
                <button
                  type="button"
                  disabled={accountNumber.length !== 10 || resolving}
                  onClick={() => void resolveNuban()}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#0d1117] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer"
                >
                  {resolving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{resolving ? 'Verifying…' : 'Verify Name'}</span>
                </button>
              </div>
            </div>

            {nubanError && (
              <p className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-4 py-3 text-xs text-[#991b1b]">
                {nubanError}
              </p>
            )}

            {nubanResult && (
              <div className="rounded-xl bg-[#f3f5f8] px-4 py-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#0f4c81] flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{nubanResult.accountName}</span>
                  </p>
                  <p className="mt-0.5 text-[#525d6d]">
                    {nubanResult.bankName} ·{' '}
                    <span className="font-mono text-[#0f172a]">
                      {nubanResult.accountNumber}
                    </span>
                  </p>
                </div>
                <span className="text-[11px] font-medium text-[#525d6d]">
                  {nubanResult.mode === 'live-paystack'
                    ? 'Verified live via Paystack'
                    : 'Verified via NUBAN'}
                </span>
              </div>
            )}

            {/* Amount & Settlement Asset */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <label
                  htmlFor="withdraw-amount-input"
                  className="block text-xs font-semibold text-[#525d6d]"
                >
                  Amount
                </label>
                <input
                  id="withdraw-amount-input"
                  type="number"
                  min="1"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                />
              </div>
              <div>
                <span className="block text-xs font-semibold text-[#525d6d]">
                  Source asset
                </span>
                <div
                  role="group"
                  aria-label="Withdraw asset"
                  className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f3f5f8] p-1"
                >
                  {(['tUSDT', 'MEC'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={withdrawToken === t}
                      onClick={() => setWithdrawToken(t)}
                      className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        withdrawToken === t
                          ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                          : 'text-[#525d6d] hover:text-[#0f172a]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Hairline Summary Footer */}
          <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-4 rounded-b-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#525d6d]">You receive in bank</p>
              <p className="mt-0.5 text-2xl font-bold text-[#0f172a] tabular-nums">
                ₦{ngnReceive.toLocaleString('en-US')}
              </p>
              <p className="mt-0.5 text-[11px] text-[#64748b]">
                Auto-refunded if the bank transfer fails.
              </p>
            </div>
            {!hasRealWallet ? (
              <button
                type="button"
                onClick={connectWithPrivy}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Wallet className="h-4 w-4 shrink-0" />
                <span>Sign in to withdraw</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!nubanResult || busy || withdrawNum <= 0}
                onClick={() => void executeOnChainCashout()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                )}
                <span>
                  {busy
                    ? cashoutStep || 'Processing withdrawal…'
                    : `Withdraw ₦${ngnReceive.toLocaleString('en-US')}`}
                </span>
              </button>
            )}
          </div>

          {cashoutError && (
            <div className="border-t border-[#f1f3f6] px-5 sm:px-6 py-3.5 text-xs text-[#991b1b] font-medium">
              {cashoutError}
            </div>
          )}

          {cashoutReceipt && (
            <div className="border-t border-[#f1f3f6] px-5 sm:px-6 py-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-emerald-700 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    ₦{cashoutReceipt.amountNgn.toLocaleString('en-US')} settled to{' '}
                    {cashoutReceipt.accountName}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setReceiptModal({
                      kind: 'cashout',
                      title: 'Bank Transfer Payment',
                      statusLabel: 'Confirmed on-chain',
                      amountNgn: cashoutReceipt.amountNgn,
                      tokenAmount: withdrawNum.toFixed(2),
                      token: withdrawToken,
                      reference: cashoutReceipt.recipientCode,
                      timestampIso:
                        cashoutReceipt.settledAtIso || new Date().toISOString(),
                      counterparty: cashoutReceipt.accountName,
                      bankDetails: `${cashoutReceipt.bankName} · ****${(
                        cashoutReceipt.accountNumber || '0000'
                      ).slice(-4)}`,
                      channel: 'Bank transfer (TekPayEscrow + Paystack)',
                      walletAddress: address || undefined,
                      txHash: cashoutReceipt.lockTxHash,
                      releaseTxHash: cashoutReceipt.releaseTxHash,
                    })
                  }
                  className="font-semibold text-[#0f172a] underline underline-offset-2 hover:text-[#0f4c81] cursor-pointer"
                >
                  Get receipt
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <a
                  href={explorerTxUrl(cashoutReceipt.lockTxHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
                >
                  <span>Confirm lock tx on ME Explorer</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                {cashoutReceipt.releaseTxHash && (
                  <a
                    href={explorerTxUrl(cashoutReceipt.releaseTxHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
                  >
                    <span>Confirm release tx</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          )}
        </section>
          )}
        </div>
      ) : (
        /* DEPOSIT FLOW — In-App Paystack Checkout, Testnet Crypto, OR Live BSC Mainnet Bridge */
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="Deposit method"
            className="grid grid-cols-3 w-full sm:w-auto sm:inline-flex items-center rounded-xl bg-[#eef1f5] p-1 text-xs gap-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={depositSource === 'naira'}
              onClick={() => setDepositSource('naira')}
              className={`rounded-lg px-2.5 sm:px-3.5 py-1.5 font-semibold text-center whitespace-nowrap transition-colors cursor-pointer ${
                depositSource === 'naira'
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              {switchConfig.configured ? 'Bank & MoMo' : 'Naira'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={depositSource === 'bridge'}
              onClick={() => setDepositSource('bridge')}
              className={`rounded-lg px-2.5 sm:px-3.5 py-1.5 font-semibold text-center whitespace-nowrap transition-colors cursor-pointer ${
                depositSource === 'bridge'
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              Crypto
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={depositSource === 'crypto'}
              onClick={() => setDepositSource('crypto')}
              className={`rounded-lg px-2.5 sm:px-3.5 py-1.5 font-semibold text-center whitespace-nowrap transition-colors cursor-pointer ${
                depositSource === 'crypto'
                  ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#525d6d] hover:text-[#0f172a]'
              }`}
            >
              Testnet
            </button>
          </div>

          {depositSource === 'bridge' ? (
            <section className="rounded-2xl border border-[#e8ecf2] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
              <InlineMetaEarthBridgePanel
                key={bridgeInitialChain}
                initialChain={bridgeInitialChain}
              />
            </section>
          ) : depositSource === 'crypto' ? (
            <InlineCryptoDepositCard initialAsset={depositToken} />
          ) : showLiveSwitch ? (
            <SwitchLiveOnrampCard
              autoBridgeReady={switchConfig.autoBridgeReady}
              onOpenBscDeposit={() => {
                setBridgeInitialChain('bsc');
                setDepositSource('bridge');
              }}
              headerSlot={renderRailModeHeader('deposit')}
            />
          ) : (
            <section className="rounded-2xl border border-[#e8ecf2] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
              {renderRailModeHeader('deposit')}
              <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="deposit-ngn-input"
                    className="block text-xs font-semibold text-[#525d6d]"
                  >
                    Deposit amount (NGN ₦)
                  </label>
                  <input
                    id="deposit-ngn-input"
                    type="number"
                    min="100"
                    step="500"
                    value={depositNgn}
                    onChange={(e) => {
                      setDepositNgn(e.target.value);
                      setDepositSession(null);
                      setDepositReceipt(null);
                    }}
                    className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-[#f8f9fb] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#0f172a] placeholder:text-[#94a3b8] tabular-nums hover:border-[#cfd7e3] focus:bg-white focus:border-[#0d1117] focus:ring-[3px] focus:ring-[#0d1117]/[0.07] focus:outline-none transition-[border-color,box-shadow,background-color] duration-150"
                  />
                </div>
                <div>
                  <span className="block text-xs font-semibold text-[#525d6d]">
                    Minted on ME Network
                  </span>
                  <div
                    role="group"
                    aria-label="Deposit asset"
                    className="mt-1.5 grid grid-cols-2 rounded-xl bg-[#f3f5f8] p-1"
                  >
                    {(['tUSDT', 'MEC'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={depositToken === t}
                        onClick={() => {
                          setDepositToken(t);
                          setDepositSession(null);
                        }}
                        className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                          depositToken === t
                            ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                            : 'text-[#525d6d] hover:text-[#0f172a]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="border-t border-[#f1f3f6] bg-[#fafbfc] px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-[#525d6d]">Minted to your wallet</p>
                  <p className="mt-0.5 text-2xl font-bold text-[#0f172a] font-mono tabular-nums">
                    {depTokenAmt} {depositToken}
                  </p>
                </div>
                {!hasRealWallet ? (
                  <button
                    type="button"
                    onClick={connectWithPrivy}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] transition-colors cursor-pointer"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    <span>Sign in to deposit</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void startPaystackDeposit()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0d1117] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1f2937] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Pay ₦{depNgnNum.toLocaleString('en-US')} now</span>
                  </button>
                )}
              </div>

              {depositError && (
                <div className="border-t border-[#f1f3f6] px-5 sm:px-6 py-3.5 text-xs text-[#991b1b] font-medium">
                  {depositError}
                </div>
              )}

              {depositReceipt && (
                <div className="border-t border-[#f1f3f6] px-5 sm:px-6 py-5 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-emerald-700 flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        {depositReceipt.mintTxHash
                          ? `Minted +${depositReceipt.tokenAmount} ${depositReceipt.token} on ME Network`
                          : `Paystack payment verified (${depositReceipt.reference})`}
                        {depositReceipt.gasDripAmountMec
                          ? ` (+${depositReceipt.gasDripAmountMec} MEC gas)`
                          : ''}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setReceiptModal({
                          kind: 'deposit',
                          title: `Deposit ₦${depositReceipt.amountNgn.toLocaleString('en-US')}`,
                          statusLabel: depositReceipt.mintTxHash
                            ? 'Confirmed on-chain'
                            : 'Paystack verified',
                          amountNgn: depositReceipt.amountNgn,
                          tokenAmount: depositReceipt.tokenAmount,
                          token: depositReceipt.token,
                          reference: depositReceipt.reference,
                          timestampIso:
                            depositReceipt.settledAtIso ||
                            new Date().toISOString(),
                          channel: depositReceipt.channel
                            ? `Paystack (${depositReceipt.channel})`
                            : 'Paystack Checkout',
                          walletAddress: address || undefined,
                          txHash: depositReceipt.mintTxHash,
                          gasDripAmountMec: depositReceipt.gasDripAmountMec,
                        })
                      }
                      className="font-semibold text-[#0f172a] underline underline-offset-2 hover:text-[#0f4c81] cursor-pointer"
                    >
                      Get receipt
                    </button>
                  </div>
                  {depositReceipt.mintTxHash && (
                    <a
                      href={explorerTxUrl(depositReceipt.mintTxHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#0f4c81] hover:underline"
                    >
                      <span>Confirm on ME Explorer</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {receiptModal && (
        <ReceiptModal
          receipt={receiptModal}
          onClose={() => setReceiptModal(null)}
        />
      )}
    </div>
  );
}
