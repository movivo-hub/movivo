import { describe, expect, it, vi } from 'vitest';

import { ReassessmentService } from './reassessment.service';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const ID = '66666666-6666-4666-8666-666666666666';
const PHOTOS = { allowed: true, consent: 'GRANTED' };

function serviceWith(results: unknown[][]) {
  const queue = [...results];
  const tx = {
    select: vi.fn(() => {
      const rows = queue.shift() ?? [];
      const chain: Record<string, unknown> = {};
      for (const step of ['from', 'where', 'orderBy', 'limit']) chain[step] = vi.fn(() => chain);
      chain.then = (resolve: (value: unknown) => unknown) => resolve(rows);
      return chain;
    }),
  };
  const photos = { state: vi.fn().mockResolvedValue(PHOTOS) };
  const service = new ReassessmentService(
    {
      runAsUser: vi.fn((_u: string, _r: string, run: (t: unknown) => unknown) => run(tx)),
    } as never,
    {} as never,
    {} as never,
    {} as never,
    { loadUser: vi.fn().mockResolvedValue({ firstName: 'Ana' }) } as never,
    {} as never,
    {} as never,
    photos as never,
    {} as never,
    { setContext: vi.fn() } as never,
  );
  return { service, photos };
}

describe('ReassessmentService.current', () => {
  it('sem reavaliação devolve nada', async () => {
    const { service } = serviceWith([[], [], []]);
    await expect(service.current(USER)).resolves.toBeNull();
  });

  it('traz a última medida de cada tipo, o sexo e o estado das fotos', async () => {
    const { service, photos } = serviceWith([
      [{ id: ID, status: 'SENT', cycleEndedOn: '2026-12-01' }],
      [
        { kind: 'WEIGHT', value: 80, measuredOn: '2026-10-01' },
        { kind: 'WAIST', value: 90, measuredOn: '2026-10-01' },
        { kind: 'WEIGHT', value: 78, measuredOn: '2026-11-01' },
      ],
      [{ sex: 'FEMALE' }],
    ]);

    const view = await service.current(USER);

    expect(photos.state).toHaveBeenCalledWith(USER, ID);
    expect(view).toEqual({
      id: ID,
      photos: PHOTOS,
      status: 'SENT',
      cycleEndedOn: '2026-12-01',
      firstName: 'Ana',
      biologicalSex: 'FEMALE',
      latestMeasurements: [
        { kind: 'WEIGHT', value: 78, measuredOn: '2026-11-01' },
        { kind: 'WAIST', value: 90, measuredOn: '2026-10-01' },
      ],
    });
  });

  it('sexo não informado fica vazio', async () => {
    const { service } = serviceWith([
      [{ id: ID, status: 'SUBMITTED', cycleEndedOn: '2026-12-01' }],
      [],
      [],
    ]);
    await expect(service.current(USER)).resolves.toMatchObject({ biologicalSex: null });
  });
});
