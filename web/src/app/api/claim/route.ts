import { NextRequest, NextResponse } from 'next/server';
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEther,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { upsertHandleRecord } from '@/lib/handles';
import {
  getDualNetworkTelemetry,
  verifyMeIdOnHub,
} from '@/lib/me-hub-verify';
import {
  ME_MAINNET_EVM_RPC,
  meNetworkMainnet,
  type MeNetworkKind,
} from '@/lib/me-network';
import {
  countMainnetClaims,
  countTestnetClaims,
  finalizePilotClaimSlot,
  getPilotConfig,
  listPublicPilotClaims,
  releasePilotClaimSlot,
  reservePilotClaimSlot,
  sanitizePublicClaim,
} from '@/lib/pilot-claims';
import { readSessionFromRequest } from '@/lib/session';
import { mintDepositOnChain } from '@/lib/testnet-relayer';

export const dynamic = 'force-dynamic';

// Simple per-IP rate limiter (10 POST requests per 60s) to prevent ME Hub amplification
const rateLimitMap = new Map<string, number[]>();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 10;

function isRateLimited(req: NextRequest): boolean {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'local';
  const now = Date.now();
  const recent = (rateLimitMap.get(ip) || []).filter(
    (ts) => now - ts < RATE_WINDOW_MS
  );
  if (recent.length >= RATE_MAX_REQ) {
    rateLimitMap.set(ip, recent);
    return true;
  }
  recent.push(now);
  rateLimitMap.set(ip, recent);
  return false;
}

// Serialized relayer execution queue prevents EVM nonce collisions on concurrent claims
let relayerQueue: Promise<unknown> = Promise.resolve();
function enqueueRelayerTx<T>(fn: () => Promise<T>): Promise<T> {
  const next = relayerQueue.then(fn, fn);
  relayerQueue = next.catch(() => {});
  return next;
}

async function sendMainnetMecPayout(
  recipient: Address,
  amountMec: string
): Promise<{ txHash: Hex; confirmed: boolean }> {
  const rawKey = (process.env.MAINNET_PILOT_PRIVATE_KEY || '').trim();
  if (!rawKey) {
    throw new Error('MAINNET_PILOT_PRIVATE_KEY is not configured.');
  }
  const normalizedKey = (rawKey.startsWith('0x') ? rawKey : `0x${rawKey}`) as Hex;
  const account = privateKeyToAccount(normalizedKey);

  const publicClient = createPublicClient({
    chain: meNetworkMainnet,
    transport: http(ME_MAINNET_EVM_RPC),
  });
  const walletClient = createWalletClient({
    account,
    chain: meNetworkMainnet,
    transport: http(ME_MAINNET_EVM_RPC),
  });

  // Broadcast first & capture txHash immediately so receipt timeout never loses the hash
  const txHash = await walletClient.sendTransaction({
    account,
    to: recipient,
    value: parseEther(amountMec),
    chain: meNetworkMainnet,
  });

  try {
    await publicClient.waitForTransactionReceipt({
      hash: txHash,
      timeout: 30_000,
    });
    return { txHash, confirmed: true };
  } catch {
    return { txHash, confirmed: false };
  }
}

/**
 * GET /api/claim -> returns pilot pool status, live Mainnet/Testnet telemetry,
 * and privacy-redacted verified claim ledger.
 */
export async function GET() {
  const [telemetry, config] = await Promise.all([
    getDualNetworkTelemetry(),
    Promise.resolve(getPilotConfig()),
  ]);

  const claims = listPublicPilotClaims();
  const mainnetClaimedCount = countMainnetClaims();
  const testnetClaimedCount = countTestnetClaims();

  return NextResponse.json({
    ok: true,
    config,
    mainnetClaimedCount,
    testnetClaimedCount,
    remainingMainnetSlots: Math.max(0, config.maxClaims - mainnetClaimedCount),
    claims,
    telemetry,
  });
}

/**
 * POST /api/claim -> verifies ME ID live on ME Network Mainnet (or Testnet sandbox),
 * atomically reserves a 1-per-ME-ID slot BEFORE any payout to prevent TOCTOU double-claims,
 * and strictly prevents third-party payout wallet redirection.
 */
