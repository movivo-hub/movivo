import { describe, expect, it, vi } from 'vitest';

import type { PlanSession, TrainingPlanStructure } from '@movivo/shared';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { scheduledSessions, trainingPlans } from '../../core/database/schema';
import { ProtocolReviewService } from './protocol-review.service';
import { parseStateView } from './state-view';

const PLAN = '22222222-2222-4222-8222-222222222222';

const session = (key: string, modality: 'STRENGTH' | 'RUNNING', minutes: number): PlanSession =>
  ({
    key,
    title: key,
    purpose: 'teste',
    priority: 'KEY',
    weeklyFrequency: 2,
    estimatedMinutes: minutes,
    estimatedRpe: 5,
    content:
      modality === 'STRENGTH'
        ? { modality, focus: 'Corpo todo', exercises: [] }
        : { modality, kind: 'EASY', segments: [], terrain: 'ANY' },
  }) as unknown as PlanSession;

const structure: TrainingPlanStructure = {
  summary: 'Força e corrida leve na mesma janela.',
  modalityPriorities: [
    { modality: 'STRENGTH', priority: 1 },
    { modality: 'RUNNING', priority: 2 },
  ],
  phases: [{ name: 'Base', focus: 'x', weeks: 4, endsWithDeload: false }],
  sessions: [session('FORCA', 'STRENGTH', 35), session('CORRIDA', 'RUNNING', 20)],
  combinations: [{ keys: ['FORCA', 'CORRIDA'], weeklyFrequency: 2 }],
};

const view = parseStateView({
  availability: [
    {
      kind: 'AVAILABILITY',
      windows: ['MON', 'TUE', 'WED', 'THU', 'FRI'].map((weekday) => ({
        weekday,
        slot: 'MORNING',
        maxMinutes: 60,
      })),
      variesWeekly: false,
      maxSessionsPerWeek: 4,
    },
  ],
  training: { venues: ['FULL_GYM'], modalities: [], externalSports: [] },
});

type Answer = [table: unknown, rows: unknown[]];

async function trainingReview(options: {
  status?: 'DRAFT' | 'ACTIVE';
  hora?: string;
  answers?: readonly Answer[];
}) {
  const { db } = fakeTransaction([
    [trainingPlans, []] as never,
    [scheduledSessions, []] as never,
    ...((options.answers ?? []) as never[]),
  ]);
  const service = new ProtocolReviewService(
    db as never,
    {} as never,
    { publishedOf: vi.fn().mockResolvedValue(null) } as never,
    { getAll: () => [] } as never,
    {} as never,
  );
  const internals = service as unknown as Record<string, unknown>;
  internals.plan = vi.fn().mockResolvedValue({
    id: PLAN,
    deliveredVersion: 1,
    status: options.status ?? 'DRAFT',
    goalId: null,
    startsOn: '2026-11-02',
    structure,
  });
  const clock = {
    data: '2026-11-09',
    hora: options.hora ?? '09:00',
    diaDaSemana: 'segunda-feira',
    fuso: 'America/Sao_Paulo',
  };
  internals.readState = vi.fn().mockResolvedValue({ view, today: clock.data, slices: {}, clock });

  const review = await service.view('user', { type: 'PUBLISH_TRAINING_PLAN', planId: PLAN }, true);
  if (review.kind !== 'TRAINING' || !review.weekModel) throw new Error('esperava treino');
  return { ...review, weekModel: review.weekModel };
}

describe('dia em que o treino em revisão começa', () => {
  it('primeiro plano liberado de manhã começa no mesmo dia; à noite, no dia seguinte', async () => {
    const morning = await trainingReview({});
    expect(morning.startsOn).toBe('2026-11-09');
    expect(morning.weekPreview.startsOn).toBe('2026-11-09');
    const evening = await trainingReview({ hora: '20:00' });
    expect(evening.startsOn).toBe('2026-11-10');
    expect(evening.weekPreview.sessions.every((s) => s.date >= '2026-11-10')).toBe(true);
  });

  it('plano que substitui outro começa no dia seguinte', async () => {
    const review = await trainingReview({ answers: [[trainingPlans, [{ id: 'atual' }]]] });
    expect(review.startsOn).toBe('2026-11-10');
    expect(review.weekPreview.startsOn).toBe('2026-11-10');
  });

  it('plano já ativo mostra a data em que começou e a semana a partir de hoje', async () => {
    const review = await trainingReview({ status: 'ACTIVE' });
    expect(review.startsOn).toBe('2026-11-02');
    expect(review.weekPreview.startsOn).toBe('2026-11-09');
  });
});

describe('revisão do protocolo com sessão combinada', () => {
  it('a semana modelo põe as duas sessões combinadas na mesma janela', async () => {
    const { weekModel: model } = await trainingReview({});
    const days = (key: string) =>
      model.sessions.filter((s) => s.sessionKey === key).map((s) => `${s.weekday} ${s.slot}`);
    expect(days('FORCA')).toHaveLength(2);
    expect(days('CORRIDA')).toEqual(days('FORCA'));
    expect(model.dropped).toEqual([]);
  });
});
