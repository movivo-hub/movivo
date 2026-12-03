import type { Metadata, Viewport } from 'next';
import { Hanken_Grotesk, JetBrains_Mono } from 'next/font/google';

import { CookieConsent } from '@/components/cookie-consent/cookie-consent';
import { ThemeProvider } from '@/components/theme-provider';
import { publicEnv } from '@/lib/env';
import { HOME_DESCRIPTION } from '@/lib/landing/seo';

import './globals.css';

const hankenGrotesk = Hanken_Grotesk({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-hanken-grotesk',
  preload: false,
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-jetbrains-mono',
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(publicEnv.siteUrl),
  title: {
    default: 'Movivo - Assessoria de Treino',
    template: '%s · MOVIVO',
  },
  description: HOME_DESCRIPTION,
  applicationName: 'MOVIVO',
  authors: [{ name: 'MOVIVO' }],
  robots: { index: true, follow: true },
  openGraph: {
    type: 'website',
    locale: 'pt_BR',
    siteName: 'MOVIVO',
    title: 'Movivo - Assessoria de Treino',
    description: HOME_DESCRIPTION,
  },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f4f7f3' },
    { media: '(prefers-color-scheme: dark)', color: '#06302a' },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body className={`${hankenGrotesk.variable} ${jetbrainsMono.variable}`}>
        <ThemeProvider>{children}</ThemeProvider>
        <CookieConsent />
      </body>
    </html>
  );
}
