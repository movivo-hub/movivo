import { CONSENT_TEXTS } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { ReassessmentController } from './reassessment.controller';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const ID = '66666666-6666-4666-8666-666666666666';
const VERSION = CONSENT_TEXTS.BODY_PHOTOS.version;

function controllerWith() {
  const access = { requireUser: vi.fn().mockResolvedValue(USER) };
  const photos = { setConsent: vi.fn().mockResolvedValue({ consent: 'GRANTED' }) };
  const controller = new ReassessmentController(access as never, {} as never, photos as never);
  return { controller, access, photos };
}

describe('ReassessmentController.photoConsent', () => {
  it('registra a decisão do aluno com IP e navegador', async () => {
    const { controller, access, photos } = controllerWith();

    const state = await controller.photoConsent(
      ID,
      { accepted: true, version: VERSION },
      '203.0.113.10',
      'Bearer token',
      'Safari',
    );

    expect(access.requireUser).toHaveBeenCalledWith('Bearer token');
    expect(photos.setConsent).toHaveBeenCalledWith(
      USER,
      ID,
      { accepted: true, version: VERSION },
      { ip: '203.0.113.10', userAgent: 'Safari' },
    );
    expect(state).toEqual({ consent: 'GRANTED' });
  });

  it('sem IP nem navegador grava a origem vazia', async () => {
    const { controller, photos } = controllerWith();

    await controller.photoConsent(ID, { accepted: false, version: VERSION }, '');

    expect(photos.setConsent).toHaveBeenCalledWith(
      USER,
      ID,
      { accepted: false, version: VERSION },
      { ip: null, userAgent: null },
    );
  });

  it('recusa corpo fora do formato', async () => {
    const { controller, photos } = controllerWith();
    await expect(controller.photoConsent(ID, { accepted: 'sim' }, '')).rejects.toThrow();
    expect(photos.setConsent).not.toHaveBeenCalled();
  });
});
