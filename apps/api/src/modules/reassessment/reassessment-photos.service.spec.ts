import { BadRequestException } from '@nestjs/common';
import { CONSENT_TEXTS } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import {
  anamnesisSessionPhotos,
  bodyAssessments,
  cycleReassessmentPhotos,
  cycleReassessments,
} from '../../core/database/schema';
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

describe('ReassessmentPhotosService.compare', () => {
  const photo = (angle: string, takenAt = '2026-12-12T12:00:00Z') => ({
    angle,
    format: 'jpeg',
    content: Buffer.from(angle),
    createdAt: new Date(takenAt),
  });
  const COMPARISON = {
    comparable: true,
    visibleChanges: ['Mais definição nos ombros'],
    bodyFatRange: { min: 18, max: 23 },
    confidence: 'LOW',
    observationsForProfessional: ['Ombro direito mais alto'],
    limitations: [],
    physique: null,
  };

  function compareWith({
    now = [photo('FRONT')],
    start = [photo('FRONT')],
    run = vi.fn().mockResolvedValue({ output: COMPARISON, modelRunIds: ['run-1'] }),
  }: {
    now?: object[];
    start?: object[];
    run?: ReturnType<typeof vi.fn>;
  } = {}) {
    const { db, written } = fakeTransaction([
      [cycleReassessmentPhotos, now],
      [anamnesisSessionPhotos, start],
      [cycleReassessments, [{ sentAt: new Date('2027-01-10T19:00:00Z') }]],
    ]);
    const physique = { assess: vi.fn().mockResolvedValue(true) };
    const service = new ReassessmentPhotosService(
      db,
      { decryptHealth: async (content: Buffer) => content.toString() } as never,
      {} as never,
      {} as never,
      { run } as never,
      physique as never,
      { setContext: vi.fn(), warn: vi.fn() } as never,
    );
    return {
      run,
      physique,
      stored: () => written(bodyAssessments).map(({ values }) => values),
      result: () => service.compare(USER, ID, 'MALE', '2027-01-10', ['foto-1']),
    };
  }

  it('compara o que tem par e manda junto a foto que só existe agora', async () => {
    const t = compareWith({ now: [photo('FRONT'), photo('BACK')] });
    await expect(t.result()).resolves.toEqual(COMPARISON);
    expect(t.run.mock.calls[0]?.[1]).toEqual({
      order: [
        { angle: 'FRONT', when: 'START' },
        { angle: 'FRONT', when: 'NOW' },
        { angle: 'BACK', when: 'NOW' },
      ],
      daysBetween: 29,
      biologicalSex: 'MALE',
    });
    const options = t.run.mock.calls[0]?.[2] as {
      images: object[];
      sources: { methodology: () => Promise<object>; state: () => Promise<object> };
    };
    expect(options.images).toHaveLength(3);
    await expect(options.sources.methodology()).resolves.toEqual({ text: '', versions: {} });
    await expect(options.sources.state()).resolves.toEqual({ slices: {}, version: 0 });
    expect(t.stored()).toEqual([
      expect.objectContaining({ photoIds: ['foto-1'], modelRunId: 'run-1' }),
    ]);
    expect(t.physique.assess).not.toHaveBeenCalled();
  });

  it('sem foto do começo do ciclo, lê as de agora em vez de ignorar', async () => {
    const t = compareWith({ start: [] });
    await expect(t.result()).resolves.toBeNull();
    expect(t.run).not.toHaveBeenCalled();
    expect(t.physique.assess).toHaveBeenCalledWith(USER, {
      photos: [photo('FRONT')],
      photoIds: ['foto-1'],
      assessedOn: '2027-01-10',
    });
  });

  it('comparação que não deu certo também vira leitura das fotos de agora', async () => {
    const different = compareWith({
      run: vi.fn().mockResolvedValue({
        output: { ...COMPARISON, comparable: false },
        modelRunIds: [],
      }),
    });
    await expect(different.result()).resolves.toMatchObject({ comparable: false });
    const invalid = compareWith({
      run: vi.fn().mockRejectedValue(new AgentTaskError('vision', [], [])),
    });
    await expect(invalid.result()).resolves.toBeNull();
    for (const t of [different, invalid]) {
      expect(t.stored()).toEqual([]);
      expect(t.physique.assess).toHaveBeenCalledOnce();
    }
  });

  it('sem fotos não chama modelo, e erro passageiro sobe para a nova tentativa', async () => {
    const none = compareWith({ now: [] });
    await expect(none.result()).resolves.toBeNull();
    expect(none.physique.assess).not.toHaveBeenCalled();
    const down = compareWith({ run: vi.fn().mockRejectedValue(new Error('fetch failed')) });
    await expect(down.result()).rejects.toThrow('fetch failed');
  });
});
