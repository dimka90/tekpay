'use client';

interface PaystackPopupInstance {
  resumeTransaction(
    accessCode: string,
    callbacks?: {
      onSuccess?: (transaction: { reference: string; status?: string }) => void;
      onCancel?: () => void;
      onError?: (error: { message?: string }) => void;
    }
  ): void;
}

declare global {
  interface Window {
    PaystackPop?: new () => PaystackPopupInstance;
  }
}

const PAYSTACK_INLINE_SRC = 'https://js.paystack.co/v2/inline.js';
let scriptPromise: Promise<void> | null = null;

function loadPaystackInlineScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Paystack popup requires a browser environment.'));
  }
  if (window.PaystackPop) {
    return Promise.resolve();
  }
  if (scriptPromise) {
    return scriptPromise;
  }

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${PAYSTACK_INLINE_SRC}"]`
    );
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => {
        scriptPromise = null;
        reject(new Error('Could not load Paystack Inline checkout script.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = PAYSTACK_INLINE_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load Paystack Inline checkout script.'));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

/**
 * Opens Paystack's official Checkout modal RIGHT INSIDE TekPay using InlineJS v2
 * `resumeTransaction(accessCode)` — the user never leaves the app.
 */
export async function openPaystackInApp(params: {
  accessCode: string;
  fallbackUrl?: string;
  onSuccess: (reference: string) => void;
  onCancel?: () => void;
  onError?: (message: string) => void;
}): Promise<'inline' | 'fallback'> {
  try {
    await loadPaystackInlineScript();
    if (!window.PaystackPop) {
      throw new Error('PaystackPop did not initialize.');
    }
    const popup = new window.PaystackPop();
    popup.resumeTransaction(params.accessCode, {
      onSuccess: (tx) => {
        params.onSuccess(tx.reference);
      },
      onCancel: () => {
        params.onCancel?.();
      },
      onError: (err) => {
        params.onError?.(err?.message || 'Paystack checkout encountered an error.');
      },
    });
    return 'inline';
  } catch {
    if (params.fallbackUrl) {
      window.open(params.fallbackUrl, '_blank', 'noopener,noreferrer');
      return 'fallback';
    }
    throw new Error('Unable to open Paystack Checkout.');
  }
}