export async function POST(req: NextRequest) {
  if (isRateLimited(req)) {
    return NextResponse.json(
      { ok: false, error: 'Too many verification attempts. Please wait a minute and try again.' },
      { status: 429 }
    );
  }

  let reservedId: string | null = null;
  let broadcastTxHash: string | null = null;

  try {
    const body = (await req.json()) as {
      identifier?: string;
      desiredHandle?: string;
      network?: MeNetworkKind;
    };

    const identifier = (body.identifier || '').trim();
    const targetNetwork: MeNetworkKind =
      body.network === 'testnet' ? 'testnet' : 'mainnet';
    const desiredHandle = (body.desiredHandle || '').trim();

    if (!identifier) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Enter your ME Pass address (me1…), 13-digit ME ID, or bound 0x sub-account.',
        },
        { status: 400 }
      );
    }

    // 1. Live ME Hub DID verification (Mainnet or Testnet)
    const hub = await verifyMeIdOnHub(identifier, targetNetwork);
    if (!hub.verified || !hub.info?.did) {
      return NextResponse.json(
        {
          ok: false,
          code: 'UNVERIFIED_ME_ID',
          error:
            targetNetwork === 'mainnet'
              ? 'No active verified ME ID found on ME Network Mainnet for this input. Complete KYC verification inside ME Pass first (or switch to Testnet Sandbox to test with our seeded ME ID).'
              : 'No active verified ME ID found on ME Network Testnet for this input. Try 2612149475788 or me1ge82qph36a48xld9ddtkzsa2ajt5gqyf9kwn3s.',
        },
        { status: 403 }
      );
    }

    const meId = hub.info.did;
    const meAddress =
      hub.info.address || (identifier.startsWith('me1') ? identifier : null);

    // Strictly derive EVM payout address from ME Hub's own bound subAccount (never arbitrary client body)
    // On Testnet Sandbox only, an authenticated non-guest session wallet may receive the test mint.
    const hubSubAccount =
      hub.info.subAccount && /^0x[a-fA-F0-9]{40}$/.test(hub.info.subAccount)
        ? hub.info.subAccount
        : null;
    const session = readSessionFromRequest(req);
    const sessionWallet =
      session &&
      session.provider !== 'guest' &&
      /^0x[a-fA-F0-9]{40}$/.test(session.address)
        ? session.address
        : null;

    const resolvedEvmWallet =
      targetNetwork === 'mainnet'
        ? hubSubAccount
        : hubSubAccount || sessionWallet;

    const config = getPilotConfig();
    const initialRewardAmount =
      targetNetwork === 'mainnet'
        ? config.mainnetRelayerConfigured && resolvedEvmWallet
          ? config.mainnetRewardMec
          : '0.5'
        : '5.00';
    const initialRewardToken: 'USDT' | 'MEC' | 'tUSDT' =
      targetNetwork === 'mainnet'
        ? config.mainnetRelayerConfigured && resolvedEvmWallet
          ? 'MEC'
          : 'USDT'
        : 'tUSDT';
    const initialRewardLabel =
      targetNetwork === 'mainnet'
        ? config.mainnetRelayerConfigured && resolvedEvmWallet
          ? `${config.mainnetRewardMec} MEC`
          : config.rewardLabel
        : '5.00 tUSDT';

    // 2. Synchronously & atomically reserve 1-per-ME-ID slot BEFORE any async payout
    const reservation = reservePilotClaimSlot({
      meId,
      meAddress,
      payoutWallet: resolvedEvmWallet,
      handle: null,
      network: targetNetwork,
      rewardAmount: initialRewardAmount,
      rewardToken: initialRewardToken,
      rewardLabel: initialRewardLabel,
      maxClaims: config.maxClaims,
      kycLevel: hub.info.kycLevel,
      regionId: hub.info.regionId,
    });

    if (!reservation.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: reservation.code,
          error: reservation.error,
          existingClaim: reservation.existing,
        },
        { status: 409 }
      );
    }
    reservedId = reservation.record.id;

    // 3. Optional TekPay @handle reservation — only creates brand-new handle, bound strictly to hubSubAccount
    let reservedHandle: string | null = null;
    let handleNote: string | null = null;
    if (desiredHandle) {
      const saved = upsertHandleRecord({
        handle: desiredHandle,
        displayName: `@${desiredHandle.replace(/^@+/, '').toLowerCase()}`,
        wallet: hubSubAccount,
        meAddress,
        meId,
        verified: true,
        verifiedNetwork: targetNetwork,
        ownerWallet: hubSubAccount,
        allowOverwrite: false,
      });
      if (saved.ok) {
        reservedHandle = saved.record.handle;
      } else {
        handleNote = saved.error;
      }
    }

    // 4. Execute serialized on-chain payout if relayer + verified EVM wallet are configured
    let finalStatus: 'settled_onchain' | 'verified_queued' = 'verified_queued';
    let finalRewardAmount = initialRewardAmount;
    let finalRewardToken = initialRewardToken;
    let finalRewardLabel = initialRewardLabel;

    if (
      targetNetwork === 'mainnet' &&
      config.mainnetRelayerConfigured &&
      resolvedEvmWallet
    ) {
      const sent = await enqueueRelayerTx(() =>
        sendMainnetMecPayout(resolvedEvmWallet as Address, config.mainnetRewardMec)
      );
      broadcastTxHash = sent.txHash;
      finalStatus = 'settled_onchain';
      finalRewardAmount = config.mainnetRewardMec;
      finalRewardToken = 'MEC';
      finalRewardLabel = `${config.mainnetRewardMec} MEC`;
    } else if (
      targetNetwork === 'testnet' &&
      config.testnetRelayerConfigured &&
      resolvedEvmWallet
    ) {
      const minted = await enqueueRelayerTx(() =>
        mintDepositOnChain({
          to: resolvedEvmWallet,
          token: 'tUSDT',
          amount: 5,
        })
      );
      broadcastTxHash = minted.txHash;
      finalStatus = 'settled_onchain';
      finalRewardAmount = '5.00';
      finalRewardToken = 'tUSDT';
      finalRewardLabel = minted.gasDripAmountMec
        ? `5.00 tUSDT + ${minted.gasDripAmountMec} MEC gas`
        : '5.00 tUSDT';
    }

    const finalized = finalizePilotClaimSlot(reservedId, {
      status: finalStatus,
      txHash: broadcastTxHash,
      handle: reservedHandle,
      rewardAmount: finalRewardAmount,
      rewardToken: finalRewardToken,
      rewardLabel: finalRewardLabel,
    });

    return NextResponse.json({
      ok: true,
      claim: finalized ? sanitizePublicClaim(finalized) : null,
      handleNote,
      mainnetBalances: hub.mainnetBalances || null,
      remainingMainnetSlots: Math.max(0, config.maxClaims - countMainnetClaims()),
    });
  } catch {
    // Only release reserved slot if no on-chain tx was broadcast
    if (reservedId && !broadcastTxHash) {
      releasePilotClaimSlot(reservedId);
    }
    return NextResponse.json(
      {
        ok: false,
        error: 'Unable to complete pilot verification right now. Please try again shortly.',
      },
      { status: 500 }
    );
  }
}
