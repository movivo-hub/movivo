import { NextResponse } from 'next/server';

import { publicEnv } from './env';
import { resolveShortLink } from './short-link-api';

type ShortLinkRoute = (
  request: Request,
  context: { params: Promise<{ code: string }> },
) => Promise<NextResponse>;

export function shortLinkRoute(entryPath: string): ShortLinkRoute {
  return async (_request, { params }) => {
    const { code } = await params;
    const target = await resolveShortLink(code);
    return NextResponse.redirect(target ?? new URL(entryPath, publicEnv.siteUrl), 302);
  };
}
