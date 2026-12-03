import { NextResponse } from 'next/server';

import { publicEnv } from '@/lib/env';
import { resolveShortLink } from '@/lib/short-link-api';

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const target = await resolveShortLink(code);
  if (!target) {
    const expired = new URL('/link-expirado', publicEnv.siteUrl);
    expired.searchParams.set('c', code);
    return NextResponse.redirect(expired, 302);
  }
  return NextResponse.redirect(target, 302);
}
