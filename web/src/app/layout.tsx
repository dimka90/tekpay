import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { TekPayWalletProvider } from '@/components/wallet-provider';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-jakarta',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'TekPay. — ME ID Payments, Merchant Checkout & AI Escrow on Meta Earth',
  description:
    'ME ID-verified MEC & stablecoin consumer payments, 2-way Nigerian bank rails, 2-line merchant checkout SDK, and on-chain guardrailed AI escrow on Meta Earth Network.',
  openGraph: {
    title: 'TekPay. — Crypto & Bank Payments, Verified by ME ID',
    description:
      'Pay verified merchants in MEC or stablecoins, drop a 2-line checkout onto any storefront, settle to 299 Nigerian banks, and enforce on-chain AI spend caps on Meta Earth.',
    type: 'website',
    siteName: 'TekPay',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'TekPay. — Crypto & Bank Payments, Verified by ME ID',
    description:
      'ME ID-verified payments, 299-bank Nigerian NUBAN bridge, 2-line checkout SDK & on-chain AI spend caps on Meta Earth Testnet.',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#f7f9fc',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${jakarta.variable} ${mono.variable}`}>
      <body
        style={{ fontFamily: 'var(--font-jakarta), system-ui, sans-serif' }}
        className="bg-[#f7f9fc] text-[#0d1117] antialiased min-h-screen"
      >
        <TekPayWalletProvider>{children}</TekPayWalletProvider>
      </body>
    </html>
  );
}
