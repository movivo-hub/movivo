import { NextResponse, type NextRequest } from 'next/server';

import { authenticatedBackendFetch, BffError, errorResponse } from '../../../../../../_lib/bff';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!UUID.test(id)) throw new BffError(404, 'Mídia não encontrada.');
    const response = await authenticatedBackendFetch(
      `/control-center/marketing/social/media/${id}/file`,
    );
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
      throw new BffError(
        response.status,
        typeof body?.message === 'string' ? body.message : 'Não foi possível abrir a mídia.',
      );
    }
    const headers = new Headers({
      'Content-Type': response.headers.get('content-type') ?? 'application/octet-stream',
      'Content-Disposition': response.headers.get('content-disposition') ?? 'inline',
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    const length = response.headers.get('content-length');
    if (length) headers.set('Content-Length', length);
    return new NextResponse(response.body, { status: 200, headers });
  } catch (error) {
    return errorResponse(error);
  }
}
