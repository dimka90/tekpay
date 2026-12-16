# TekPay

**ME ID–Verified Consumer Payments, Merchant Checkout & Guardrailed AI Escrow on Meta Earth Network**

> Built by **Team Tekfir** (`HARBOR-S-TEKFIR`) for **Meta Earth Hackathon 2026: HARBOR** — Primary Track: **Consumer Products & Payments**.
>
> **Live App:** https://tekpay.up.railway.app · **X:** https://x.com/useTekPay · **Network:** ME Network Testnet (`chainId: 400`)

---

## Why TekPay?

Everyday crypto payments fail regular people for three reasons:
1. **Address spoofing & P2P scam risk:** Paying an unknown `0x...` address has no human verification, no escrow protection, and no local bank account-name verification.
2. **Promo & merchant bot abuse:** Without Proof-of-Personhood, merchant discounts get drained by throwaway wallets.
3. **Unbounded AI & subscription approvals:** Giving an AI assistant or recurring merchant wallet access without hard on-chain spend caps risks full wallet drains.

**TekPay solves all three natively on Meta Earth Network (`chainId: 400`):**
- **ME ID Confirmation of Payee:** Links ME Hub Cosmos DID (`me1...` / `ME ID`) to EVM settlement wallets (`0x...`) so payers verify *who* they are paying before funds move.
- **Unified On-Chain Escrow (`TekPayEscrow.sol`):** Powers protected merchant orders, 1-per-ME-ID Sybil-proof promos, all-or-nothing group split bills, capped recurring subscriptions, and on-chain guardrailed AI agent spend policies (`maxPerTx`, rolling 24h `dailyCap`, `requireVerifiedMeId`).
- **Global First, Emerging-Market Proven (`USD | EUR | NGN`):** Launches with a 2-way Nigerian Naira (`₦`) bank corridor featuring **300+ Nigerian banks**, **live Paystack 10-digit NUBAN account-name lookup**, live FX quotes, and ME Network Escrow settlement.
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
| **Deployer / Verified Merchant #1** | `0x464Ea006F1D76a737Da56B576143aaEC97440089` (`me1ge82qph36a48xld9ddtkzsa2ajt5gqyf9kwn3s` · Live Testnet ME ID **`2612149475788`**, `DID_STATUS_ACTIVE`, `KYC_LEVEL_TWO`) |
| **`TekPayUSD (tUSDT)`** | [`0xFfE18f443143CCE1EB081f915a21614ee16754E5`](https://www.explorer-testnet.me/address/0xFfE18f443143CCE1EB081f915a21614ee16754E5) |
| **`TekPayEscrow`** | [`0xf512Ffc14767F4A9Ee3B837d936D47B42c836304`](https://www.explorer-testnet.me/address/0xf512Ffc14767F4A9Ee3B837d936D47B42c836304) |

### Live Verified On-Chain Proofs (ME Network Testnet)

| Action | Block | Transaction Hash |
| --- | --- | --- |
| Deploy `TekPayUSD` | `#5,842,820` | [`0x9895d5ce...3fbc1e1`](https://www.explorer-testnet.me/tx/0x9895d5ce1cc9a4239433a0f74afb7c678f9d0c60aaf11d08a3abf0ffc3fbc1e1) |
| Deploy `TekPayEscrow` | `#5,842,820` | [`0x5070de4a...0f9ce05`](https://www.explorer-testnet.me/tx/0x5070de4a436827f6bbf5e2e167e0f480132e74fb4707a5928d57ee3000f9ce05) |
| Register Verified Merchant (Kola Commerce) | `#5,842,836` | [`0xeb6e3f7e...a31d13a`](https://www.explorer-testnet.me/tx/0xeb6e3f7e080757d99642418022e8db2782901fd515eec85da18656d2ea31d13a) |
| Create 1-Per-ME-ID Promo (`HARBOR-WELCOME-15`) | `#5,842,839` | [`0x0864484a...65e4b76`](https://www.explorer-testnet.me/tx/0x0864484adc1e37246b791b4e8e3ad02225f71d0227cfa7cbb791efd1465e4b76) |
| Set On-Chain AI Spend Policy (`100/tx`, `300/day`, ME ID Only) | `#5,842,852` | [`0x90d7df71...2f37660`](https://www.explorer-testnet.me/tx/0x90d7df7129b4dcb759f4250b84ff366efa071f65e28190877b51c67322f37660) |
| Lock Escrow Order (`25 tUSDT -15% Promo → 21.25 tUSDT`) | `#5,842,859` | [`0x332d6eea...6ed7107`](https://www.explorer-testnet.me/tx/0x332d6eea9e557ff8763e85adc96bc3754db563d1526ed559338742f146ed7107) |
| Confirm Release Escrow Order | `#5,842,860` | [`0x6d133058...c4a01f6`](https://www.explorer-testnet.me/tx/0x6d13305857ed88448a1504428e143f61ab575b499811fc7230e156b52c4a01f6) |
| Guardrailed AI Agent Pay (`20 tUSDT` · `AgentPaymentReceipt`) | `#5,842,861` | [`0xfe1965d6...b49f3d8`](https://www.explorer-testnet.me/tx/0xfe1965d615db80bc707363928a694ee533f93a3ad26de5a2a109aab4eb49f3d8) |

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
