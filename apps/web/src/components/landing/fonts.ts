import localFont from 'next/font/local';

export const cabinetGrotesk = localFont({
  src: [
    { path: './fonts/CabinetGrotesk-700.woff2', weight: '700', style: 'normal' },
    { path: './fonts/CabinetGrotesk-800.woff2', weight: '800', style: 'normal' },
  ],
  display: 'swap',
  preload: false,
  variable: '--font-cabinet',
  fallback: ['Helvetica Neue', 'Arial', 'sans-serif'],
});

export const satoshi = localFont({
  src: [
    { path: './fonts/Satoshi-400.woff2', weight: '400', style: 'normal' },
    { path: './fonts/Satoshi-500.woff2', weight: '500', style: 'normal' },
    { path: './fonts/Satoshi-700.woff2', weight: '700', style: 'normal' },
  ],
  display: 'swap',
  preload: false,
  variable: '--font-satoshi',
  fallback: ['Helvetica Neue', 'Arial', 'system-ui', 'sans-serif'],
});

export const landingFontVariables = [cabinetGrotesk.variable, satoshi.variable].join(' ');
