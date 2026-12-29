import { describe, expect, it } from 'vitest';

import type { PlanSession, StrengthExercise } from '@movivo/shared';

import type { ValidationContext } from '../../../core/agents/agent-task';
import { devMethodologyParameters } from '../../../core/database/seed-methodology';
import { sessionMinutes } from '../calc/strength-session';
import type { BlockOutput } from './blocks';
import type { StrengthCandidate, StrengthInput } from './strength';
import { repairStrengthBlock } from './strength-repair';

const ctx = {
  state: {},
  methodology: { STRENGTH: devMethodologyParameters('STRENGTH') },
} as unknown as ValidationContext;

const candidate = (id: string, group: string, pattern = 'HORIZONTAL_PUSH'): StrengthCandidate => ({
  id,
  name: id,
  pattern,
  muscleGroups: [group],
  equipment: [],
  measurement: 'REPS',
});

const BASE: StrengthCandidate[] = [
  candidate('supino', 'peito'),
  candidate('crucifixo', 'peito', 'ISOLATION'),
  candidate('remada', 'costas', 'HORIZONTAL_PULL'),
  candidate('puxada', 'costas', 'VERTICAL_PULL'),
  candidate('desenvolvimento', 'ombro', 'VERTICAL_PUSH'),
  candidate('elevacao', 'ombro', 'ISOLATION'),
  candidate('agachamento', 'quadríceps', 'SQUAT'),
  candidate('extensora', 'quadríceps', 'ISOLATION'),
  candidate('stiff', 'posterior de coxa', 'HINGE'),
  candidate('elevacao_pelvica', 'glúteo', 'HINGE'),
];
const CANDIDATES = [...BASE, ...BASE.map((c) => ({ ...c, id: `${c.id}_b` }))];

const input = (over: Partial<StrengthInput> = {}): StrengthInput => ({
  level: 'INTERMEDIATE',
  goal: 'HYPERTROPHY',
  phase: 'HYPERTROPHY',
  sessionsPerWeek: 2,
  minutesPerSession: 75,
  weeksInBlock: 4,
  split: 'FULL_BODY',
  modalityPriority: 1,
  candidates: CANDIDATES,
  preferredExerciseIds: [],
  ...over,
});

type Row = {
  id: string;
  sets: number;
  rest: number;
  durationSeconds?: number;
  reps?: { min: number; max: number };
  warmup?: StrengthExercise['warmup'];
};

const WARMED: StrengthExercise['warmup'] = [{ sets: 2, reps: { min: 8, max: 10 } }];

function session(rows: Row[], estimatedMinutes = 70, weeklyFrequency = 2): PlanSession {
  return {
    key: 'A',
    title: 'Treino A',
    purpose: 'Sessão de teste',
    priority: 'KEY',
    weeklyFrequency,
    estimatedMinutes,
    estimatedRpe: 7,
    content: {
      modality: 'STRENGTH',
      focus: 'Corpo todo',
      exercises: rows.map((row) => ({
        exerciseId: row.id,
        name: row.id,
        sets: row.sets,
        reps: row.reps ?? { min: 8, max: 12 },
        ...(row.warmup ? { warmup: row.warmup } : {}),
        loadStrategy: 'DOUBLE_PROGRESSION' as const,
        rir: 2,
        restSeconds: row.rest,
        ...(row.durationSeconds ? { durationSeconds: row.durationSeconds } : {}),
      })),
    },
  } as PlanSession;
}

const block = (sessions: PlanSession[]): BlockOutput => ({
  summary: 'Bloco de força.',
  phases: [{ name: 'Base', focus: 'Volume', weeks: 4, endsWithDeload: false }],
  sessions,
  notes: [],
});

const FULL_BODY: Row[] = [
  { id: 'supino', sets: 4, rest: 120, warmup: WARMED },
  { id: 'remada', sets: 4, rest: 120 },
  { id: 'desenvolvimento', sets: 4, rest: 120 },
  { id: 'agachamento', sets: 4, rest: 120 },
  { id: 'stiff', sets: 4, rest: 120 },
  { id: 'elevacao_pelvica', sets: 4, rest: 120 },
];

