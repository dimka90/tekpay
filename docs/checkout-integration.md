# TekPay Checkout Widget Integration Guide

Drop TekPay's zero-dependency `checkout.js` widget onto any website to accept **local bank & mobile money across 10 African countries (Switch)**, **BNB Chain & TRON USDT**, and **MEC / tUSDT on Meta Earth Network (`chainId: 400`)** with **ME ID verified escrow protection** and Sybil-proof **1-per-ME-ID promos**.

---

## Quickstart (2-Line Integration)

Paste the script tag and attach `data-tekpay-checkout` to any button or clickable element:

```html
<script src="https://tekpay.up.railway.app/checkout.js" async></script>
<button
  data-tekpay-checkout
  data-merchant="0x464Ea006F1D76a737Da56B576143aaEC97440089"
  data-merchant-meid="2612149475788"
  data-amount="25.00"
  data-currency="USD"
  data-token="tUSDT"
  data-promo="HARBOR-WELCOME-15"
  data-item="Kola Roast Coffee Bundle"
>
  Pay with TekPay
</button>
```

When a shopper clicks the button, `checkout.js` opens a hosted TekPay checkout modal pointing to `/pay/<orderId>?...&embed=1`. No build step, SDK bundle, or wallet library is required on your storefront.

---

## Data-Attribute Reference

| Attribute | Required | Default | Description |
| --- | --- | --- | --- |
| `data-tekpay-checkout` | **Yes** | — | Marks the element as a TekPay checkout trigger. |
| `data-merchant` | **Yes** | — | Merchant EVM wallet address receiving settlement (`0x...`). |
| `data-amount` | **Yes** | — | Order amount in **USD / settlement token units** (e.g. `"25.00"`). Hosted checkout converts live into local currency (`NGN`, `KES`, `GHS`, etc.) automatically. |
| `data-merchant-meid` | Recommended | — | Merchant's numeric ME ID shown on the verified receipt (e.g. `2612149475788`). |
| `data-currency` | Optional | `USD` | Preferred display currency hint (`USD`, `EUR`, `NGN`). |
| `data-token` | Optional | `tUSDT` | Default payment rail: `tUSDT`, `MEC`, `NGN` (Bank & MoMo across 10 African countries), `BSC`, or `TRON`. |
| `data-promo` | Optional | — | On-chain promo campaign code enforcing 1 claim per verified ME ID (e.g. `HARBOR-WELCOME-15`). |
| `data-item` | Optional | — | Human-readable product or order label displayed in checkout and receipts. |
| `data-order-id` | Optional | Auto-generated (`ORD-XXXXXX`) | Custom invoice/order ID passed to `/pay/[orderId]`. |
| `data-host` | Optional | Script origin | Override the TekPay host URL per button (useful for local testing against `http://localhost:3000`). |

---

## How ME ID Promos & Escrow Settlement Work

### 1. Escrowed Settlement (`TekPayEscrow.sol`)
1. The payer clicks **Pay with TekPay** and locks the net order amount inside `TekPayEscrow.lockEscrow(...)`.
2. Funds remain protected in escrow until the order is fulfilled.
3. Calling `confirmRelease(orderId)` (by the payer or protocol relayer/owner) atomically settles the payout to the merchant minus the protocol fee (`0.25%` default, capped at `2.00%`).
4. If an order expires before release, anyone can call `refundExpired(orderId)` to return the locked funds to the payer. Merchants can also issue an early refund at any time.

### 2. Sybil-Proof 1-Per-ME-ID Promos (`data-promo`)
- Merchants create campaigns on-chain via `createPromo(promoId, discountBps, maxClaims)` (up to `50%` off).
- When a buyer checks out with `data-promo`, `TekPayEscrow` checks `promoClaimedByMeId[promoId][payerMeIdHash]`.
- Even if a bot switches to a brand-new wallet address, reusing the same ME ID reverts with `PromoAlreadyClaimed`.
- Once `claimedCount >= maxClaims`, further claims revert with `PromoExhausted`. Merchants can pause a campaign immediately with `setPromoActive(promoId, false)`.

---

## React / Next.js Wrapper Example

For single-page apps where buttons mount dynamically, load `checkout.js` with `next/script` (or a `<script>` tag) and call `window.TekPayCheckout.bind()` after mount:

```tsx
'use client';

import { useEffect } from 'react';
import Script from 'next/script';

declare global {
  interface Window {
    TekPayCheckout?: {
      open: (el: HTMLElement) => void;
      bind: () => void;
    };
  }
}

export interface TekPayButtonProps {
  merchant: string;
  merchantMeId?: string;
  amount: string;
  currency?: 'USD' | 'EUR' | 'NGN';
  token?: 'MEC' | 'tUSDT';
  promo?: string;
  item?: string;
  host?: string;
  label?: string;
}

export function TekPayButton({
  merchant,
  merchantMeId,
  amount,
  currency = 'USD',
  token = 'tUSDT',
  promo,
  item,
  host = 'https://tekpay.up.railway.app',
  label = 'Pay with TekPay',
}: TekPayButtonProps) {
  useEffect(() => {
    window.TekPayCheckout?.bind();
  }, [merchant, amount, token, promo, item]);

  return (
    <>
      <Script
        src={`${host.replace(/\/$/, '')}/checkout.js`}
        strategy="afterInteractive"
        onLoad={() => window.TekPayCheckout?.bind()}
      />
      <button
        type="button"
        data-tekpay-checkout
        data-host={host}
        data-merchant={merchant}
        data-merchant-meid={merchantMeId}
        data-amount={amount}
        data-currency={currency}
        data-token={token}
        data-promo={promo}
        data-item={item}
      >
        {label}
      </button>
    </>
  );
}
```

---

## Troubleshooting

- **Wrong network / wallet prompt fails:** Ensure the wallet is connected to **ME Network Testnet (`chainId: 400`)**. Verify the testnet block explorer at `https://www.explorer-testnet.me/` is reachable.
- **Button click does nothing:** Confirm `checkout.js` loaded with HTTP `200` and that the element has `data-tekpay-checkout`. If the button was rendered dynamically after page load, call `window.TekPayCheckout?.bind()`.
- **Testing locally:** Use the configurable host input in [`examples/html-store/index.html`](../examples/html-store/index.html) or pass `data-host="http://localhost:3000"` while running the TekPay web app locally.
- **Modal fails to load in iframe:** Verify your `YOUR_TEKPAY_DOMAIN` responds without blocking `X-Frame-Options` for `/pay/*?embed=1` and that the host URL has no trailing slash mismatch.
