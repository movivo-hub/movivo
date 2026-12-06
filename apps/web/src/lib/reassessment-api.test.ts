import { CONSENT_TEXTS } from '@movivo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setReassessmentPhotoConsent } from './reassessment-api';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe('autorização das fotos da reavaliação', () => {
  it('envia a decisão com a versão vigente do termo e devolve o estado das fotos', async () => {
    const photos = { allowed: true, consent: 'GRANTED', angles: ['FRONT'] };
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => photos });

    await expect(setReassessmentPhotoConsent('a b', true)).resolves.toEqual(photos);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/training/reassessment/a%20b/photo-consent');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({
      accepted: true,
      version: CONSENT_TEXTS.BODY_PHOTOS.version,
    });
  });

  it('mostra a mensagem do servidor quando a autorização é recusada', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ message: 'Autorize primeiro os dados de saúde.' }),
    });

    await expect(setReassessmentPhotoConsent('id', true)).rejects.toThrow(
      'Autorize primeiro os dados de saúde.',
    );
  });
});
