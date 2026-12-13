import { describe, expect, it, vi } from 'vitest';

import { FollowUpStartService } from './follow-up-start.service';

const USER = '11111111-1111-4111-8111-111111111111';

function build(results: unknown[][]) {
  const queue = [...results];
  const query = () => {
    const chain = {
      select: () => chain,
      from: () => chain,
      where: () => Promise.resolve(queue.shift() ?? []),
    };
    return chain;
  };
  const tx = { select: vi.fn(() => query()) };
  const db = { runAsSystem: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)) };
  return new FollowUpStartService(db as never);
}

const SATURDAY_EVENING = new Date('2026-12-12T22:54:13Z');

describe('FollowUpStartService', () => {
  it('recebeu sábado à noite: o acompanhamento começa domingo, sem cobrar o sábado', async () => {
    const rows = () => [
      [{ timezone: 'America/Sao_Paulo' }],
      [{ publishedAt: SATURDAY_EVENING }],
      [{ publishedAt: new Date('2026-12-12T22:55:00Z') }],
      [],
    ];
    const sunday = new Date('2026-12-13T15:00:00Z');
    expect(await build(rows()).allows(USER, 'DAILY', sunday)).toBe(true);
    expect(await build(rows()).allows(USER, 'TRAINING_DAY', sunday)).toBe(true);
    expect(await build(rows()).allows(USER, 'MISSED_SESSION', sunday)).toBe(false);
    expect(await build(rows()).allows(USER, 'WEEKLY', sunday)).toBe(false);
    expect(await build(rows()).trainingStartsOn(USER)).toBe('2026-12-13');
  });

  it('a data que o aluno declarou adia a cobrança de treino', async () => {
    const service = build([
      [{ timezone: 'America/Sao_Paulo' }],
      [{ publishedAt: SATURDAY_EVENING }],
      [],
      [{ value: '2026-12-15' }],
    ]);
    expect(await service.trainingStartsOn(USER)).toBe('2026-12-15');
  });

  it('sem plano publicado e sem fuso cadastrado não acompanha', async () => {
    const service = build([[], [{ publishedAt: null }], [], []]);
    expect(await service.allows(USER, 'DAILY')).toBe(false);
  });
});
