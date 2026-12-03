import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';

import {
  assertTrustedMutation,
  authenticatedBackendFetch,
  BFF_STEP_UP_COOKIE,
  BffError,
  errorResponse,
  sessionCookieOptions,
  STEP_UP_MAX_AGE_SECONDS,
} from '../_lib/bff';

export async function POST(request: NextRequest) {
  try {
    assertTrustedMutation(request);
    const body = (await request.json().catch(() => null)) as {
      password?: unknown;
      code?: unknown;
    } | null;
    if (!body || typeof body.password !== 'string' || body.password.length > 256) {
      throw new BffError(400, 'Informe a senha.');
    }
    const code = typeof body.code === 'string' ? body.code.slice(0, 20) : '';
    const response = await authenticatedBackendFetch('/auth/step-up', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: body.password, code }),
    });
    const value = (await response.json().catch(() => null)) as {
      token?: unknown;
      expiresAt?: unknown;
      message?: unknown;
    } | null;
    if (!response.ok || typeof value?.token !== 'string') {
      const message =
        typeof value?.message === 'string' ? value.message : 'Não foi possível confirmar.';
      throw new BffError(response.status === 200 ? 502 : response.status, message);
    }
    (await cookies()).set(
      BFF_STEP_UP_COOKIE,
      value.token,
      sessionCookieOptions(STEP_UP_MAX_AGE_SECONDS),
    );
    return NextResponse.json(
      { expiresAt: typeof value.expiresAt === 'string' ? value.expiresAt : null },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    assertTrustedMutation(request);
    (await cookies()).delete(BFF_STEP_UP_COOKIE);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
