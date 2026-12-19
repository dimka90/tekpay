/**
 * TekPay Embeddable Merchant Checkout SDK (v1.0.0)
 * Drop-in 2-line integration for any storefront accepting MEC & tUSDT on ME Network (chainId: 400).
 *
 * Usage:
 *   <script src="https://tekpay.up.railway.app/checkout.js" async></script>
 *   <button
 *     data-tekpay-checkout
 *     data-merchant="0x464Ea006F1D76a737Da56B576143aaEC97440089"
 *     data-merchant-meid="2612149475788"
 *     data-amount="25.00"
 *     data-currency="USD"
 *     data-token="tUSDT"
 *     data-promo="HARBOR-WELCOME-15"
 *     data-item="Jos Highland Coffee Bundle"
 *   >Pay with TekPay</button>
 */
(function () {
  if (typeof window === 'undefined' || window.__TEKPAY_CHECKOUT_INIT__) return;
  window.__TEKPAY_CHECKOUT_INIT__ = true;

  var currentScript = document.currentScript;
  var scriptOrigin = (function () {
    try {
      if (currentScript && currentScript.src) {
        return new URL(currentScript.src).origin;
      }
    } catch (_) {}
    return window.location.origin;
  })();

  function openCheckoutModal(el) {
    var host = el.getAttribute('data-host') || scriptOrigin;
    var orderId =
      el.getAttribute('data-order-id') ||
      'ORD-' + Math.random().toString(36).slice(2, 8).toUpperCase();

    var params = new URLSearchParams();
    var attrs = [
      ['merchant', 'data-merchant'],
      ['shopName', 'data-shop-name'],
      ['meid', 'data-merchant-meid'],
      ['amount', 'data-amount'],
      ['currency', 'data-currency'],
      ['token', 'data-token'],
      ['promo', 'data-promo'],
      ['item', 'data-item'],
    ];
    attrs.forEach(function (pair) {
      var val = el.getAttribute(pair[1]);
      if (val) params.set(pair[0], val);
    });
    params.set('embed', '1');

    var checkoutUrl =
      host.replace(/\/$/, '') +
      '/pay/' +
      encodeURIComponent(orderId) +
      '?' +
      params.toString();

    var existing = document.getElementById('tekpay-checkout-backdrop');
    if (existing) existing.remove();

    var backdrop = document.createElement('div');
    backdrop.id = 'tekpay-checkout-backdrop';
    backdrop.style.cssText =
      'position:fixed;inset:0;z-index:2147483647;background:rgba(15,23,42,0.58);' +
      'backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;';

    var shell = document.createElement('div');
    shell.style.cssText =
      'width:100%;max-width:460px;height:min(680px,92vh);background:#ffffff;' +
      'border-radius:20px;overflow:hidden;border:1px solid #e5e7eb;' +
      'box-shadow:0 24px 60px rgba(15,23,42,0.22);display:flex;flex-direction:column;';

    var bar = document.createElement('div');
    bar.style.cssText =
      'display:flex;align-items:center;justify-content:space-between;padding:12px 16px;' +
      'border-bottom:1px solid #f1f5f9;font-family:system-ui,-apple-system,sans-serif;';
    bar.innerHTML =
      '<div style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:#0f172a;">' +
      '<span style="width:8px;height:8px;border-radius:999px;background:#38bdf8;display:inline-block;"></span>' +
      'TekPay Checkout</div>';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', 'Close TekPay Checkout');
    closeBtn.style.cssText =
      'border:1px solid #e2e8f0;background:#fff;color:#475569;width:28px;height:28px;' +
      'border-radius:8px;cursor:pointer;font-size:13px;line-height:1;';
    function closeModal() {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('message', onFrameMessage);
      backdrop.remove();
    }
    function onKeyDown(ev) {
      if (ev.key === 'Escape') closeModal();
    }
    function onFrameMessage(ev) {
      try {
        var expectedOrigin = new URL(host).origin;
        if (ev.origin !== expectedOrigin) return;
      } catch (_) {
        return;
      }
      if (!ev.data || ev.data.type !== 'TEKPAY_OPEN_TOP' || typeof ev.data.url !== 'string') {
        return;
      }
      try {
        var nextUrl = new URL(ev.data.url);
        if (nextUrl.origin !== new URL(host).origin) return;
        closeModal();
        if (nextUrl.origin === window.location.origin) {
          window.location.href = nextUrl.toString();
        } else {
          window.open(nextUrl.toString(), '_blank', 'noopener,noreferrer');
        }
      } catch (_) {}
    }
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('message', onFrameMessage);

    closeBtn.onclick = closeModal;
    bar.appendChild(closeBtn);

    var iframe = document.createElement('iframe');
    iframe.src = checkoutUrl;
    iframe.title = 'TekPay Escrow Checkout';
    iframe.setAttribute('allow', 'clipboard-write *; publickey-credentials-get *');
    iframe.style.cssText = 'border:0;width:100%;flex:1;background:#f8f9fb;';

    shell.appendChild(bar);
    shell.appendChild(iframe);
    backdrop.appendChild(shell);
    backdrop.onclick = function (ev) {
      if (ev.target === backdrop) closeModal();
    };

    document.body.appendChild(backdrop);
  }

  function applyButtonStyle(node) {
    var styleMode = (node.getAttribute('data-style') || '').trim().toLowerCase();
    if (!styleMode) return;
    var base =
      'display:inline-flex;align-items:center;justify-content:center;gap:8px;' +
      'font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
      'font-size:13px;font-weight:600;line-height:1.2;padding:11px 18px;border-radius:12px;' +
      'cursor:pointer;transition:opacity 150ms ease,transform 150ms ease;';
    if (styleMode === 'light') {
      node.style.cssText +=
        base +
        'background:#ffffff;color:#0f172a;border:1px solid #d7dfe9;' +
        'box-shadow:0 1px 3px rgba(15,23,42,0.08);';
    } else if (styleMode === 'outline') {
      node.style.cssText +=
        base +
        'background:transparent;color:#0d1117;border:1.5px solid #0d1117;';
    } else {
      node.style.cssText +=
        base +
        'background:#0d1117;color:#ffffff;border:1px solid #0d1117;' +
        'box-shadow:0 2px 10px rgba(13,17,23,0.18);';
    }
  }

  function bindAll() {
    var nodes = document.querySelectorAll('[data-tekpay-checkout]');
    nodes.forEach(function (node) {
      if (node.__tekpayBound) return;
      node.__tekpayBound = true;
      applyButtonStyle(node);
      node.addEventListener('click', function (ev) {
        ev.preventDefault();
        openCheckoutModal(node);
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindAll);
  } else {
    bindAll();
  }

  window.TekPayCheckout = {
    open: openCheckoutModal,
    bind: bindAll,
  };
})();
