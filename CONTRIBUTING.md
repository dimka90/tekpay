# Contributing to TekPay (Team Tekfir)

Welcome to **TekPay** for **Meta Earth Hackathon 2026: HARBOR** (`HARBOR-S-TEKFIR`).

To move fast without merge conflicts during hackathon week, each contributor works in cleanly isolated directories and opens small, focused Pull Requests against `main`.

## Directory Ownership & Isolation

| Path | Purpose | Notes |
| --- | --- | --- |
| `contracts/src/` | Core Solidity contracts (`TekPayEscrow.sol`, `TekPayUSD.sol`) | Shared protocol surface — discuss before breaking ABI signatures |
| `contracts/test/TekPayEscrow.t.sol` | Core Foundry integration tests | Maintained alongside core contract updates |
| `contracts/test/TekPayEdgeCases.t.sol` | Extended fuzz & edge-case tests | Isolated test file — safe for parallel PRs |
| `web/src/components/ReceiptCard.tsx` | Printable & shareable Payment Receipt Card | Isolated standalone UI component |
| `docs/` | Developer & merchant integration guides | Isolated markdown docs |
| `examples/` | Standalone `checkout.js` HTML / React storefront demos | Isolated example apps |

## Quick Workflow

1. Sync latest `main`:
   ```bash
   git checkout main && git pull origin main
   ```
2. Create a feature branch referencing the issue number:
   ```bash
   git checkout -b feat/issue-1-receipt-card
   ```
3. Run tests before opening a PR:
   - **Contracts:**
     ```bash
     cd contracts
     forge test -vv
     ```
   - **Web (once `web/` is scaffolded):**
     ```bash
     cd web
     pnpm install && pnpm build
     ```
4. Push your branch and open a PR targeting `main` with `Closes #<issue-number>` in the description.
