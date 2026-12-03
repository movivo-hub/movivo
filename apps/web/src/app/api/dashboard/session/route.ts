import { NextResponse, type NextRequest } from 'next/server';

import {
  DASHBOARD_PRIVATE_HEADERS,
  errorResponse,
  readBackendSession,
  safeNextPath,
} from '../_lib/bff';

function redirectTo(path: string): NextResponse {
  return new NextResponse(null, {
    status: 307,
    headers: { Location: path, ...DASHBOARD_PRIVATE_HEADERS },
  });
}

export async function GET(request: NextRequest) {
  const next = request.nextUrl.searchParams.get('next');
  try {
    const session = await readBackendSession();
    if (next) return redirectTo(safeNextPath(next));
    return NextResponse.json({ user: session }, { headers: DASHBOARD_PRIVATE_HEADERS });
  } catch (error) {
    if (next) return redirectTo('/entrar?erro=sessao-expirada');
    return errorResponse(error);
  }
}
