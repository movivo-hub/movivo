import { NextResponse } from 'next/server';

import { authenticatedBackendFetch, BffError } from '../../../_lib/bff';

const AVATAR_FILENAME_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ filename: string }> },
) {
  const { filename } = await params;
  if (!AVATAR_FILENAME_RE.test(filename)) {
    return new NextResponse(null, { status: 404 });
  }

  let upstream: Response;
  try {
    upstream = await authenticatedBackendFetch(`/account/avatar/${filename}`, {
      cache: 'no-store',
    });
  } catch (error) {
    return new NextResponse(null, { status: error instanceof BffError ? error.status : 502 });
  }
  if (!upstream.ok || !upstream.body) {
    return new NextResponse(null, {
      status: upstream.status === 404 ? 404 : upstream.status === 401 ? 401 : 502,
    });
  }

  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}

export const dynamic = 'force-dynamic';

export function OPTIONS() {
  return new NextResponse(null, { status: 405 });
}
