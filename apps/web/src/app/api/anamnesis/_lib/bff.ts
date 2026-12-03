import 'server-only';

import { createHash } from 'node:crypto';

import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';

import { ANAMNESIS_REF_HEADER, SESSION_REPLACED_STATUS } from '@/lib/anamnesis-session-ref';
import { publicEnv, secureCookies } from '@/lib/env';

import { trustedOrigins } from '../../_lib/trusted-origins';

const API_BASE = (process.env.MOVIVO_API_URL?.trim() || publicEnv.apiUrl).replace(/\/$/, '');
const COOKIE = 'movivo_anamnesis_session';
const COOKIE_PATH = '/api/anamnesis';
const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0',
  Pragma: 'no-cache',
  'Referrer-Policy': 'no-referrer',
} as const;

export class AnamnesisBffError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function assertSameOrigin(request: NextRequest): void {
  const origin = request.headers.get('origin');
  if (!origin || !trustedOrigins(request).has(origin)) {
    throw new AnamnesisBffError(403, 'Origem não autorizada.');
  }
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    throw new AnamnesisBffError(403, 'Solicitação cross-site bloqueada.');
  }
}

export function sessionRef(token: string): string {
  return createHash('sha256').update(token).digest('base64url').slice(0, 22);
}

function upstreamHeaders(request: NextRequest): Headers {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const ip = request.headers.get('x-real-ip');
  if (ip) headers.set('X-Forwarded-For', ip);
  const userAgent = request.headers.get('user-agent');
  if (userAgent) headers.set('User-Agent', userAgent);
  return headers;
}

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

const MAX_JSON_BODY_BYTES = 64 * 1024;
const UPSTREAM_TIMEOUT_MS = 20_000;
const UPSTREAM_PHOTO_TIMEOUT_MS = 60_000;

function declaredLength(request: NextRequest): number {
  return Number(request.headers.get('content-length') ?? 0) || 0;
}

async function readLimitedText(request: NextRequest): Promise<string> {
  if (declaredLength(request) > MAX_JSON_BODY_BYTES) {
    throw new AnamnesisBffError(413, 'As respostas enviadas passam do tamanho permitido.');
  }
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_JSON_BODY_BYTES) {
    throw new AnamnesisBffError(413, 'As respostas enviadas passam do tamanho permitido.');
  }
  return text;
}

async function upstream(
  url: string,
  init: RequestInit,
  route: string,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
): Promise<Response> {
  try {
    const response = await fetch(url, {
      ...init,
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status >= 500) {
      console.error('anamnesis_upstream_failed', { route, status: response.status });
    }
    return response;
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    console.error('anamnesis_upstream_unreachable', { route, timedOut });
    throw new AnamnesisBffError(
      timedOut ? 504 : 502,
      'Não foi possível concluir agora. Tente de novo em instantes.',
    );
  }
}

async function relay(response: Response): Promise<NextResponse> {
  if (response.status >= 500) {
    return json({ message: 'Não foi possível concluir agora.' }, response.status);
  }
  return json(await readJson(response), response.status);
}

function json(payload: unknown, status: number): NextResponse {
  return NextResponse.json(payload ?? {}, { status, headers: PRIVATE_HEADERS });
}

async function storeToken(token: string): Promise<void> {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: secureCookies,
    sameSite: 'strict',
    path: COOKIE_PATH,
    priority: 'high',
  });
}

async function readToken(): Promise<string> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) throw new AnamnesisBffError(404, 'Nenhum cadastro em andamento.');
  return token;
}

function sessionUrl(token: string, action?: string): string {
  const base = `${API_BASE}/anamnesis/session/${encodeURIComponent(token)}`;
  return action ? `${base}/${action}` : base;
}

async function sessionView(request: NextRequest, token: string): Promise<NextResponse> {
  const response = await upstream(
    sessionUrl(token),
    { headers: upstreamHeaders(request) },
    'session',
  );
  if (!response.ok) {
    if (response.status === 404) (await cookies()).delete({ name: COOKIE, path: COOKIE_PATH });
    return relay(response);
  }
  return json({ ref: sessionRef(token), session: await readJson(response) }, 200);
}

