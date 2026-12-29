import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { PlanPhase, PlanRead, PlanSession } from '@movivo/shared';

import { TrainingPlan } from './training-plan';

type Training = NonNullable<PlanRead['training']>;

function session(key: string, content: PlanSession['content'], over: Partial<PlanSession> = {}) {
  return {
    key,
    title: key,
    purpose: `Objetivo de ${key}`,
    priority: 'KEY',
    weeklyFrequency: 1,
    estimatedMinutes: 50,
    estimatedRpe: 6,
    content,
    ...over,
  } as PlanSession;
}

const BASE_PHASE: PlanPhase = {
  name: 'Base',
  focus: 'Adaptação',
  weeks: 4,
  endsWithDeload: false,
};

function setup(
  sessions: PlanSession[],
  baseWeek: Training['baseWeek'] = [],
  phases: PlanPhase[] = [BASE_PHASE],
) {
  const training: Training = {
    version: 1,
    startsOn: '2026-11-04',
    structure: {
      summary: 'Resumo do protocolo.',
      modalityPriorities: [{ modality: 'STRENGTH', priority: 1 }],
      phases,
      sessions,
    },
    upcoming: [],
    baseWeek,
  };
  const plan = {
    firstName: 'Ana',
    student: null,
    strategy: null,
    milestones: [],
    tasks: [],
    training,
    nutrition: null,
    physique: null,
  } as PlanRead;
  return { plan, training };
}

const RUN_WITH_REFERENCE = session('CORRIDA', {
  modality: 'RUNNING',
  kind: 'INTERVALS',
  terrain: 'ANY',
  segments: [
    {
      type: 'WARMUP',
      durationSeconds: 600,
      target: { by: 'ZONE', zone: 'Z1' },
      paceReference: { secondsPerKm: { min: 360, max: 390 }, treadmill: true },
    },
    {
      type: 'WORK',
      repeat: 5,
      distanceMeters: 400,
      target: { by: 'PACE', secondsPerKm: { min: 270, max: 285 } },
      notes: 'Recupere andando.',
    },
    {
      type: 'COOLDOWN',
      repeat: 1,
      durationSeconds: 300,
      target: { by: 'RPE', rpe: { min: 2, max: 3 } },
    },
  ],
} as PlanSession['content']);

function rowOf(table: HTMLElement, title: string) {
  return within(table).getByText(title).closest('[role="row"]') as HTMLElement;
}

