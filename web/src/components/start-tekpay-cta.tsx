'use client';

import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { useTekPayWallet } from './wallet-provider';

export function StartTekPayCta() {
  const router = useRouter();
  const { address, privyConfigured, connectWithPrivy } = useTekPayWallet();

  function handleStart() {
    if (address) {
      router.push('/app');
      return;
    }
    if (privyConfigured) {
      connectWithPrivy();
      return;
    }
    router.push('/app');
  }

  return (
    <button
      type="button"
      onClick={handleStart}
      className="inline-flex items-center gap-2.5 rounded-full bg-[#0d1117] px-7 py-3.5 text-sm font-semibold text-white hover:bg-[#1e293b] transition-colors cursor-pointer"
    >
      <span>{address ? 'Open TekPay' : 'Start with TekPay'}</span>
      <ArrowRight className="h-4 w-4" />
    </button>
  );
}
