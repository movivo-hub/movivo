import { describe, expect, it, vi } from 'vitest';

import type { PlanSession, TrainingPlanStructure } from '@movivo/shared';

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

describe('revisão do protocolo com sessão combinada', () => {
  it('a semana modelo põe as duas sessões combinadas na mesma janela', async () => {
    const service = new ProtocolReviewService(
      {} as never,
      {} as never,
      { publishedOf: vi.fn().mockResolvedValue(null) } as never,
      { getAll: () => [] } as never,
      {} as never,
    );
    const internals = service as unknown as Record<string, unknown>;
    internals.plan = vi.fn().mockResolvedValue({
      id: PLAN,
      deliveredVersion: 1,
      status: 'DRAFT',
      goalId: null,
      startsOn: null,
      structure,
    });
    internals.readState = vi.fn().mockResolvedValue({ view, today: '2026-11-09', slices: {} });

    const review = await service.view(
      'user',
      { type: 'PUBLISH_TRAINING_PLAN', planId: PLAN },
      true,
    );

    if (review.kind !== 'TRAINING' || !review.weekModel) throw new Error('esperava treino');
    const model = review.weekModel;
    const days = (key: string) =>
      model.sessions.filter((s) => s.sessionKey === key).map((s) => `${s.weekday} ${s.slot}`);
    expect(days('FORCA')).toHaveLength(2);
    expect(days('CORRIDA')).toEqual(days('FORCA'));
    expect(model.dropped).toEqual([]);
  });
});
