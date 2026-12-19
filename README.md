# TekPay

**ME ID–Verified Consumer Payments, Pan-African Fiat Rails, Merchant Commerce & Guardrailed AI on Meta Earth Network**

> Built by **Team Tekfir** (`HARBOR-S-TEKFIR`) for **Meta Earth Hackathon 2026: HARBOR** — Primary Track: **Consumer Products & Payments**.
>
> **Live App:** https://usetekpay.xyz · **X:** https://x.com/useTekPay · **Networks:** ME Network Mainnet (`chainId: 2404`) & Testnet (`chainId: 400`)

---

## What TekPay Does

TekPay turns **Meta Earth Network** (`MEC`, `USDT`, `USDC`) into a clean everyday payments app for individuals, African merchants, and AI agents—without forcing buyers to understand wallets or chains.

- **Live ME Network Mainnet & Testnet:** Toggle cleanly between **`Live` (ME Network Mainnet · `chainId: 2404`)** and **`Testnet` (`chainId: 400`)** on Overview and Pay & Send, with real on-chain balances (`MEC`, `USDT`, `USDC`), live Mainnet `MEC` transfers, and clickable **View details** printable receipts verified on [ME Explorer](https://explorer.mec.me).
- **10-Country African Deposits & Instant Nigerian Withdrawals:** Deposit via local Bank Transfer or Mobile Money across **10 African countries** (`NG, KE, GH, ZA, UG, TZ, RW, ZM, CM, CI`) at live exchange rates with auto-settling USDT delivery to your `me1…` address—plus instant payouts to **360+ Nigerian banks**.
- **Direct Crypto Deposits (`MEC`, `USDT`, `USDC`):** Deposit native **MEC**, **USDT**, or **USDC** directly on **ME Network Mainnet** via your scannable `me1…` QR code, or fund **USDT / USDC** from **BNB Chain (BEP-20)** and **TRON (TRC-20)**.
- **AI Assistant (Generative UI):** Deposit, withdraw, check live balances and rates, verify `@tags`, and draft payments in plain English with interactive inline cards, backed by hard on-chain spend caps and spoofed-payee protection.
- **Complete Merchant Suite:**
  - **My Shop (`/shop`):** Create up to 20 storefronts per wallet with searchable shop switching, product thumbnails, dual USD/NGN pricing, and 1-click per-item pay links.
  - **Interactive Embed Studio (`checkout.js`):** Customize item, default payment tab, button style (`Dark | Light | Outline`), and label—test the live embedded modal right in the studio, and copy **HTML**, **React / Next.js**, or a no-code **Pay link**.
  - **QR Till (`/till`):** Countertop POS standee with fullscreen customer view and printable QR.
  - **Hosted Checkout (`/pay/[orderId]`):** Clean 2-tab checkout (**Bank & MoMo** | **Crypto Wallet**) with guest checkout and printable `ReceiptCard` proofs.
- **ME ID Escrow & Guardrails (`TekPayEscrow.sol`):** Confirmation of Payee (`@tag` / `ME ID` / `me1…`), 60-min protected escrow, 1-per-ME-ID Sybil-proof promos, all-or-nothing split bills, capped recurring subscriptions, and on-chain AI agent spend policies (`maxPerTx`, rolling 24h `dailyCap`, `requireVerifiedMeId`).

---

## Live On-Chain Verification

### ME Network Mainnet (`chainId: 2404`, `me-chain`)

| Component | Endpoint / Proof |
| --- | --- |
| **EVM JSON-RPC** | `https://hub-json-rpc.me-network.me` *(proxied via `/api/me/rpc?network=mainnet`)* |
| **ME Hub Cosmos REST** | `https://hub-api.me-network.me` *(queried via `/api/me/account`)* |
| **Official Explorer** | https://explorer.mec.me |
| **Live End-to-End Fiat → ME Mainnet Proof** | Real ₦1,600 Nigerian bank deposit auto-settled as `+1.057488 USDT` on ME Mainnet → [`AF9F4883…C84ADFBE`](https://explorer.mec.me/en-US/transactions/AF9F48838DC29A6EE5757D89E66D4D414A75017B0051EF5AF95D2AD4C84ADFBE) |

### ME Network Testnet (`chainId: 400`, `mechain_400-1`)

| Component | Endpoint / Address |
| --- | --- |
| **Block Explorer** | https://www.explorer-testnet.me |
| **Verified Merchant #1 (Kola Commerce)** | `0x464Ea006F1D76a737Da56B576143aaEC97440089` (`me1ge82qph36a48xld9ddtkzsa2ajt5gqyf9kwn3s` · ME ID `2612149475788`, `KYC_LEVEL_TWO`) |
| **`TekPayUSD (tUSDT)`** | [`0xFfE18f443143CCE1EB081f915a21614ee16754E5`](https://www.explorer-testnet.me/en-US/accountDetails/me1llsc73p3g0xwr6cgr7g45gtpfmskw489ew3c3t) |
| **`TekPayEscrow`** | [`0xf512Ffc14767F4A9Ee3B837d936D47B42c836304`](https://www.explorer-testnet.me/en-US/accountDetails/me175f0ls28vl62nm3msd7exm28kskgxccycnfh36) |

| Verified Contract Action | Block | Transaction Hash |
| --- | --- | --- |
| Deploy `TekPayUSD` & `TekPayEscrow` | `#5,842,820` | [`0x5070de4a…0f9ce05`](https://www.explorer-testnet.me/en-US/transactions/A0E0B0453B5EB2A689C626D02150D2B9CB042BA7DA5CAE2E9D20108453E253E0) |
| Register Verified Merchant & 1-Per-ME-ID Promo | `#5,842,839` | [`0x0864484a…65e4b76`](https://www.explorer-testnet.me/en-US/transactions/6DB3852A2F41CDE891421B4B6E25D62EC524B953CBC520290E408D5EB7B3D6BC) |
| Lock & Release Escrow Order (`-15%` Promo) | `#5,842,860` | [`0x6d133058…c4a01f6`](https://www.explorer-testnet.me/en-US/transactions/F12348498C8E24F2DEC3D416DB76C620A53278A15F9A24571CBB773BF4021A3E) |
| Guardrailed AI Agent Pay (`AgentPaymentReceipt`) | `#5,842,861` | [`0xfe1965d6…b49f3d8`](https://www.explorer-testnet.me/en-US/transactions/C679DC00EF061BE704497F9A92031B5BC8193B1002736F11FD5506673B5E506E) |

---

## Repository Layout

```text
tekpay/
├── contracts/                   # Foundry workspace (Solidity 0.8.24, 18/18 tests incl. fuzz)
│   ├── src/
│   │   ├── TekPayUSD.sol        # Testnet tUSDT (6 decimals) + 1,000 tUSDT faucet
│   │   └── TekPayEscrow.sol     # ME ID registry, escrow, promos, splits, subs & AI guardrails
│   ├── script/Deploy.s.sol      # Deployment & verified demo merchant seeder
│   └── test/TekPayEscrow.t.sol  # Functional, adversarial & fuzz test suite
├── docs/                        # Checkout SDK integration guide
├── examples/html-store/         # Standalone HTML merchant checkout demo
└── web/                         # Next.js 15 app (App Router, Privy, viem, Tailwind)
    ├── public/checkout.js       # Drop-in embeddable merchant checkout widget
    └── src/
        ├── app/                 # /, /app, /shop, /shop/[slug], /till, /pay/[orderId], /proof, /admin, /api/*
        ├── components/          # WalletProvider, ReceiptCard, Workspace tabs, Embed Studio, Activity Receipt
        └── lib/                 # ME Network Mainnet & Testnet config, live FX, fiat & crypto rails, AI tools
```

---

## Local Development

### 1. Run Smart Contract Tests (Foundry)

```bash
cd contracts
forge test -vv
```

### 2. Run the Web App (`web/`)

```bash
cd web
cp .env.example .env.local
npm install
npm run dev
# Open http://localhost:3000
```

See [`docs/checkout-integration.md`](./docs/checkout-integration.md) for embedding TekPay Checkout on any external website.

---

## Team Tekfir

- **Filibus Yilrit Dimka (`@dimka90`)** — Team Captain, Protocol & Full-Stack Lead
- **Shaaibu (`@shaaibu7`)** — Contributor (Smart Contract Fuzz Testing, `ReceiptCard` UI & Checkout SDK Docs)

See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for contribution guidelines.