export async function startSession(request: NextRequest): Promise<NextResponse> {
  assertSameOrigin(request);
  const response = await upstream(
    `${API_BASE}/anamnesis/start`,
    { method: 'POST', headers: upstreamHeaders(request), body: await readLimitedText(request) },
    'start',
  );
  if (!response.ok) return relay(response);
  const payload = (await readJson(response)) as { token?: unknown } | null;
  if (typeof payload?.token !== 'string') {
    console.error('anamnesis_upstream_failed', { route: 'start', status: 'invalid_payload' });
    throw new AnamnesisBffError(502, 'Resposta inválida ao iniciar o cadastro.');
  }
  await storeToken(payload.token);
  return sessionView(request, payload.token);
}

export async function resumeSession(request: NextRequest): Promise<NextResponse> {
  assertSameOrigin(request);
  const body = (await readJson(new Response(await readLimitedText(request)))) as {
    token?: unknown;
  } | null;
  const token = body?.token;
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) {
    throw new AnamnesisBffError(400, 'Link inválido.');
  }
  const view = await sessionView(request, token);
  if (view.ok) await storeToken(token);
  return view;
}

export async function currentSession(request: NextRequest): Promise<NextResponse> {
  return sessionView(request, await readToken());
}

export async function forwardSessionAction(
  request: NextRequest,
  action: string,
  method: 'POST' | 'PATCH',
): Promise<NextResponse> {
  assertSameOrigin(request);
  const token = await readToken();
  if (request.headers.get(ANAMNESIS_REF_HEADER) !== sessionRef(token)) {
    throw new AnamnesisBffError(SESSION_REPLACED_STATUS, 'O cadastro desta aba foi substituído.');
  }
  const body = await readLimitedText(request);
  const response = await upstream(
    sessionUrl(token, action),
    { method, headers: upstreamHeaders(request), body: body || undefined },
    action,
  );
  if (response.status === 204) {
    return new NextResponse(null, { status: 204, headers: PRIVATE_HEADERS });
  }
  return relay(response);
}

const MAX_PHOTO_REQUEST_BYTES = 6 * 1024 * 1024;
const PHOTO_ANGLES = new Set(['FRONT', 'RIGHT', 'BACK', 'LEFT']);
const PHOTO_CONTENT_TYPE = /^image\/(jpeg|png|webp)$/;

export async function forwardSessionPhoto(
  request: NextRequest,
  angle: string,
  method: 'PUT' | 'DELETE',
): Promise<NextResponse> {
  assertSameOrigin(request);
  if (!PHOTO_ANGLES.has(angle)) throw new AnamnesisBffError(404, 'Posição inexistente.');
  const token = await readToken();
  if (request.headers.get(ANAMNESIS_REF_HEADER) !== sessionRef(token)) {
    throw new AnamnesisBffError(SESSION_REPLACED_STATUS, 'O cadastro desta aba foi substituído.');
  }
  const headers = upstreamHeaders(request);
  let body: ArrayBuffer | undefined;
  if (method === 'PUT') {
    const contentType = request.headers.get('content-type') ?? '';
    if (!PHOTO_CONTENT_TYPE.test(contentType)) {
      throw new AnamnesisBffError(415, 'Use uma imagem JPG, PNG ou WebP.');
    }
    if (declaredLength(request) > MAX_PHOTO_REQUEST_BYTES) {
      throw new AnamnesisBffError(413, 'A imagem passa de 5 MB.');
    }
    body = await request.arrayBuffer();
    if (body.byteLength > MAX_PHOTO_REQUEST_BYTES) {
      throw new AnamnesisBffError(413, 'A imagem passa de 5 MB.');
    }
    headers.set('Content-Type', contentType);
  }
  const response = await upstream(
    sessionUrl(token, `photo/${angle}`),
    { method, headers, body },
    `photo/${angle}`,
    UPSTREAM_PHOTO_TIMEOUT_MS,
  );
  return relay(response);
}

export function failure(error: unknown): NextResponse {
  if (error instanceof AnamnesisBffError) return json({ message: error.message }, error.status);
  console.error('anamnesis_bff_failed', {
    kind: error instanceof Error ? error.name : typeof error,
  });
  return json({ message: 'Não foi possível concluir agora.' }, 500);
}
