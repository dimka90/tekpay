# TekPay

**Local bank & mobile money to ME Network. Payments, shops, and guardrailed AI — verified by ME ID.**

TekPay turns **Meta Earth Network** (`MEC`, `USDT`, `USDC`) into an everyday payments and commerce app for people, African businesses, and AI assistants. Fund your ME address directly from **Bank Transfer & Mobile Money across 10 African countries** or crypto on **ME Network, BNB Chain, and TRON**, withdraw straight to **360+ Nigerian banks**, launch shops with a two-line checkout widget or printable QR Till, and verify payees and spend limits on-chain with **ME ID**.

| | |
| --- | --- |
| **Live App** | https://usetekpay.xyz |
| **Demo Video (5 min, English CC)** | [youtu.be/qjSZAMgVHwo](https://youtu.be/qjSZAMgVHwo) |
| **Demo Shop & Checkout Widget** *(no login)* | https://usetekpay.xyz/demo-shop |
| **AI Guardrails & Live Attack Playground** *(no login)* | https://usetekpay.xyz/agents |
| **Countertop QR Till** | https://usetekpay.xyz/till |
| **1-per-ME-ID Mainnet Pilot** | https://usetekpay.xyz/claim |
| **Live On-Chain Proof & ME Hub DID Inspector** | https://usetekpay.xyz/proof |
| **Checkout SDK Guide** | [`docs/checkout-integration.md`](./docs/checkout-integration.md) |
| **X** | [@useTekPay](https://x.com/useTekPay) |

Built by **Team Tekfir** (`HARBOR-S-TEKFIR`) for **Meta Earth Hackathon 2026: HARBOR** — Primary Track: **Consumer Products & Payments**. Runs live on **ME Network Mainnet (`chainId: 2404`, `me-chain`)** and **ME Network Testnet (`chainId: 400`, `mechain_400-1`)**.

---

## The problem

Across Africa, more people and businesses want to earn, hold, and settle in stable digital dollars (`USDT`/`USDC`) and `MEC` on **Meta Earth Network** — yet everyday life still runs on local bank transfers and mobile money (`NGN`, `KES`, `GHS`, `UGX`, `TZS`, `RWF`, `ZMW`, `XOF`).

1. **Broken fiat-to-ME rails:** Getting from a Nigerian bank account or East/West African Mobile Money wallet onto ME Network today means trusting P2P brokers, paying wide spreads, waiting on manual confirmations, and copying raw `0x…` / `me1…` addresses with zero recipient verification.
2. **No simple merchant checkout:** Local online stores and physical shops cannot accept bank transfers, mobile money, or ME Network crypto without building custom checkout infrastructure — and digital promo codes get farmed by Sybil wallets in minutes.
3. **Unbounded AI wallets:** Consumers want AI assistants to price FX, prepare deposits, and pay invoices in plain English, yet handing an AI agent access to a wallet without **hard on-chain spending caps and verified-merchant checks** leaves funds exposed to prompt injection or spoofed payees.

---

## The solution

| Who | What they can do |
| --- | --- |
| **A person** | Sign in with Google, Email, or Wallet (instant `me1…` / `0x…` ME address, no seed phrase required). **Deposit** via local Bank Transfer or Mobile Money across **10 African countries** (starting from `$1` in Nigeria & Côte d'Ivoire) or deposit crypto directly on **ME Network (`MEC`, `USDT`, `USDC`)**, **BNB Chain**, and **TRON**. **Send** `MEC` or `USDT` to any `@tag`, `me1…`, or `0x…` with live **Confirmation of Payee**, **withdraw** directly to **360+ Nigerian banks** (with live bank account-name verification before sending), claim a `@tag`, and view/print verified receipts linked to ME Explorer. |
| **A business / shop** | Create up to **20 storefronts** per wallet in **My Shop** (`/shop`) with searchable shop switching, product thumbnails, dual USD/NGN pricing, and instant shareable item pay links. Print a countertop **QR Till** (`/till`) for walk-in customers, or embed **TekPay Checkout** into any HTML, React, or Next.js site in two lines via the interactive **Embed Studio**. Buyers check out with **Bank & MoMo** or **Crypto Wallet** (no sign-in needed) and get printable receipts. Run **1-per-ME-ID Sybil-proof promos** and **60-minute escrow protection**. |
| **An AI assistant** | Chat in plain English inside **AI** (`/app?tab=ai`) or try the public playground (`/agents`) to check live balances & FX rates, prepare deposits and withdrawals, verify `@tags`, and draft payments using **Generative UI** inline cards. Autonomous agent spending is bounded at the smart-contract level in `TekPayEscrow.sol` (`maxPerTx`, rolling 24h `dailyCap`, `requireVerifiedMeId`) — even a compromised prompt reverts on-chain. |

Every bank withdrawal checks the **real account holder's name from the bank** before money moves, and every `@tag` or ME ID lookup verifies **live on ME Hub** so wrong addresses and impersonated merchants are caught up front.

---

## What Meta Earth Network does

| Meta Earth piece | Where TekPay uses it | Code |
| --- | --- | --- |
| **ME Network Mainnet (`me-chain`, `chainId: 2404`)** | Reads real Mainnet `MEC`, `USDT`, and `USDC` balances & tx history from ME Hub Cosmos REST (`hub-api.me-network.me`) and executes live Mainnet `MEC` transfers over EVM JSON-RPC (`hub-json-rpc.me-network.me`) | `web/src/app/api/me/account/route.ts`, `web/src/app/api/me/rpc/route.ts`, `web/src/lib/onchain-p2p.ts` |
| **ME Hub DID / ME ID Verification** | Queries live Mainnet & Testnet ME Hub (`/metaearth/did/did`, `DID_STATUS_ACTIVE`) for Confirmation of Payee, verified merchant badges, and 1-per-ME-ID pilot claims — privacy-masked (`••••5788`) in public responses | `web/src/lib/me-hub-verify.ts`, `web/src/app/api/me/did/route.ts`, `web/src/app/api/claim/route.ts` |
| **Meta Earth Gravity Bridge (BNB Chain & TRON → ME Mainnet)** | Integrates the official Meta Earth Bridge contracts on BSC (`0x84A2…7ED9`) and TRON (`TUup…pDmv`) for direct `USDT`/`USDC` deposits and automatic server-side settlement from African fiat deposits straight to the user's `me1…` Mainnet address | `web/src/lib/me-bridge.ts`, `web/src/lib/bsc-auto-bridge.ts`, `web/src/components/workspace/me-bridge-panel.tsx` |
| **ME Network Testnet (`mechain_400-1`, `chainId: 400`) + `TekPayEscrow.sol`** | Deployed Solidity contracts powering 60-min protected escrow, 1-per-ME-ID Sybil-proof promos, atomic split bills, capped recurring subscriptions, on-chain AI spend policies, and a free `1,000 tUSDT` hourly faucet | `contracts/src/TekPayEscrow.sol`, `contracts/src/TekPayUSD.sol`, `web/src/lib/onchain-escrow.ts` |
| **ME Explorer Resolution** | Automatically converts `0x…` addresses to Bech32 `me1…` and resolves EVM `0x…` tx hashes to ME Hub Cosmos hashes so every Mainnet (`explorer.mec.me`) and Testnet (`www.explorer-testnet.me`) receipt link opens cleanly with zero 404s | `web/src/lib/me-network.ts`, `web/src/app/api/me/explorer/route.ts` |

---

## See it working

You can test the hosted app in under two minutes without creating an account or spending real money:

### 1. Hosted checkout & demo shop (no login)
Open **https://usetekpay.xyz/demo-shop**, pick any item, and click **Pay with TekPay**.
- Under **Bank & MoMo**, switch across all **10 African countries** (`NG, KE, GH, UG, TZ, RW, ZM, CI, SN, BJ`) to see live conversion quotes.
- Under **Crypto Wallet**, inspect **BNB Chain (Mainnet)**, **TRON (Mainnet)**, or **ME Wallet (Testnet)**.

### 2. Live on-chain AI guardrail & attack defense (no login)
Open **https://usetekpay.xyz/agents** and run the live attack simulations. TekPay sends real read-only `eth_call` checks against `TekPayEscrow.sol` on ME Network Testnet and shows the exact EVM revert when an AI agent tries to exceed its per-tx/daily cap or pay an unverified address.

### 3. Live ME Hub DID lookup via `curl`
```bash
curl -s "https://usetekpay.xyz/api/me/did?query=@kola"
```
Returns live ME Hub verification status, privacy-masked ME ID (`••••5788`), Bech32 `me1…` address, EVM sub-account, and live Mainnet + Testnet block heights.

### 4. Two-line merchant checkout embed
Drop `checkout.js` onto any HTML, React, or Next.js page (see [`examples/html-store/index.html`](./examples/html-store/index.html) and [`docs/checkout-integration.md`](./docs/checkout-integration.md)):

```html
<script src="https://usetekpay.xyz/checkout.js" async></script>
<button
  data-tekpay-checkout
  data-merchant="0x464Ea006F1D76a737Da56B576143aaEC97440089"
  data-shop-name="Kola Commerce"
  data-amount="10.00"
  data-token="NGN"
  data-style="dark"
>
  Pay with TekPay
</button>
```

---

## Live proof

### ME Network Mainnet (`chainId: 2404`, `me-chain`)

| What | Result | Check it |
| --- | --- | --- |
| **Live Nigerian Bank → ME Network Mainnet deposit** | Real ₦1,600 transfer auto-settled as `+1.057488 USDT` straight to ME Mainnet | [ME Explorer (`AF9F4883…C84ADFBE`)](https://explorer.mec.me/en-US/transactions/AF9F48838DC29A6EE5757D89E66D4D414A75017B0051EF5AF95D2AD4C84ADFBE) |
| **Live Mainnet ME ID Pilot verification (`/claim`)** | Community user `@ph0enix` (`••••7231`) verified live on `me-chain` (`DID_STATUS_ACTIVE`) with 1-per-ME-ID slot reserved | https://usetekpay.xyz/claim |
| **Official Meta Earth Bridge (BNB Chain → ME Mainnet)** | Live BEP-20 `USDT` / `USDC` deposit & auto-settlement contract | [BscScan (`0x84A2…7ED9`)](https://bscscan.com/address/0x84A28dCeCF6fe454c61564EC22a2949a5B1e7ED9) |
| **Official Meta Earth Bridge (TRON → ME Mainnet)** | Live TRC-20 `USDT` / `USDC` deposit contract | [TronScan (`TUup…pDmv`)](https://tronscan.org/#/contract/TUupXAzUS8HsSxY1Q16YNobZmL2ABrpDmv) |

### ME Network Testnet (`chainId: 400`, `mechain_400-1`)

| Contract / Action | Block | Check it |
| --- | --- | --- |
| **`TekPayEscrow.sol`** | `#5,842,820` | [ME Explorer (`me175f0ls…`)](https://www.explorer-testnet.me/en-US/accountDetails/me175f0ls28vl62nm3msd7exm28kskgxccycnfh36) · `0xf512Ffc14767F4A9Ee3B837d936D47B42c836304` |
| **`TekPayUSD.sol` (`tUSDT` + Faucet)** | `#5,842,820` | [ME Explorer (`me1llsc73…`)](https://www.explorer-testnet.me/en-US/accountDetails/me1llsc73p3g0xwr6cgr7g45gtpfmskw489ew3c3t) · `0xFfE18f443143CCE1EB081f915a21614ee16754E5` |
| Deploy `TekPayEscrow` | `#5,842,820` | [ME Explorer (`A0E0B045…`)](https://www.explorer-testnet.me/en-US/transactions/A0E0B0453B5EB2A689C626D02150D2B9CB042BA7DA5CAE2E9D20108453E253E0) |
| Deploy `TekPayUSD` | `#5,842,820` | [ME Explorer (`14A5FA66…`)](https://www.explorer-testnet.me/en-US/transactions/14A5FA660DB56372DB8645F614C3B3DC22BC2ABDCEE4CF60C24C14176D42CDE8) |
| Create 1-Per-ME-ID Promo (`HARBOR-WELCOME-15`) | `#5,842,839` | [ME Explorer (`6DB3852A…`)](https://www.explorer-testnet.me/en-US/transactions/6DB3852A2F41CDE891421B4B6E25D62EC524B953CBC520290E408D5EB7B3D6BC) |
| Set On-Chain AI Spend Policy | `#5,842,852` | [ME Explorer (`1D8F9ED8…`)](https://www.explorer-testnet.me/en-US/transactions/1D8F9ED8B9CD71DDE01769DD39AD9D90678FB92275F9E50068D22F101EA09B89) |
| Lock & Release Escrow Order (`-15%` Promo) | `#5,842,860` | [ME Explorer (`F1234849…`)](https://www.explorer-testnet.me/en-US/transactions/F12348498C8E24F2DEC3D416DB76C620A53278A15F9A24571CBB773BF4021A3E) |
| Guardrailed AI Agent Pay (`AgentPaymentReceipt`) | `#5,842,861` | [ME Explorer (`C679DC00…`)](https://www.explorer-testnet.me/en-US/transactions/C679DC00EF061BE704497F9A92031B5BC8193B1002736F11FD5506673B5E506E) |

All live telemetry, contracts, paginated proofs, and ME Hub lookups are also viewable at **https://usetekpay.xyz/proof**.

---

## What is real, and what is on testnet

- **Live on ME Network Mainnet (`chainId: 2404`) with real money:**
  - Local Bank Transfer & Mobile Money deposits across **10 African countries** (`NG, KE, GH, UG, TZ, RW, ZM, CI, SN, BJ`) with live quotes (`$1` min in Nigeria & Côte d'Ivoire; `~$10` min on regional mobile money rails) and automatic `USDT` settlement onto ME Mainnet.
  - Instant fiat withdrawals to **360+ Nigerian bank accounts** with live account-name lookup.
  - Direct Mainnet crypto deposits (`MEC`, `USDT`, `USDC` on ME Network; `USDT`/`USDC` from BNB Chain & TRON) and real Mainnet `MEC` transfers.
  - Live Mainnet **ME Hub DID KYC verification**, merchant storefronts, `@tags`, and Back Office (`/admin`) persisted on a mounted Railway volume (`/data` via `TEKPAY_DATA_DIR`).
- **Live on ME Network Testnet (`chainId: 400`):**
  - `TekPayEscrow.sol` (60-min escrow, 1-per-ME-ID promos, split bills, capped recurring subscriptions, on-chain AI spend policies) and `TekPayUSD.sol` (`1,000 tUSDT` hourly faucet) so anyone worldwide can test every smart-contract flow for free.
- **Not yet / next phase:**
  - Local bank payouts outside Nigeria (currently Nigeria-only for bank cash-outs; crypto withdrawals work globally).
  - Mainnet deployment and external security audit of `TekPayEscrow.sol`.
  - Automatic Mainnet MEC pilot drip (`MAINNET_PILOT_PRIVATE_KEY` is intentionally unset in pilot so verified Mainnet `/claim` entries queue cleanly in `/admin` for manual review instead of auto-spending from a hot wallet).

---

## Run it locally

### 1. Run Smart Contract Tests (Foundry)

```bash
cd contracts
forge test -vv
```
Runs all **18 / 18 tests** (`7` core escrow/promo/split/subscription/AI-policy tests in `TekPayEscrow.t.sol` + `11` edge-case & 256-run fuzz tests in `TekPayEdgeCases.t.sol`).

### 2. Run the Web App (`web/`)

```bash
cd web
cp .env.example .env.local
npm install
npm run dev
# Open http://localhost:3000
```

### 3. Type-check & Production Build

```bash
cd web
npx tsc --noEmit
npm run build
```

---

## How it is built

| Part | Path |
| --- | --- |
| Smart contracts (`TekPayEscrow.sol`, `TekPayUSD.sol`) & Foundry tests (`18/18` incl. fuzz) | `contracts/src/`, `contracts/test/` |
| ME Network Mainnet (`2404`) & Testnet (`400`) config, Explorer URL resolution & live redirect | `web/src/lib/me-network.ts`, `web/src/app/api/me/explorer/route.ts` |
| Live ME Hub DID verification (Mainnet + Testnet) & privacy masking | `web/src/lib/me-hub-verify.ts`, `web/src/app/api/me/did/route.ts` |
| Meta Earth Gravity Bridge (BNB Chain & TRON) & automatic BSC → ME Mainnet relayer | `web/src/lib/me-bridge.ts`, `web/src/lib/bsc-auto-bridge.ts` |
| 10-country African fiat deposits & Nigerian bank payouts (live quotes, lookups, webhooks) | `web/src/lib/switch.ts`, `web/src/lib/switch-countries.ts` |
| On-chain P2P (`MEC` Mainnet + Testnet) & `TekPayEscrow` client calls | `web/src/lib/onchain-p2p.ts`, `web/src/lib/onchain-escrow.ts` |
| Generative UI AI assistant (OpenServ reasoning + structured payment/deposit tools) | `web/src/lib/openserv-ai.ts`, `web/src/app/api/ai/` |
| Drop-in merchant checkout widget, Embed Studio, printable receipts & HTML demo | `web/public/checkout.js`, `web/src/components/workspace/shop-embed-studio.tsx`, `web/src/components/ReceiptCard.tsx`, `web/src/components/workspace/activity-receipt-modal.tsx`, `examples/html-store/index.html` |
| Back Office (`/admin`), signed `HttpOnly` admin sessions, rail kill switches & persistent `/data` storage | `web/src/lib/admin.ts`, `web/src/lib/data-dir.ts`, `web/src/app/api/admin/` |

---

## Team & Disclosure

- **Team Tekfir (`HARBOR-S-TEKFIR`):**
  - **Filibus Yilrit Dimka (`@dimka90`)** — Team Captain, Protocol & Full-Stack Lead
  - **Shaaibu (`@shaaibu7`)** — Contributor (Smart Contract Fuzz Testing, `ReceiptCard` UI & Checkout SDK Docs)
- **Stack & Infrastructure:** Next.js 15 (App Router), React, Tailwind CSS, Solidity 0.8.24 / Foundry, viem, Privy (embedded wallets & social login), OpenServ AI, Switch (Pan-African fiat rails), Meta Earth Network (`me-chain` & `mechain_400-1`), and Railway (with persistent `/data` volume).
- **Contributing:** See [`CONTRIBUTING.md`](./CONTRIBUTING.md).

## License

MIT. See [LICENSE](./LICENSE).
