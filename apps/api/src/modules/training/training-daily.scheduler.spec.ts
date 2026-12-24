import { describe, expect, it, vi } from 'vitest';

import { TrainingDailyScheduler } from './training-daily.scheduler';

const ANA = '11111111-1111-4111-8111-111111111111';
const FOUR_AM = new Date('2026-12-25T07:00:00Z');

function build(rows: Array<{ title: string; status: string }>, allowed = true) {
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
  const deps = [
    {},
    {},
    db,
    links,
    { markMissed: vi.fn().mockResolvedValue(0) },
    followUp,
    redis,
    { forUser: (...parts: string[]) => parts.join(':') },
    { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() },
  ];
  const scheduler = new TrainingDailyScheduler(
    ...(deps as unknown as ConstructorParameters<typeof TrainingDailyScheduler>),
  );
  return { scheduler, links };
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
