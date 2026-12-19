import path from 'node:path';

/**
 * Resolves TekPay's persistent server data directory.
 * Set `TEKPAY_DATA_DIR=/data` when running with a mounted Railway persistent volume
 * so shops, @tags, orders, deposits, and audit logs survive every redeploy.
 */
export function getTekPayDataDir(): string {
  const configured = (process.env.TEKPAY_DATA_DIR || '').trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.join(process.cwd(), '.tekpay-data');
}
