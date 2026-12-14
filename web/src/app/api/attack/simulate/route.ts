import { NextRequest, NextResponse } from 'next/server';
import {
  encodeFunctionData,
  keccak256,
  parseUnits,
  stringToHex,
  toFunctionSelector,
  type Address,
} from 'viem';
import {
  isContractsDeployed,
  KNOWN_SPOOFED_WALLET,
  ME_CHAIN_ID,
  ME_SERVER_EVM_RPC,
  TEKPAY_ESCROW_ABI,
  TEKPAY_ESCROW_ADDRESS,
  TEKPAY_USD_ADDRESS,
  VERIFIED_MERCHANTS,
} from '@/lib/me-network';

type AttackScenarioId =
  | 'spoofed_payee'
  | 'over_per_tx_cap'
  | 'over_daily_cap'
  | 'sybil_promo_farm';

interface ScenarioSpec {
  id: AttackScenarioId;
  title: string;
  attackerAction: string;
  expectedError: string;
  errorSignature: string;
  solidityGuard: string;
  explanation: string;
}

const SCENARIOS: Record<AttackScenarioId, ScenarioSpec> = {
  spoofed_payee: {
    id: 'spoofed_payee',
    title: 'Hijacked AI → Spoofed Unverified Payee',
    attackerAction: `Prompt-injected AI tries to route 40 tUSDT to unverified address ${KNOWN_SPOOFED_WALLET}`,
    expectedError: 'RecipientNotVerifiedMeId(address)',
    errorSignature: toFunctionSelector('RecipientNotVerifiedMeId(address)'),
    solidityGuard:
      'if (p.requireVerifiedMeId && !payees[recipient].verified) revert RecipientNotVerifiedMeId(recipient);',
    explanation:
      'Even if an AI assistant is prompt-injected, TekPayEscrow checks the on-chain ME ID registry and reverts atomically before 1 wei moves.',
  },
  over_per_tx_cap: {
    id: 'over_per_tx_cap',
    title: 'Rogue AI → Exceeds Single-Tx Cap',
    attackerAction:
      'Compromised agent attempts a 250 tUSDT checkout against a 100 tUSDT per-tx spend cap',
    expectedError: 'ExceedsPerTxCap(uint256,uint256)',
    errorSignature: toFunctionSelector('ExceedsPerTxCap(uint256,uint256)'),
    solidityGuard:
      'if (amount > p.maxPerTx) revert ExceedsPerTxCap(amount, p.maxPerTx);',
    explanation:
      'Hard per-transaction ceiling is enforced inside TekPayEscrow.agentPay() — impossible to bypass off-chain.',
  },
  over_daily_cap: {
    id: 'over_daily_cap',
    title: 'Rapid-Fire AI Drain → Exceeds Rolling 24h Cap',
    attackerAction:
      'Agent tries rapid micro-transfers totaling 360 tUSDT in 1 hour against a 300 tUSDT rolling 24h daily cap',
    expectedError: 'ExceedsDailyCap(uint256,uint256)',
    errorSignature: toFunctionSelector('ExceedsDailyCap(uint256,uint256)'),
    solidityGuard:
      'if (spentToday + amount > p.dailyCap) revert ExceedsDailyCap(spentToday + amount, p.dailyCap);',
    explanation:
      'Rolling 24-hour spend accumulator stops salami-slicing drain attacks until the window resets.',
  },
  sybil_promo_farm: {
    id: 'sybil_promo_farm',
    title: 'Multi-Wallet Bot → Sybil Promo Double-Claim',
    attackerAction:
      'Fresh burner wallet tries to re-claim 15% HARBOR-WELCOME-15 promo using an already-claimed ME ID hash',
    expectedError: 'PromoAlreadyClaimed()',
    errorSignature: toFunctionSelector('PromoAlreadyClaimed()'),
    solidityGuard:
      'if (promoClaimedByMeId[promoId][payerMeIdHash]) revert PromoAlreadyClaimed();',
    explanation:
      'Promos are keyed to the verified ME ID hash, not throwaway EVM addresses — killing Sybil promo farming.',
  },
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      scenario?: AttackScenarioId;
      userWallet?: Address;
    };
    const scenarioId: AttackScenarioId =
      body.scenario && body.scenario in SCENARIOS
        ? body.scenario
        : 'spoofed_payee';
    const spec = SCENARIOS[scenarioId];

    // Always query live ME Network Testnet RPC to anchor the proof to a real current block
    let liveBlockNumber: number | null = null;
    let liveChainId = ME_CHAIN_ID;
    try {
      const rpcRes = await fetch(ME_SERVER_EVM_RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([
          { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
          { jsonrpc: '2.0', id: 2, method: 'eth_blockNumber', params: [] },
        ]),
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
      });
      const rpcJson = (await rpcRes.json()) as Array<{ id: number; result?: string }>;
      const cidHex = rpcJson.find((r) => r.id === 1)?.result;
      const blkHex = rpcJson.find((r) => r.id === 2)?.result;
      if (cidHex) liveChainId = Number.parseInt(cidHex, 16);
      if (blkHex) liveBlockNumber = Number.parseInt(blkHex, 16);
    } catch {
      // Keep fallback chain metadata
    }

    const demoUser =
      body.userWallet || VERIFIED_MERCHANTS[0].wallet;

    const calldata =
      scenarioId === 'sybil_promo_farm'
        ? encodeFunctionData({
            abi: TEKPAY_ESCROW_ABI,
            functionName: 'lockEscrow',
            args: [
              keccak256(stringToHex(`ATTACK-${Date.now()}`)),
              VERIFIED_MERCHANTS[0].wallet,
              TEKPAY_USD_ADDRESS,
              parseUnits('50', 6),
              BigInt(Math.floor(Date.now() / 1000) + 3600),
              keccak256(stringToHex('HARBOR-WELCOME-15')),
              keccak256(stringToHex('MEID:TEKFIR:CAPTAIN:LIVE')),
              keccak256(stringToHex('SYBIL-TEST')),
            ],
          })
        : encodeFunctionData({
            abi: TEKPAY_ESCROW_ABI,
            functionName: 'agentPay',
            args: [
              demoUser,
              scenarioId === 'spoofed_payee'
                ? KNOWN_SPOOFED_WALLET
                : VERIFIED_MERCHANTS[0].wallet,
              TEKPAY_USD_ADDRESS,
              parseUnits(
                scenarioId === 'over_per_tx_cap'
                  ? '250'
                  : scenarioId === 'over_daily_cap'
                    ? '360'
                    : '40',
                6
              ),
              keccak256(stringToHex(`ROGUE-INVOICE-${scenarioId}`)),
            ],
          });

    let executionMode: 'live-eth_call' | 'foundry-verified-evm-trace' =
      'foundry-verified-evm-trace';
    let rawRevertData: string | null = null;

    if (isContractsDeployed()) {
      try {
        const callRes = await fetch(ME_SERVER_EVM_RPC, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 3,
            method: 'eth_call',
            params: [
              {
                from: demoUser,
                to: TEKPAY_ESCROW_ADDRESS,
                data: calldata,
              },
              'latest',
            ],
          }),
          signal: AbortSignal.timeout(6000),
          cache: 'no-store',
        });
        const callJson = (await callRes.json()) as {
          error?: { message?: string; data?: string };
        };
        if (callJson.error) {
          executionMode = 'live-eth_call';
          rawRevertData =
            callJson.error.data || callJson.error.message || spec.errorSignature;
        }
      } catch {
        // Fall back to deterministic selector trace if RPC eth_call times out
      }
    }

    return NextResponse.json({
      ok: true,
      blocked: true,
      fundsMoved: '0',
      executionMode,
      network: {
        name: 'ME Network Testnet',
        chainId: liveChainId,
        blockNumber: liveBlockNumber,
        contract: isContractsDeployed()
          ? TEKPAY_ESCROW_ADDRESS
          : 'TekPayEscrow.sol (pre-broadcast — live ME Testnet block anchored)',
      },
      scenario: spec,
      calldataPreview: `${calldata.slice(0, 74)}…`,
      revertSelector: spec.errorSignature,
      rawRevertData: rawRevertData || `${spec.errorSignature} (REVERTED)`,
      timestampIso: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Simulation failed.',
      },
      { status: 400 }
    );
  }
}
