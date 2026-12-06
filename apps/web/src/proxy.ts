import { NextResponse, type NextRequest } from 'next/server';

import { publicEnv } from '@/lib/env';

function safeOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

const ANAMNESIS_IMAGE_ORIGIN = 'https://img.icons8.com';

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';
  const servedOverHttp = safeOrigin(publicEnv.siteUrl)?.startsWith('http://') ?? false;
  const connectOrigins = [safeOrigin(publicEnv.apiUrl), safeOrigin(publicEnv.posthog.host)]
    .filter((origin): origin is string => origin !== null)
    .join(' ');
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'nonce-${nonce}'${isDev ? " 'unsafe-inline'" : ''}`,
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' blob: data:${
      request.nextUrl.pathname.startsWith('/anamnese') ? ` ${ANAMNESIS_IMAGE_ORIGIN}` : ''
    }`,
    "font-src 'self'",
    `connect-src 'self' ${connectOrigins}`.trim(),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    ...(isDev || servedOverHttp ? [] : ['upgrade-insecure-requests']),
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set(
    'x-movivo-path',
    `${request.nextUrl.pathname}${request.nextUrl.search}`.slice(0, 300),
  );
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    '/entrar',
    '/dashboard/:path*',
    '/hoje/:path*',
    '/alimentacao',
    '/evolucao',
    '/check-in/:path*',
    '/reavaliacao/:path*',
    '/api/training/:path*',
    '/anamnese',
    '/anamnese/complementar',
  ],
};
