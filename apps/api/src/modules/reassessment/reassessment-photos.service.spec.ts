import { BadRequestException } from '@nestjs/common';
import { CONSENT_TEXTS } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { ReassessmentPhotosService } from './reassessment-photos.service';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const ID = '66666666-6666-4666-8666-666666666666';
const ORIGIN = { ip: '203.0.113.10', userAgent: 'vitest' };
const VERSION = CONSENT_TEXTS.BODY_PHOTOS.version;

function setup({ health = true, status = 'SENT', granted = false } = {}) {
  let consentGranted = granted;
  const select = vi.fn();
  const tx = {
    select: vi.fn(() => ({
      from: () => ({
        where: () => {
          select();
          return select.mock.calls.length % 2 === 1 ? [{ status }] : [{ angle: 'FRONT' }];
        },
      }),
    })),
  };
  const db = { runAsUser: vi.fn((_u: string, _r: string, fn: (t: unknown) => unknown) => fn(tx)) };
  const consents = {
    grantForUser: vi.fn(async () => {
      consentGranted = true;
    }),
    revoke: vi.fn(async () => {
      consentGranted = false;
    }),
    acceptedTypesForUser: vi.fn(async () => (consentGranted ? ['BODY_PHOTOS'] : [])),
  };
  const healthConsent = { hasActiveForUser: vi.fn(async () => health) };
  const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const service = new ReassessmentPhotosService(
    db as never,
    {} as never,
    consents as never,
    healthConsent as never,
    {} as never,
    logger as never,
  );
  return { service, consents };
}

describe('ReassessmentPhotosService.setConsent', () => {
  it('autorizar registra o termo vigente com a origem e libera as fotos', async () => {
    const { service, consents } = setup();
    const state = await service.setConsent(USER, ID, { accepted: true, version: VERSION }, ORIGIN);
    expect(consents.grantForUser).toHaveBeenCalledWith(USER, 'BODY_PHOTOS', VERSION, ORIGIN);
    expect(state).toMatchObject({ allowed: true, consent: 'GRANTED' });
  });

  it('revogar apaga pela revogação e volta para sem autorização', async () => {
    const { service, consents } = setup({ granted: true });
    const state = await service.setConsent(USER, ID, { accepted: false, version: VERSION }, ORIGIN);
    expect(consents.revoke).toHaveBeenCalledWith(USER, 'BODY_PHOTOS');
    expect(state).toMatchObject({ allowed: false, consent: 'NOT_GRANTED' });
  });

  it('sem a autorização de saúde não aceita fotos e o estado fica bloqueado', async () => {
    const { service, consents } = setup({ health: false });
    await expect(
      service.setConsent(USER, ID, { accepted: true, version: VERSION }, ORIGIN),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(consents.grantForUser).not.toHaveBeenCalled();
    await expect(service.state(USER, ID)).resolves.toMatchObject({ consent: 'BLOCKED' });
  });

  it('reavaliação já respondida não aceita nova autorização, mas a revogação continua livre', async () => {
    const { service, consents } = setup({ status: 'SUBMITTED' });
    await expect(
      service.setConsent(USER, ID, { accepted: true, version: VERSION }, ORIGIN),
    ).rejects.toThrow(/já respondida/);
    expect(consents.grantForUser).not.toHaveBeenCalled();
    const revoked = setup({ status: 'SUBMITTED', granted: true });
    await revoked.service.setConsent(USER, ID, { accepted: false, version: VERSION }, ORIGIN);
    expect(revoked.consents.revoke).toHaveBeenCalledWith(USER, 'BODY_PHOTOS');
  });
});

describe('ReassessmentPhotosService.put', () => {
  it('não guarda foto enquanto o aluno não autorizou o uso', async () => {
    const { service } = setup();
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
    await expect(service.put(USER, ID, 'FRONT', jpeg)).rejects.toThrow(/Autorize o uso das fotos/);
  });
});
