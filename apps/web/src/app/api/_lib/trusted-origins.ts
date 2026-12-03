import 'server-only';

import type { NextRequest } from 'next/server';

import { publicEnv } from '@/lib/env';

export function trustedOrigins(request: NextRequest): Set<string> {
  const origins = new Set([request.nextUrl.origin]);
  try {
    origins.add(new URL(publicEnv.siteUrl).origin);
  } catch {}
  if (publicEnv.adminUrl !== undefined) {
    try {
      origins.add(new URL(publicEnv.adminUrl).origin);
    } catch {}
  }
  return origins;
}
