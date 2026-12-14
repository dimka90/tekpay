# TekPay

**ME ID–Verified Consumer Payments, Merchant Checkout & Guardrailed AI Escrow on Meta Earth Network**

> Built by **Team Tekfir** (`HARBOR-S-TEKFIR`) for **Meta Earth Hackathon 2026: HARBOR** — Primary Track: **Consumer Products & Payments**.

---

## Why TekPay?

Everyday crypto payments fail regular people for three reasons:
1. **Address spoofing & P2P scam risk:** Paying an unknown `0x...` address has no human verification, no escrow protection, and no local bank account-name verification.
2. **Promo & merchant bot abuse:** Without Proof-of-Personhood, merchant discounts get drained by throwaway wallets.
3. **Unbounded AI & subscription approvals:** Giving an AI assistant or recurring merchant wallet access without hard on-chain spend caps risks full wallet drains.

**TekPay solves all three natively on Meta Earth Network (`chainId: 400`):**
- **ME ID Confirmation of Payee:** Links ME Hub Cosmos DID (`me1...` / `ME ID`) to EVM settlement wallets (`0x...`) so payers verify *who* they are paying before funds move.
- **Unified On-Chain Escrow (`TekPayEscrow.sol`):** Powers protected merchant orders, 1-per-ME-ID Sybil-proof promos, all-or-nothing group split bills, capped recurring subscriptions, and on-chain guardrailed AI agent spend policies (`maxPerTx`, rolling 24h `dailyCap`, `requireVerifiedMeId`).
- **Global First, Emerging-Market Proven (`USD | EUR | NGN`):** Launches with a 2-way Nigerian Naira (`₦`) bank corridor featuring **367 Nigerian banks**, **live 10-digit NUBAN account-name lookup**, live FX quotes, and ME Network Escrow settlement.
- **2-Line Embeddable Checkout SDK (`checkout.js`):** Any merchant storefront drops in one script tag to accept `MEC` and `tUSDT` with live ME ID verification and escrow receipts.

---

## Repository Layout

```text
tekpay/
├── contracts/                 # Foundry workspace (Solidity 0.8.24, EVM target: paris)
│   ├── src/
│   │   ├── TekPayUSD.sol      # Testnet tUSDT (6 decimals) + 1,000 tUSDT faucet
│   │   └── TekPayEscrow.sol   # Unified ME ID registry, escrow, promos, splits, subs & AI guardrails
│   ├── script/Deploy.s.sol    # ME Network Testnet deployment & demo merchant/promo seeder
│   ├── test/TekPayEscrow.t.sol# Functional & adversarial revert test suite
│   └── abi/                   # Exported JSON ABIs for frontend & SDK consumers
├── docs/                      # Architecture & checkout.js integration docs
├── examples/                  # Standalone merchant integration demos
└── web/                       # Next.js 15 app, /api/me/* HTTPS proxies, Privy + ME Wallet
    ├── public/checkout.js     # 2-line embeddable merchant checkout widget
    └── src/
        ├── app/               # /, /app (5 tabs), /demo-shop, /pay/[orderId], /till, /api/*
        ├── components/        # Wallet/Privy provider, SiteNav, LiveGuardPreview, Workspace tabs
        └── lib/               # ME Network config, live FX, 300+ Nigerian banks/NUBAN, 5-layer AI guard
```

---

## Smart Contract Primitives (`contracts/src/TekPayEscrow.sol`)

1. **ME ID Payee & Merchant Registry** — `registerPayee`, `registerVerifiedPayee`, `setPayeeVerified`, on-chain `settledCount`, `disputeCount`, and `totalVolume`.
2. **Escrowed Merchant Orders & Bank Cashout Locks** — `lockEscrow` (native `MEC` or ERC-20 `tUSDT`), `confirmRelease`, and permissionless `refundExpired`.
3. **Sybil-Proof 1-Per-ME-ID Promos** — `createPromo`, `setPromoActive`, enforced on-chain via `promoClaimedByMeId[promoId][payerMeIdHash]` so bots cannot farm discounts.
4. **All-or-Nothing Group Split-Bill Escrow** — `createSplitBill`, `contributeSplit` (atomically settles to merchant at 100% funded), `refundSplit` on timeout, and `getSplitBill`.
5. **Capped Recurring Subscriptions** — `createPlan`, `subscribe` (with strict `maxPerPeriod` user cap), `topUpSubscription`, `chargeSubscription`, and instant 1-click `cancelSubscription` with prepaid refund.
6. **On-Chain AI Agent Spend Policy & Provenance** — `setAgentPolicy`, `depositAgentReserve`, `withdrawAgentReserve`, and `agentPay` enforcing `maxPerTx`, rolling 24h `dailyCap`, optional `requireVerifiedMeId`, and emitting `AgentPaymentReceipt`.

---

## ME Network Testnet Deployment (`chainId: 400`)

| Component | Endpoint / Address |
| --- | --- |
| **Network** | ME Network Testnet (`mechain_400-1`, EVM `chainId: 400`) |
| **EVM JSON-RPC** | `http://118.175.0.249:8545` *(proxied via `/api/me/rpc` over HTTPS in `web/`)* |
| **ME Hub Cosmos REST / DID** | `http://118.175.0.249:1317` *(proxied via `/api/me/did` over HTTPS in `web/`)* |
| **Block Explorer** | `https://www.explorer-testnet.me/` |
| **`TekPayUSD (tUSDT)`** | *Pending faucet funding & live broadcast* |
| **`TekPayEscrow`** | *Pending faucet funding & live broadcast* |

---

## Local Development

### 1. Run Smart Contract Tests (Foundry)

```bash
cd contracts
forge test -vv
```

### 2. Deploy to ME Network Testnet (`chainId: 400`)

```bash
cd contracts
cp .env.example .env
# Add DEPLOYER_PRIVATE_KEY funded with Testnet MEC from https://www.mec.me -> Developer Center -> Faucet
set -a && source .env && set +a
forge script script/Deploy.s.sol:DeployTekPay \
  --rpc-url me_testnet \
  --broadcast \
  --legacy
```

### 3. Run the TekPay Web App (`web/`)

```bash
cd web
cp .env.example .env.local
pnpm install
pnpm dev
# Open http://localhost:3000
```

---

## Team Tekfir

- **Filibus Yilrit Dimka (`@dimka90`)** — Team Captain, Protocol & Full-Stack Lead
- **Shaaibu** — Contributor (Smart Contract Testing, UI Components & Merchant SDK Docs)

See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for non-blocking contribution guidelines.
