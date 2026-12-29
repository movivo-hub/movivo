import { describe, expect, it, vi } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { planSessions, scheduledSessions, trainingPlans } from '../../core/database/schema';
import { PlanRolloverService } from './plan-rollover.service';

const NOW = new Date('2026-12-28T12:00:00Z');
const strength = {
  key: 'A',
  title: 'Corpo todo',
  priority: 'KEY',
  weeklyFrequency: 2,
  estimatedMinutes: 45,
  estimatedRpe: 6,
  content: {
    modality: 'STRENGTH',
    focus: 'Corpo todo',
    exercises: [{ exerciseId: 'agachamento_livre', name: 'Agachamento livre', sets: 5 }],
  },
};
const plan = {
  id: 'plano',
  startsOn: '2026-12-28',
  structure: {
    phases: [{ name: 'Base', focus: 'Técnica', weeks: 2, endsWithDeload: true }],
    sessions: [strength],
  },
};

function build(answers: Parameters<typeof fakeTransaction>[0]) {
  const { db, written } = fakeTransaction(answers);
  const publishedOf = vi.fn(async (domain: string) =>
    domain === 'STRENGTH' ? { parameters: { deloadVolumeReductionPct: 40 } } : null,
  );
  const windows = ['MON', 'WED', 'FRI'].map((weekday) => ({
    weekday,
    slot: 'MORNING',
    maxMinutes: 60,
  }));
  const availability = [
    { kind: 'AVAILABILITY', windows, variesWeekly: false, maxSessionsPerWeek: 3 },
  ];
  const modalities = [{ modality: 'STRENGTH', level: 'INTERMEDIATE', venue: 'FULL_GYM' }];
  const read = async () => ({
    slices: {
      identity: { timezone: 'America/Sao_Paulo' },
      availability,
      training: { modalities, venues: ['FULL_GYM'] },
    },
  });
  const record = vi.fn();
  const service = new PlanRolloverService(
    db,
    { read } as never,
    { publishedOf } as never,
    { record } as never,
  );
  return { service, written, record };
}

describe('agenda das próximas semanas', () => {
  it('marca as duas semanas e só a última da fase vem mais leve', async () => {
    const { service, written, record } = build([
      [trainingPlans, [plan]],
      [planSessions, [{ id: 'sessao', key: 'A' }]],
    ]);
    expect(await service.ensureHorizon('aluno', NOW)).toEqual({ scheduled: 4, weeks: 2 });
    const [first, last] = written(scheduledSessions).map(
      ({ values }) => values as unknown as { weekStart: string; adjustment?: unknown }[],
    );
    expect(first?.map((row) => row.weekStart)).toEqual(['2026-12-28', '2026-12-28']);
    expect(first?.every((row) => row.adjustment === undefined)).toBe(true);
    expect(last?.map((row) => row.weekStart)).toEqual(['2027-01-04', '2027-01-04']);
    expect(last?.every((row) => row.adjustment !== undefined)).toBe(true);
    expect(record).toHaveBeenCalledOnce();
  });

  it('semana já marcada ou aluno sem plano ativo: nada muda', async () => {
    const done = build([
      [trainingPlans, [plan]],
      [planSessions, [{ id: 'sessao', key: 'A' }]],
      [scheduledSessions, [{ id: 'marcada' }]],
    ]);
    expect(await done.service.ensureHorizon('aluno', NOW)).toEqual({ scheduled: 0, weeks: 0 });
    expect(done.record).not.toHaveBeenCalled();
    expect(await build([]).service.ensureHorizon('aluno', NOW)).toEqual({
      scheduled: 0,
      weeks: 0,
    });
  });
});
