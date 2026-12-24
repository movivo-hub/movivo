import { describe, expect, it, vi } from 'vitest';

import { TrainingFollowUpService } from './training-follow-up.service';

const USER = '11111111-1111-4111-8111-111111111111';
const SUNDAY_10_PM_IN_BRASILIA = new Date('2026-12-21T01:00:00Z');

function build(options: { marked?: boolean } = {}) {
  const redis = {
    set: vi.fn(async () => (options.marked ? null : 'OK')),
    del: vi.fn(async () => 1),
  };
  const tx = { select: () => ({ from: () => ({ where: async () => [] }) }) };
  const db = {
    runAsUser: vi.fn(async (_user: string, _role: string, work: (t: typeof tx) => unknown) =>
      work(tx),
    ),
  };
  const state = {
    read: vi.fn(async () => ({
      slices: { identity: { timezone: 'America/Sao_Paulo' }, goals: null },
      version: 1,
    })),
  };
  const service = new TrainingFollowUpService(
    db as never,
    { run: vi.fn() } as never,
    state as never,
    { render: vi.fn() } as never,
    {} as never,
    {} as never,
    { send: vi.fn() } as never,
    { recent: vi.fn() } as never,
    { openForReview: vi.fn() } as never,
    redis as never,
    { forUser: (_user: string, ...parts: string[]) => parts.join(':') } as never,
    { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() } as never,
  );
  return { service, redis, db };
}

describe('TrainingFollowUpService', () => {
  it('no domingo às 22h de Brasília marca a semana local e pula quando não há plano', async () => {
    const { service, redis, db } = build();

    await expect(service.handle(USER, SUNDAY_10_PM_IN_BRASILIA)).resolves.toEqual({
      status: 'SKIPPED',
      reason: 'NO_PLAN',
    });
    expect(redis.set).toHaveBeenCalledWith(
      'training-follow-up:week:2026-12-14',
      '1',
      'EX',
      expect.any(Number),
      'NX',
    );
    expect(db.runAsUser).toHaveBeenCalledOnce();
    expect(redis.del).toHaveBeenCalledWith('training-follow-up:week:2026-12-14');
  });

  it('semana já tratada não roda de novo', async () => {
    const { service, db } = build({ marked: true });

    await expect(service.handle(USER, SUNDAY_10_PM_IN_BRASILIA)).resolves.toEqual({
      status: 'SKIPPED',
      reason: 'ALREADY_HANDLED',
    });
    expect(db.runAsUser).not.toHaveBeenCalled();
  });
});
