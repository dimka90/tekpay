import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { TekPayWalletProvider } from '@/components/wallet-provider';

const geistSans = Geist({
  subsets: ['latin'],
  variable: '--font-geist-sans',
  display: 'swap',
});

const geistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--font-geist-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'TekPay. — ME ID Payments, Merchant Checkout & AI Escrow on Meta Earth',
  description:
    'ME ID-verified MEC & stablecoin consumer payments, 2-way Nigerian bank rails, 2-line merchant checkout SDK, and on-chain guardrailed AI escrow on Meta Earth Network.',
  openGraph: {
    title: 'TekPay. — Crypto & Bank Payments, Verified by ME ID',
    description:
      'Pay verified merchants in MEC or stablecoins, drop a 2-line checkout onto any storefront, settle to 300+ Nigerian banks, and enforce on-chain AI spend caps on Meta Earth.',
    type: 'website',
    siteName: 'TekPay',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'TekPay. — Crypto & Bank Payments, Verified by ME ID',
    description:
      'ME ID-verified payments, 300+ Nigerian bank NUBAN bridge, 2-line checkout SDK & on-chain AI spend caps on Meta Earth Testnet.',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#ffffff',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body className="font-sans bg-white text-[#0d1117] antialiased min-h-screen">
        <TekPayWalletProvider>{children}</TekPayWalletProvider>
      </body>
    </html>
  );
}
