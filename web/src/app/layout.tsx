import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { TekPayWalletProvider } from '@/components/wallet-provider';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'TekPay — ME ID–Verified Payments, Checkout & AI Escrow on Meta Earth',
  description:
    'Global MEC & stablecoin consumer payments, 2-line merchant checkout, 2-way Nigerian Naira bank bridge, and on-chain guardrailed AI escrow on Meta Earth Network.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#fafaf8',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body className="font-sans bg-[#fafaf8] text-[#0f172a] antialiased min-h-screen">
        <TekPayWalletProvider>{children}</TekPayWalletProvider>
      </body>
    </html>
  );
}
