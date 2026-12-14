import { NextRequest, NextResponse } from 'next/server';
import {
  ME_CHAIN_ID,
  ME_COSMOS_CHAIN_ID,
  ME_SERVER_EVM_RPC,
  ME_SERVER_HUB_REST,
  VERIFIED_MERCHANTS,
} from '@/lib/me-network';

interface HubDidInfo {
  did?: string;
  address?: string;
  status?: string;
  regionId?: string;
  kycLevel?: string;
  sub_account?: string;
  subAccount?: string;
}

/**
 * Live ME Hub Cosmos REST DID lookup + TekPay Merchant Confirmation-of-Payee
 * resolver. Bridges ME Hub (`http://118.175.0.249:1317/metaearth/did/*`) and
 * ME Network EVM (`chainId: 400`) safely over HTTPS.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const query = (
    searchParams.get('query') ||
    searchParams.get('did') ||
    searchParams.get('address') ||
    ''
  ).trim();

  // 1. Live ME Hub Cosmos + EVM chain heartbeat
  const [hubBlockRes, evmBlockRes] = await Promise.allSettled([
    fetch(`${ME_SERVER_HUB_REST}/cosmos/base/tendermint/v1beta1/blocks/latest`, {
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    }).then((r) => r.json()),
    fetch(ME_SERVER_EVM_RPC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_blockNumber',
        params: [],
      }),
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    }).then((r) => r.json()),
  ]);

  let cosmosHeight: number | null = null;
  let cosmosChainId = ME_COSMOS_CHAIN_ID;
  if (hubBlockRes.status === 'fulfilled') {
    const header = hubBlockRes.value?.block?.header;
    if (header?.height) cosmosHeight = Number(header.height);
    if (header?.chain_id) cosmosChainId = String(header.chain_id);
  }

  let evmHeight: number | null = null;
  if (evmBlockRes.status === 'fulfilled' && evmBlockRes.value?.result) {
    evmHeight = Number.parseInt(evmBlockRes.value.result, 16);
  }

  if (!query) {
    return NextResponse.json({
      live: cosmosHeight !== null || evmHeight !== null,
      cosmos: {
        chainId: cosmosChainId,
        latestHeight: cosmosHeight,
        didModuleEndpoint: '/metaearth/did/didInfo',
      },
      evm: {
        chainId: ME_CHAIN_ID,
        latestBlock: evmHeight,
      },
      verifiedMerchants: VERIFIED_MERCHANTS,
    });
  }

  // 2. Check TekPay verified merchant registry first
  const merchantMatch = VERIFIED_MERCHANTS.find(
    (m) =>
      m.wallet.toLowerCase() === query.toLowerCase() ||
      m.meAddress.toLowerCase() === query.toLowerCase() ||
      m.meId.toLowerCase() === query.toLowerCase() ||
      m.name.toLowerCase().includes(query.toLowerCase())
  );

  // 3. Query live ME Hub Cosmos DID module over server proxy
  let hubDidRaw: unknown = null;
  let hubInfo: HubDidInfo | null = null;
  let hubVerified = false;
  let hubEndpointCalled = '';

  try {
    if (query.startsWith('me1')) {
      hubEndpointCalled = `/metaearth/did/did?address=${encodeURIComponent(query)}`;
    } else if (merchantMatch?.meAddress?.startsWith('me1')) {
      hubEndpointCalled = `/metaearth/did/did?address=${encodeURIComponent(merchantMatch.meAddress)}`;
    } else if (query.startsWith('0x') && query.length === 42) {
      hubEndpointCalled = `/metaearth/kyc/QuerySubAccountDidResponse?sub_account=${encodeURIComponent(query)}`;
    } else {
      hubEndpointCalled = `/metaearth/did/didInfo?did=${encodeURIComponent(query)}`;
    }

    const didRes = await fetch(`${ME_SERVER_HUB_REST}${hubEndpointCalled}`, {
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    });
    hubDidRaw = await didRes.json().catch(() => null);
    const infoObj =
      hubDidRaw && typeof hubDidRaw === 'object' && 'info' in hubDidRaw
        ? ((hubDidRaw as { info?: HubDidInfo | null }).info ?? null)
        : null;
    if (didRes.ok && infoObj?.did) {
      hubVerified = true;
      hubInfo = infoObj;
    }
  } catch {
    hubDidRaw = { note: 'ME Hub DID query timed out' };
  }

  const verified = Boolean(hubVerified || merchantMatch?.verified);

  return NextResponse.json({
    query,
    verified,
    source: hubVerified
      ? 'ME Hub On-Chain DID Module (live) + TekPayEscrow Registry'
      : merchantMatch
        ? 'TekPayEscrow Verified ME ID Registry + ME Hub Heartbeat'
        : 'Unverified on ME Hub & TekPay Registry',
    profile: merchantMatch
      ? {
          displayName: merchantMatch.name,
          category: merchantMatch.category,
          wallet: merchantMatch.wallet,
          meAddress: hubInfo?.address || merchantMatch.meAddress,
          meId: hubInfo?.did || merchantMatch.meId,
          kycLevel: hubInfo?.kycLevel || undefined,
          regionId: hubInfo?.regionId || undefined,
          didStatus: hubInfo?.status || undefined,
          settledCount: merchantMatch.settledCount,
          region: merchantMatch.region,
          verified: true,
        }
      : hubVerified && hubInfo
        ? {
            displayName: 'Verified ME ID Holder',
            wallet:
              hubInfo.subAccount ||
              hubInfo.sub_account ||
              (query.startsWith('0x') ? query : null),
            meAddress: hubInfo.address || (query.startsWith('me1') ? query : null),
            meId: hubInfo.did || query,
            kycLevel: hubInfo.kycLevel || undefined,
            regionId: hubInfo.regionId || undefined,
            didStatus: hubInfo.status || undefined,
            verified: true,
          }
        : null,
    meHubProof: {
      cosmosChainId,
      cosmosHeight,
      evmHeight,
      endpointCalled: hubEndpointCalled,
      rawResponse: hubDidRaw,
    },
  });
}
