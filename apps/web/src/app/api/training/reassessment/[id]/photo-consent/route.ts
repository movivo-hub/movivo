import type { NextRequest } from 'next/server';

import { assertSameOrigin, failure, forward, trainingBackendFetch } from '../../../_lib/bff';

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const { id } = await context.params;
    const userAgent = request.headers.get('user-agent');
    return forward(
      await trainingBackendFetch(`/reassessment/${encodeURIComponent(id)}/photo-consent`, {
        method: 'PUT',
        body: await request.text(),
        headers: userAgent ? { 'User-Agent': userAgent } : {},
      }),
    );
  } catch (error) {
    return failure(error);
  }
}