describe('TrainingPlan', () => {
  it('mostra as fases com as semanas de cada uma e a semana mais leve', () => {
    const { plan, training } = setup(
      [RUN_WITH_REFERENCE],
      [],
      [
        { ...BASE_PHASE, endsWithDeload: true },
        { name: 'Força', focus: 'Mais carga e menos repetições', weeks: 3, endsWithDeload: false },
      ],
    );
    render(<TrainingPlan plan={plan} training={training} />);
    const phases = within(screen.getByRole('list', { name: 'Fases do treino' }));
    const [first, second] = phases.getAllByRole('listitem');
    expect(first).toHaveTextContent('Semanas 1 a 4');
    expect(first).toHaveTextContent('A semana 4 é mais leve');
    expect(second).toHaveTextContent('Semanas 5 a 7');
    expect(second).toHaveTextContent('Mais carga e menos repetições');
    expect(second).not.toHaveTextContent('mais leve');
    expect(screen.getByText(/O que muda em cada fase/)).toBeVisible();
  });

  it('corrida com referência de ritmo explica a zona e mostra ritmo e esteira', () => {
    const { plan, training } = setup([RUN_WITH_REFERENCE]);
    render(<TrainingPlan plan={plan} training={training} />);

    expect(screen.getByText(/quem manda é a zona de frequência cardíaca/)).toBeVisible();
    expect(screen.getByText(/as etapas de cada corrida, volume e alvo/)).toBeVisible();
    const table = screen.getByRole('table', { name: 'Etapa' });
    expect(rowOf(table, 'Aquecimento')).toHaveTextContent('10 min');
    expect(rowOf(table, 'Aquecimento')).toHaveTextContent('zona 1');
    expect(rowOf(table, 'Aquecimento')).toHaveTextContent('~6:00–6:30');
    expect(rowOf(table, 'Estímulo × 5')).toHaveTextContent('Recupere andando.');
    expect(rowOf(table, 'Estímulo × 5')).toHaveTextContent('400 m');
    expect(rowOf(table, 'Desaquecimento')).toHaveTextContent('esforço 2–3/10');
    expect(screen.getByText('Zona (1 a 5)')).toBeVisible();
    expect(screen.getByText('Ritmo e esteira')).toBeVisible();
    expect(screen.queryByText('RIR (repetições em reserva)')).not.toBeInTheDocument();
    expect(screen.getAllByText('Dia a definir')).toHaveLength(2);
  });

  it('corrida sem referência pede para seguir o alvo de cada etapa', () => {
    const { plan, training } = setup([
      session('CORRIDA', {
        modality: 'RUNNING',
        kind: 'EASY',
        terrain: 'ANY',
        segments: [{ type: 'STEADY', distanceMeters: 5000, target: { by: 'ZONE', zone: 'Z2' } }],
      } as PlanSession['content']),
    ]);
    render(<TrainingPlan plan={plan} training={training} />);

    expect(screen.getByText(/siga o alvo de cada etapa/)).toBeVisible();
    expect(rowOf(screen.getByRole('table', { name: 'Etapa' }), 'Contínuo')).toHaveTextContent('–');
    expect(screen.queryByText('Ritmo e esteira')).not.toBeInTheDocument();
  });

  it('força, HYROX e outro esporte na mesma semana, com treino repetido', () => {
    const strength = session('FORCA', {
      modality: 'STRENGTH',
      focus: 'Corpo todo',
      exercises: [
        {
          exerciseId: 'supino',
          name: 'Supino',
          sets: 3,
          reps: { min: 8, max: 8 },
          loadStrategy: 'RIR',
          restSeconds: 120,
          technique: 'DROP_SET',
          warmup: [
            { sets: 2, reps: { min: 10, max: 10 } },
            { sets: 1, durationSeconds: 30 },
          ],
          notes: 'Desça devagar.',
        },
        {
          exerciseId: 'prancha',
          name: 'Prancha',
          sets: 3,
          durationSeconds: 45,
          loadStrategy: 'BODYWEIGHT',
          restSeconds: 60,
        },
      ],
    } as PlanSession['content']);
    const hyrox = session('HYROX', {
      modality: 'HYROX',
      kind: 'SIMULATION',
      rounds: 2,
      blocks: [
        { type: 'RUN', distanceMeters: 1000, target: { by: 'ZONE', zone: 'Z3' } },
        { type: 'STATION', station: 'WALL_BALLS', reps: 30, loadKg: 6 },
        { type: 'STATION', station: 'SLED_PUSH', distanceMeters: 50 },
        { type: 'REST', durationSeconds: 90 },
      ],
    } as PlanSession['content']);
    const external = session(
      'LUTA',
      {
        modality: 'EXTERNAL_SPORT',
        sport: 'OTHER',
        label: 'Jiu-jítsu',
        plannedMinutes: 60,
        plannedRpe: 7,
      } as PlanSession['content'],
      { priority: 'COMPLEMENTARY' },
    );
    const { plan, training } = setup(
      [strength, hyrox, external],
      [
        { weekday: 'MON', slot: 'EVENING', planSessionKey: 'FORCA' },
        { weekday: 'WED', slot: 'EVENING', planSessionKey: 'HYROX' },
        { weekday: 'THU', slot: 'EVENING', planSessionKey: 'FORCA' },
        { weekday: 'SAT', slot: 'MORNING', planSessionKey: 'LUTA' },
      ],
    );
    render(
      <TrainingPlan plan={plan} training={training} actions={<a href="/pdf">PDF do treino</a>} />,
    );

    expect(screen.getByRole('link', { name: 'PDF do treino' })).toBeVisible();
    expect(screen.getByText(/e as etapas de cada corrida\./)).toBeVisible();
    expect(screen.getByText(/Controle a carga pelo RIR/)).toBeVisible();
    expect(screen.getByText('FORCA: mesmo treino de segunda.')).toBeVisible();

    const exercises = screen.getByRole('table', { name: 'Exercício' });
    const supino = rowOf(exercises, 'Supino');
    expect(supino).toHaveTextContent('Técnica: drop-set');
    expect(supino).toHaveTextContent('Aquecimento: 2 × 10 reps + 1 × 30 s');
    expect(supino).toHaveTextContent('Desça devagar.');
    expect(supino).toHaveTextContent('8 reps');
    expect(rowOf(exercises, 'Prancha')).toHaveTextContent('45 s');
    expect(rowOf(exercises, 'Prancha')).toHaveTextContent('–');

    const blocks = screen.getByRole('table', { name: 'Bloco' });
    expect(rowOf(blocks, '2 voltas')).toHaveTextContent('Repita os 4 blocos abaixo 2 vezes.');
    expect(rowOf(blocks, 'Corrida')).toHaveTextContent('1 km');
    expect(rowOf(blocks, 'Wall balls')).toHaveTextContent('30 reps');
    expect(rowOf(blocks, 'Wall balls')).toHaveTextContent('6 kg');
    expect(rowOf(blocks, 'Sled push')).toHaveTextContent('50 m');
    expect(rowOf(blocks, 'Pausa')).toHaveTextContent('90 s');

    const external_ = screen.getByRole('table', { name: 'Atividade' });
    expect(rowOf(external_, 'Jiu-jítsu')).toHaveTextContent('~7/10');

    const legend = screen
      .getByRole('heading', { name: 'Legenda' })
      .closest('section') as HTMLElement;
    for (const term of [
      'RIR (repetições em reserva)',
      'Por reserva (RIR)',
      'Peso corporal',
      'drop-set',
      'Zona (1 a 5)',
    ]) {
      expect(within(legend).getByText(term)).toBeVisible();
    }
  });

  it('só outro esporte: sem legenda e com os passos básicos', () => {
    const { plan, training } = setup([
      session('LUTA', {
        modality: 'EXTERNAL_SPORT',
        sport: 'MARTIAL_ARTS',
        label: 'Jiu-jítsu',
        plannedMinutes: 60,
        plannedRpe: 7,
      } as PlanSession['content']),
    ]);
    render(<TrainingPlan plan={plan} training={training} />);

    expect(screen.queryByRole('heading', { name: 'Legenda' })).not.toBeInTheDocument();
    expect(
      screen.getByText(/séries, repetições, descanso e RIR \(repetições em reserva\)/),
    ).toBeVisible();
    expect(screen.getByText('01')).toBeVisible();
    expect(screen.getByText('02')).toBeVisible();
    expect(screen.queryByText('03')).not.toBeInTheDocument();
  });
});
