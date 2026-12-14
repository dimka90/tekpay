import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { SiteNav } from '@/components/site-nav';

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col bg-[#f7f9fc]">
      <SiteNav />
      <main className="flex-1 flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full rounded-[28px] border border-[#e4e9f2] bg-white p-8 text-center shadow-[0_12px_36px_rgba(13,17,23,0.06)]">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#0f4c81]">
            404 · Page Not Found
          </p>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#0d1117]">
            We couldn&apos;t find that page.
          </h1>
          <p className="mt-2 text-sm text-[#59636e]">
            The payment link or route you opened doesn&apos;t exist on TekPay.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-full bg-[#0d1117] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#1f2937]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Home
            </Link>
            <Link
              href="/app"
              className="inline-flex items-center gap-2 rounded-full border border-[#dde4f0] bg-white px-5 py-2.5 text-xs font-bold text-[#0d1117] hover:bg-[#f7f9fc]"
            >
              Open Workspace
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
