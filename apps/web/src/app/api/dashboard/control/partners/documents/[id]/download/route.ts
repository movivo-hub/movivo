import { NextResponse, type NextRequest } from 'next/server';

import { authenticatedBackendFetch, BffError, errorResponse } from '../../../../../_lib/bff';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!UUID.test(id)) throw new BffError(404, 'Documento não encontrado.');
    const response = await authenticatedBackendFetch(
      `/control-center/partners/documents/${id}/download`,
    );
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
      const message =
        typeof body?.message === 'string' ? body.message : 'Não foi possível baixar o documento.';
      throw new BffError(response.status, message);
    }
    const headers = new Headers({
      'Content-Type': response.headers.get('content-type') ?? 'application/octet-stream',
      'Content-Disposition': response.headers.get('content-disposition') ?? 'attachment',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    const length = response.headers.get('content-length');
    if (length) headers.set('Content-Length', length);
    return new NextResponse(response.body, { status: 200, headers });
  } catch (error) {
    return errorResponse(error);
  }
}
