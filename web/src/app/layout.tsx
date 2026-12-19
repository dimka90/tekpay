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
  metadataBase: new URL('https://usetekpay.xyz'),
  title: 'TekPay — Your money. Your business. Your way. | ME Network',
  description:
    'Deposit via Bank & Mobile Money across 10 African countries, or from BNB Chain & TRON, straight into your ME address. Send MEC & USDT, withdraw to Nigerian banks, create a shop, or manage it all with AI.',
  openGraph: {
    url: 'https://usetekpay.xyz',
    title: 'TekPay — Your money. Your business. Your way.',
    description:
      'Deposit via Bank & Mobile Money across 10 African countries, or from BNB Chain & TRON, straight into your ME address. Send MEC & USDT, withdraw directly to Nigerian banks, create a shop and accept payments, or manage it all with AI.',
    type: 'website',
    siteName: 'TekPay',
  },
  twitter: {
    card: 'summary_large_image',
    site: '@useTekPay',
    title: 'TekPay — Your money. Your business. Your way.',
    description:
      'Deposit across 10 African countries or BNB & TRON straight into your ME address. Send MEC & USDT, withdraw to Nigerian banks, create a shop, or manage it all with AI.',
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
