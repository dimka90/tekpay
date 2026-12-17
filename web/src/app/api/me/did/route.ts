import { NextRequest, NextResponse } from 'next/server';
import { findHandleRecord, maskIdentifier } from '@/lib/handles';
import {
  getDualNetworkTelemetry,
  verifyMeIdOnHub,
} from '@/lib/me-hub-verify';
import { VERIFIED_MERCHANTS } from '@/lib/me-network';

export const dynamic = 'force-dynamic';

/**
 * Dual-Network Live ME Hub DID lookup + TekPay `@handle` & Merchant Confirmation-of-Payee
 * resolver. Bridges ME Network Mainnet (`me-chain`, chainId 2404) AND Testnet (`mechain_400-1`,
 * chainId 400) safely over HTTPS.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const query = (
    searchParams.get('query') ||
    searchParams.get('did') ||
    searchParams.get('address') ||
    searchParams.get('handle') ||
    ''
  ).trim();

  const networkParam = searchParams.get('network');
  const networkPref: 'auto' | 'mainnet' | 'testnet' =
    networkParam === 'mainnet' || networkParam === 'testnet' ? networkParam : 'auto';

  const telemetry = await getDualNetworkTelemetry();

  if (!query) {
    return NextResponse.json({
      live: telemetry.testnet.live || telemetry.mainnet.live,
      cosmos: {
        chainId: telemetry.testnet.cosmosChainId,
        latestHeight: telemetry.testnet.cosmosHeight,
        didModuleEndpoint: '/metaearth/did/didInfo',
      },
      evm: {
        chainId: telemetry.testnet.evmChainId,
        latestBlock: telemetry.testnet.evmBlock,
      },
      mainnet: telemetry.mainnet,
      testnet: telemetry.testnet,
      verifiedMerchants: VERIFIED_MERCHANTS,
    });
  }

  const cleanQuery = query.replace(/^@+/, '').trim().toLowerCase();
  if (cleanQuery.length < 2) {
    return NextResponse.json(
      {
        query,
        verified: false,
        verifiedNetwork: null,
        source: 'Enter a full @tag, ME Pass me1… address, ME ID, or 0x wallet.',
        profile: null,
        mainnetBalances: null,
      },
      { status: 400 }
    );
  }

  // 1. Check TekPay @handle directory (exact handle, wallet, meAddress, or meId)
  const handleMatch = findHandleRecord(query);

  // 2. Check TekPay verified merchant registry using EXACT identifiers only (no substring matching)
  const merchantMatch = VERIFIED_MERCHANTS.find(
    (m) =>
      m.handle.toLowerCase() === cleanQuery ||
      m.id.toLowerCase() === cleanQuery ||
      m.name.toLowerCase() === cleanQuery ||
      m.wallet.toLowerCase() === query.toLowerCase() ||
      m.meAddress.toLowerCase() === query.toLowerCase() ||
      m.meId.toLowerCase() === query.toLowerCase()
  );

  // 3. Query live ME Hub (Mainnet + Testnet) using best available identifier
  const hubQuery =
    handleMatch?.meAddress ||
    handleMatch?.meId ||
    merchantMatch?.meAddress ||
    handleMatch?.wallet ||
    query;

  const hubResult = await verifyMeIdOnHub(hubQuery, networkPref);

  const verified = Boolean(
    hubResult.verified || merchantMatch?.verified || handleMatch?.verified
  );

  const verifiedNetwork: 'mainnet' | 'testnet' | 'registry' | null =
    hubResult.network ||
    handleMatch?.verifiedNetwork ||
    (merchantMatch?.verified ? 'registry' : null);

  const resolvedWallet =
    hubResult.info?.subAccount ||
    handleMatch?.wallet ||
    merchantMatch?.wallet ||
    (/^0x[a-fA-F0-9]{40}$/.test(query) ? query : null);

  const resolvedMeAddress =
    hubResult.info?.address ||
    handleMatch?.meAddress ||
    merchantMatch?.meAddress ||
    (query.startsWith('me1') ? query : null);

  const rawMeId =
    hubResult.info?.did ||
    handleMatch?.meId ||
    merchantMatch?.meId ||
    null;

  const resolvedHandle = handleMatch?.handle || merchantMatch?.handle || null;

  const source = hubResult.verified
    ? hubResult.network === 'mainnet'
      ? 'ME Network Mainnet Hub (live me-chain)'
      : 'ME Network Testnet Hub (live)'
    : merchantMatch
      ? 'TekPayEscrow Verified ME ID Registry'
      : handleMatch?.verified
        ? 'TekPay Verified @handle Directory'
        : handleMatch
          ? 'Registered TekPay @handle (Wallet Only — Unverified ME ID)'
          : 'Unverified on ME Network Mainnet & Testnet';

  const profile =
    verified || handleMatch || resolvedWallet || resolvedMeAddress
      ? {
          displayName:
            merchantMatch?.name ||
            handleMatch?.displayName ||
            (hubResult.verified ? 'Verified ME ID Holder' : 'Unverified Address'),
          handle: resolvedHandle,
          category: merchantMatch?.category,
          wallet: resolvedWallet,
          meAddress: resolvedMeAddress,
          meId:
            merchantMatch || query === rawMeId
              ? rawMeId || ''
              : maskIdentifier(rawMeId) || '',
          didStatus: hubResult.info?.status || undefined,
          settledCount: merchantMatch?.settledCount,
          region: merchantMatch?.region,
          verified,
          verifiedNetwork,
          mainnetBalances: hubResult.mainnetBalances || null,
        }
      : null;

  return NextResponse.json({
    query,
    verified,
    verifiedNetwork,
    source,
    profile,
    mainnetBalances: hubResult.mainnetBalances || null,
    meHubProof: {
      network: hubResult.network,
      cosmosChainId:
        hubResult.network === 'mainnet'
          ? telemetry.mainnet.cosmosChainId
          : telemetry.testnet.cosmosChainId,
      cosmosHeight:
        hubResult.network === 'mainnet'
          ? telemetry.mainnet.cosmosHeight
          : telemetry.testnet.cosmosHeight,
      evmHeight:
        hubResult.network === 'mainnet'
          ? telemetry.mainnet.evmBlock
          : telemetry.testnet.evmBlock,
      endpointCalled: hubResult.endpointCalled,
    },
    telemetry,
  });
}
