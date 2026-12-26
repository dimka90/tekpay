import dns from 'node:dns';
import { NextRequest, NextResponse } from 'next/server';
import { ME_MAINNET_EVM_RPC, ME_SERVER_EVM_RPC } from '@/lib/me-network';

dns.setDefaultResultOrder('ipv4first');
export const dynamic = 'force-dynamic';

const ALLOWED_METHODS = new Set([
  'eth_chainId',
  'net_version',
  'eth_blockNumber',
  'eth_getBlockByNumber',
  'eth_getBlockByHash',
  'eth_getBalance',
  'eth_getCode',
  'eth_getStorageAt',
  'eth_getTransactionCount',
  'eth_getTransactionByHash',
  'eth_getTransactionReceipt',
  'eth_call',
  'eth_estimateGas',
  'eth_gasPrice',
  'eth_maxPriorityFeePerGas',
  'eth_feeHistory',
  'eth_getLogs',
  'eth_sendRawTransaction',
]);

function isAllowedPayload(payload: unknown): boolean {
  if (Array.isArray(payload)) {
    return payload.length > 0 && payload.length <= 20 && payload.every(isAllowedPayload);
  }
  if (!payload || typeof payload !== 'object') return false;
  const method = (payload as { method?: unknown }).method;
  return typeof method === 'string' && ALLOWED_METHODS.has(method);
}

/**
 * HTTPS EVM JSON-RPC proxy to ME Network Testnet (chainId 400) or Mainnet (chainId 2404).
 * Pass `?network=mainnet` for live ME Network Mainnet (`https://hub-json-rpc.me-network.me`).
 */
export async function POST(req: NextRequest) {
  try {
    const network = new URL(req.url).searchParams.get('network') === 'mainnet' ? 'mainnet' : 'testnet';
    const upstreamUrl = network === 'mainnet' ? ME_MAINNET_EVM_RPC : ME_SERVER_EVM_RPC;

    const body = (await req.json()) as unknown;
    if (!isAllowedPayload(body)) {
      return NextResponse.json(
        { error: 'Unsupported or disallowed JSON-RPC method.' },
        { status: 400 }
      );
    }

    const upstream = await fetch(upstreamUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(network === 'testnet' ? 3000 : 8000),
      cache: 'no-store',
    });

    const text = await upstream.text();
    let normalized = text;
    try {
      const parsed = JSON.parse(text) as unknown;
      const patchItem = (item: unknown) => {
        if (
          item &&
          typeof item === 'object' &&
          'result' in item &&
          item.result &&
          typeof item.result === 'object' &&
          'transactionHash' in item.result &&
          'gasUsed' in item.result &&
          !('effectiveGasPrice' in item.result)
        ) {
          (item.result as Record<string, unknown>).effectiveGasPrice = '0x7';
        }
      };
      if (Array.isArray(parsed)) parsed.forEach(patchItem);
      else patchItem(parsed);
      normalized = JSON.stringify(parsed);
    } catch {
      // Pass upstream body verbatim if non-JSON
    }
    return new NextResponse(normalized, {
      status: upstream.status,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `ME Network RPC proxy error: ${err.message}`
            : 'ME Network RPC proxy unreachable',
      },
      { status: 502 }
    );
  }
}

async function fetchRpcBatch(upstreamUrl: string) {
  const payload = JSON.stringify([
    { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
    { jsonrpc: '2.0', id: 2, method: 'eth_blockNumber', params: [] },
  ]);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(upstreamUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        signal: AbortSignal.timeout(8000),
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as Array<{ id: number; result?: string }>;
    } catch (err) {
      if (attempt === 1) throw err;
    }
  }
  throw new Error('RPC unreachable');
}

export async function GET(req: NextRequest) {
  const network = new URL(req.url).searchParams.get('network') === 'mainnet' ? 'mainnet' : 'testnet';
  const upstreamUrl = network === 'mainnet' ? ME_MAINNET_EVM_RPC : ME_SERVER_EVM_RPC;
  try {
    const arr = await fetchRpcBatch(upstreamUrl);
    const chainHex =
      arr.find((r) => r.id === 1)?.result || (network === 'mainnet' ? '0x964' : '0x190');
    const blockHex = arr.find((r) => r.id === 2)?.result || '0x0';
    return NextResponse.json({
      ok: true,
      network: network === 'mainnet' ? 'ME Network Mainnet' : 'ME Network Testnet',
      chainId: Number.parseInt(chainHex, 16),
      chainIdHex: chainHex,
      latestBlock: Number.parseInt(blockHex, 16),
      upstream:
        network === 'mainnet'
          ? 'ME Network Mainnet EVM (https://hub-json-rpc.me-network.me)'
          : 'ME Network Testnet EVM (proxied via HTTPS)',
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'RPC offline' },
      { status: 502 }
    );
  }
}