function exercisesOf(output: BlockOutput, index = 0): StrengthExercise[] {
  const content = output.sessions[index]?.content;
  return content?.modality === 'STRENGTH' ? content.exercises : [];
}

const setsOf = (output: BlockOutput) => exercisesOf(output).map((e) => e.sets);

describe('repairStrengthBlock', () => {
  it('sessão que cabe no tempo e estimativa coerente saem como vieram', () => {
    const output = block([session(FULL_BODY, 70)]);
    expect(repairStrengthBlock(input(), output, ctx)).toEqual(output);
  });

  it('poucas repetições ficam nos multiarticulares: isolado e core voltam para 8 a 12', () => {
    const low = { min: 3, max: 6 };
    const candidates = [...CANDIDATES, candidate('prancha_com_carga', 'abdômen', 'CORE')];
    const repaired = repairStrengthBlock(
      input({ goal: 'STRENGTH', candidates }),
      block([
        session([
          { id: 'supino', sets: 3, rest: 180, reps: low },
          { id: 'extensora', sets: 3, rest: 90, reps: low },
          { id: 'elevacao', sets: 3, rest: 60, reps: { min: 6, max: 10 } },
          { id: 'prancha_com_carga', sets: 3, rest: 60, reps: low },
        ]),
      ]),
      ctx,
    );
    expect(exercisesOf(repaired).map((e) => e.reps)).toEqual([
      low,
      { min: 8, max: 12 },
      { min: 6, max: 10 },
      { min: 8, max: 12 },
    ]);
  });

  it('sessão sem aquecimento ganha séries progressivas no primeiro multiarticular com carga', () => {
    const rows: Row[] = [
      { id: 'crucifixo', sets: 3, rest: 60 },
      { id: 'remada', sets: 3, rest: 120 },
      { id: 'supino', sets: 3, rest: 120 },
    ];
    const warmups = (output: BlockOutput) => exercisesOf(output).map((e) => e.warmup?.length ?? 0);
    const added = repairStrengthBlock(input(), block([session(rows)]), ctx);
    expect(warmups(added)).toEqual([0, 2, 0]);
    expect(exercisesOf(added)[1]?.warmup).toEqual([
      { sets: 1, reps: { min: 10, max: 12 }, restSeconds: 45 },
      { sets: 1, reps: { min: 4, max: 6 }, restSeconds: 60 },
    ]);

    const own = rows.map((row, i) => (i === 2 ? { ...row, warmup: WARMED } : row));
    expect(warmups(repairStrengthBlock(input(), block([session(own)]), ctx))).toEqual([0, 0, 1]);

    const bodyweight = block([session([{ id: 'supino', sets: 3, rest: 90 }])]);
    for (const exercise of exercisesOf(bodyweight)) exercise.loadStrategy = 'BODYWEIGHT';
    expect(warmups(repairStrengthBlock(input(), bodyweight, ctx))).toEqual([0]);
  });

  it('passou do tempo: desce ao descanso mínimo antes de cortar séries e acerta a estimativa', () => {
    const output = block([session(FULL_BODY, 70)]);
    const repaired = repairStrengthBlock(input({ minutesPerSession: 60 }), output, ctx);
    expect(exercisesOf(repaired).map((e) => e.restSeconds)).toEqual([90, 90, 90, 90, 90, 90]);
    expect(setsOf(repaired)).toEqual([4, 4, 4, 4, 4, 4]);
    expect(repaired.sessions[0]?.estimatedMinutes).toBe(59);
    expect(exercisesOf(output)[0]?.restSeconds).toBe(120);
  });

  it('ainda sem caber, corta séries dos grupos com mais volume e poupa a ênfase', () => {
    const repaired = repairStrengthBlock(
      input({ minutesPerSession: 40, emphasisMuscleGroups: ['peito'] }),
      block([session(FULL_BODY, 40)]),
      ctx,
    );
    expect(setsOf(repaired)).toEqual([4, 2, 2, 3, 3, 3]);
    expect(sessionMinutes(exercisesOf(repaired))).toBeLessThanOrEqual(44);
  });

  it('o cardio de fim de sessão não perde descanso nem séries; sem o que cortar, para', () => {
    const repaired = repairStrengthBlock(
      input({
        minutesPerSession: 20,
        cardio: {
          targetMinutes: 150,
          coveredMinutes: 0,
          weeklyMinutes: 60,
          perSessionMinutes: { min: 10, max: 30 },
          leftoverMinutes: 0,
          candidates: [{ id: 'esteira', name: 'Esteira', intensity: 'MODERATE' }],
        },
      }),
      block([
        session(
          [
            { id: 'supino', sets: 1, rest: 120 },
            { id: 'desconhecido', sets: 1, rest: 120 },
            { id: 'esteira', sets: 1, rest: 0, durationSeconds: 1_800 },
          ],
          70,
        ),
      ]),
      ctx,
    );
    const exercises = exercisesOf(repaired);
    expect(exercises.map((e) => e.sets)).toEqual([1, 1, 1]);
    expect(exercises.map((e) => e.restSeconds)).toEqual([90, 90, 0]);
    expect(repaired.sessions[0]?.estimatedMinutes).toBe(20);
  });

  it('estimativa baixa demais para o conteúdo é recalculada', () => {
    const repaired = repairStrengthBlock(input(), block([session(FULL_BODY, 10)]), ctx);
    expect(repaired.sessions[0]?.estimatedMinutes).toBe(
      Math.ceil(sessionMinutes(exercisesOf(repaired))),
    );
  });

  it('ênfase abaixo da média dos demais ganha séries no exercício com menos séries', () => {
    const rows: Row[] = [
      { id: 'supino', sets: 2, rest: 90 },
      { id: 'crucifixo', sets: 1, rest: 60 },
      { id: 'remada', sets: 4, rest: 90 },
      { id: 'desenvolvimento', sets: 4, rest: 90 },
      { id: 'agachamento', sets: 4, rest: 90 },
    ];
    const repaired = repairStrengthBlock(
      input({ emphasisMuscleGroups: ['peito'] }),
      block([session(rows, 60, 1), { ...session(rows, 60, 1), key: 'B' }]),
      ctx,
    );
    expect(setsOf(repaired).slice(0, 2)).toEqual([2, 2]);
    expect(
      exercisesOf(repaired, 1)
        .slice(0, 2)
        .map((e) => e.sets),
    ).toEqual([2, 2]);
  });

  it('ênfase não ganha séries sem tempo, acima do teto por sessão ou sem grupos para comparar', () => {
    const short: Row[] = [
      { id: 'supino', sets: 2, rest: 90, warmup: WARMED },
      { id: 'remada', sets: 4, rest: 90 },
      { id: 'desenvolvimento', sets: 4, rest: 90 },
      { id: 'agachamento', sets: 4, rest: 90 },
    ];
    const tight = block([session(short, 37, 2)]);
    expect(
      repairStrengthBlock(
        input({ minutesPerSession: 37, emphasisMuscleGroups: ['peito'] }),
        tight,
        ctx,
      ),
    ).toEqual(tight);

    const capped = block([
      session(
        [
          { id: 'supino', sets: 9, rest: 90, warmup: WARMED },
          { id: 'crucifixo', sets: 1, rest: 60 },
          { id: 'remada', sets: 12, rest: 90 },
          { id: 'desenvolvimento', sets: 12, rest: 90 },
          { id: 'agachamento', sets: 12, rest: 90 },
        ],
        110,
        1,
      ),
    ]);
    expect(
      repairStrengthBlock(
        input({ minutesPerSession: 180, emphasisMuscleGroups: ['peito'] }),
        capped,
        ctx,
      ),
    ).toEqual(capped);

    const chestOptions = CANDIDATES.filter((c) => c.muscleGroups[0] === 'peito');
    const singles = ['remada', 'desenvolvimento', 'agachamento', 'stiff'].flatMap((id) =>
      CANDIDATES.filter((c) => c.id === id),
    );
    const alone = block([session(short, 46, 2)]);
    expect(
      repairStrengthBlock(
        input({ emphasisMuscleGroups: ['peito'], candidates: [...chestOptions, ...singles] }),
        alone,
        ctx,
      ),
    ).toEqual(alone);
    expect(
      repairStrengthBlock(
        input({ sessionsPerWeek: 1, emphasisMuscleGroups: ['peito'] }),
        alone,
        ctx,
      ),
    ).toEqual(alone);
  });
});
