import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import {
  anamnesisSessionPhotos,
  bodyAssessments,
  bodyPhotos,
  consents,
} from '../../core/database/schema';
import { PhysiqueAssessmentService } from './physique-assessment.service';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const TODAY = '2026-12-13';
const photo = (id: string, angle: string) => ({
  id,
  angle,
  format: 'jpeg',
  content: Buffer.from(angle),
});
const PHOTOS = [photo('b', 'BACK'), photo('f', 'FRONT')];
const PHYSIQUE = {
  muscleGroups: [],
  posture: [],
  symmetry: null,
  strengths: [],
  attentionPoints: [],
};
const READING = {
  analyzable: true,
  bodyFatRange: { min: 18, max: 23 },
  confidence: 'LOW',
  physique: PHYSIQUE,
  limitations: [],
};

function build(
  run = vi.fn().mockResolvedValue({ output: READING, modelRunIds: ['run-1'] }),
  { allowed = true, photos = PHOTOS as object[], assessed = [] as object[] } = {},
) {
  const { db, written } = fakeTransaction([
    [bodyAssessments, assessed],
    [consents, [{ id: 'termo' }]],
    [anamnesisSessionPhotos, photos],
    [bodyPhotos, [{ id: 'galeria-1' }]],
  ]);
  const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() };
  const service = new PhysiqueAssessmentService(
    db,
    { decryptHealth: async (content: Buffer) => content.toString() } as never,
    { hasActiveForUser: async () => allowed } as never,
    { run } as never,
    { read: async () => ({ slices: {} }) } as never,
    logger as never,
  );
  return {
    service,
    run,
    logger,
    stored: () => written(bodyAssessments).map(({ values }) => values),
  };
}

describe('PhysiqueAssessmentService', () => {
  it('lê as fotos da anamnese na ordem das posições e guarda a avaliação', async () => {
    const { service, run, stored } = build();
    await expect(service.assessInitial(USER, TODAY)).resolves.toBe(true);
    expect(run.mock.calls[0]?.[1]).toMatchObject({
      order: [{ angle: 'FRONT' }, { angle: 'BACK' }],
    });
    expect(stored()).toEqual([
      expect.objectContaining({
        userId: USER,
        assessedOn: TODAY,
        photoIds: ['galeria-1'],
        modelRunId: 'run-1',
      }),
    ]);
  });

  it('sem autorização de saúde, sem fotos ou já avaliado, não chama o modelo', async () => {
    for (const options of [{ allowed: false }, { photos: [] }, { assessed: [{ id: 'a' }] }]) {
      const { service, run } = build(undefined, options);
      await expect(service.assessInitial(USER, TODAY)).resolves.toBe(false);
      expect(run).not.toHaveBeenCalled();
    }
  });

  it('foto sem leitura confiável ou saída inválida não vira avaliação', async () => {
    const reading = { photos: PHOTOS, photoIds: [], assessedOn: TODAY };
    const blurred = build(
      vi.fn().mockResolvedValue({ output: { ...READING, analyzable: false }, modelRunIds: [] }),
    );
    await expect(blurred.service.assess(USER, reading)).resolves.toBe(false);
    const invalid = build(vi.fn().mockRejectedValue(new AgentTaskError('vision', [], [])));
    await expect(invalid.service.assess(USER, reading)).resolves.toBe(false);
    for (const { stored } of [blurred, invalid]) expect(stored()).toEqual([]);
  });

  it('guarda a avaliação mesmo sem o registro da chamada', async () => {
    const { service, stored } = build(
      vi.fn().mockResolvedValue({ output: READING, modelRunIds: [] }),
    );
    await expect(service.assessInitial(USER, TODAY)).resolves.toBe(true);
    expect(stored()).toEqual([expect.objectContaining({ modelRunId: null })]);
  });

  it('erro passageiro sobe na reavaliação, mas não derruba o primeiro plano', async () => {
    const down = () => build(vi.fn().mockRejectedValue(new Error('fetch failed')));
    await expect(
      down().service.assess(USER, { photos: PHOTOS, photoIds: [], assessedOn: TODAY }),
    ).rejects.toThrow('fetch failed');
    const first = down();
    await expect(first.service.assessInitial(USER, TODAY)).resolves.toBe(false);
    expect(first.logger.warn).toHaveBeenCalledOnce();
  });
});
