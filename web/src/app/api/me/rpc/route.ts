import { NextRequest, NextResponse } from 'next/server';
import { ME_SERVER_EVM_RPC } from '@/lib/me-network';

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
 * HTTPS EVM JSON-RPC proxy to ME Network Testnet (`http://118.175.0.249:8545`).
 * Eliminates browser mixed-content failures when TekPay is hosted on HTTPS.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as unknown;
    if (!isAllowedPayload(body)) {
      return NextResponse.json(
        { error: 'Unsupported or disallowed JSON-RPC method.' },
        { status: 400 }
      );
    }

    const upstream = await fetch(ME_SERVER_EVM_RPC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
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

export async function GET() {
  try {
    const res = await fetch(ME_SERVER_EVM_RPC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([
        { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
        { jsonrpc: '2.0', id: 2, method: 'eth_blockNumber', params: [] },
      ]),
      signal: AbortSignal.timeout(6000),
      cache: 'no-store',
    });
    const arr = (await res.json()) as Array<{ id: number; result?: string }>;
    const chainHex = arr.find((r) => r.id === 1)?.result || '0x190';
    const blockHex = arr.find((r) => r.id === 2)?.result || '0x0';
    return NextResponse.json({
      ok: true,
      network: 'ME Network Testnet',
      chainId: Number.parseInt(chainHex, 16),
      chainIdHex: chainHex,
      latestBlock: Number.parseInt(blockHex, 16),
      upstream: 'ME Network Testnet EVM (proxied via HTTPS)',
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'RPC offline' },
      { status: 502 }
    );
  }
}
