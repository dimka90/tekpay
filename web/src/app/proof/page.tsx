'use client';

import { SiteNav } from '@/components/site-nav';
import { ProofTab } from '@/components/workspace/proof-tab';

export default function ProofOfPaymentPage() {
  return (
    <div className="min-h-screen bg-[#f8f9fb] flex flex-col">
      <SiteNav />
      <main
        id="main-content"
        className="mx-auto w-full max-w-[960px] px-4 sm:px-6 py-8 sm:py-12 flex-1"
      >
        <ProofTab />
      </main>
    </div>
  );
}
