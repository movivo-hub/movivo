import { describe, expect, it, vi } from 'vitest';

import { TrainingDailyScheduler } from './training-daily.scheduler';

const ANA = '11111111-1111-4111-8111-111111111111';
const FOUR_AM = new Date('2026-12-25T07:00:00Z');

function build(
  rows: Array<{ title: string; status: string }>,
  allowed = true,
  closeForgotten = vi.fn(async (_now: Date) => 0),
  contact: object = {},
) {
  const query = { from: () => query, innerJoin: () => query, where: () => query } as {
    from: () => unknown;
    innerJoin: () => unknown;
    where: () => unknown;
    orderBy?: () => Promise<typeof rows>;
  };
  query.orderBy = () => Promise.resolve(rows);
  const db = {
    runAsSystem: vi
      .fn()
      .mockResolvedValue([{ userId: ANA, name: 'Ana Souza', timezone: 'America/Sao_Paulo' }]),
    runAsUser: (_user: string, _role: string, run: (tx: unknown) => unknown) =>
      run({ select: () => query }),
  };
  const links = { sendDaily: vi.fn().mockResolvedValue(undefined) };
  const sent = new Set<string>();
  const redis = {
    exists: vi.fn(async (key: string) => (sent.has(key) ? 1 : 0)),
    set: vi.fn(async (key: string) => sent.add(key)),
  };
  const followUp = { allows: vi.fn().mockResolvedValue(allowed) };
  const markMissed = vi.fn().mockResolvedValue(0);
  const warn = vi.fn();
  const deps = [
    {},
    {},
    db,
    links,
    { markMissed },
    { closeForgotten },
    followUp,
    { of: vi.fn().mockResolvedValue({ nutrition: true, fewerMessages: false, ...contact }) },
    redis,
    { forUser: (...parts: string[]) => parts.join(':') },
    { setContext: vi.fn(), info: vi.fn(), warn },
  ];
  const scheduler = new TrainingDailyScheduler(
    ...(deps as unknown as ConstructorParameters<typeof TrainingDailyScheduler>),
  );
  return { scheduler, links, markMissed, warn };
}

describe('link do dia às 4h', () => {
  it('em dia de treino, sai com o treino', async () => {
    const { scheduler, links } = build([{ title: 'Força A', status: 'PLANNED' }]);
    expect(await scheduler.scan(FOUR_AM)).toMatchObject({ sent: 1 });
    expect(links.sendDaily).toHaveBeenCalledWith(
      expect.objectContaining({ userId: ANA, titles: ['Força A'], date: '2026-12-25' }),
    );
  });

  it('em dia sem treino também sai, uma vez só', async () => {
    const { scheduler, links } = build([]);
    expect(await scheduler.scan(FOUR_AM)).toMatchObject({ sent: 1 });
    expect(await scheduler.scan(FOUR_AM)).toMatchObject({ sent: 0 });
    expect(links.sendDaily).toHaveBeenCalledTimes(1);
    expect(links.sendDaily).toHaveBeenCalledWith(expect.objectContaining({ titles: [] }));
  });

  it('quem pediu menos mensagens recebe o link só nos dias de treino', async () => {
    const forgotten = vi.fn(async () => 0);
    const rest = build([], true, forgotten, { fewerMessages: true });
    expect(await rest.scheduler.scan(FOUR_AM)).toMatchObject({ sent: 0 });
    const training = build([{ title: 'Força A', status: 'PLANNED' }], true, forgotten, {
      fewerMessages: true,
    });
    expect(await training.scheduler.scan(FOUR_AM)).toMatchObject({ sent: 1 });
  });

  it('não sai fora das 4h, antes do início combinado nem depois do treino feito', async () => {
    const later = build([]);
    await later.scheduler.scan(new Date('2026-12-25T08:00:00Z'));
    const notStarted = build([], false);
    await notStarted.scheduler.scan(FOUR_AM);
    const done = build([{ title: 'Força A', status: 'DONE' }]);
    await done.scheduler.scan(FOUR_AM);
    for (const { links } of [later, notStarted, done]) {
      expect(links.sendDaily).not.toHaveBeenCalled();
    }
  });
});

describe('treinos que ficaram abertos', () => {
  it('são fechados antes de marcar o que não foi feito', async () => {
    const closeForgotten = vi.fn(async () => 2);
    const { scheduler, markMissed } = build([], true, closeForgotten);
    await scheduler.scan(FOUR_AM);
    expect(closeForgotten).toHaveBeenCalledWith(FOUR_AM);
    expect(closeForgotten.mock.invocationCallOrder[0]).toBeLessThan(
      markMissed.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('se o fechamento falhar, o link do dia sai do mesmo jeito', async () => {
    const closeForgotten = vi.fn(async () => {
      throw new Error('banco fora do ar');
    });
    const { scheduler, warn } = build([], true, closeForgotten);
    expect(await scheduler.scan(FOUR_AM)).toMatchObject({ sent: 1 });
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'forgotten_workouts_failed' }),
      expect.any(String),
    );
  });
});
