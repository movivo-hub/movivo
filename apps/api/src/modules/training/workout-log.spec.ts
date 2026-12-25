import type { SessionContent } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import {
  cameFromChat,
  chatSource,
  displacedBy,
  forgottenStatus,
  isAnotherWorkout,
  pickPlanned,
  trainedLoad,
  trainedMetrics,
} from './workout-log';

const row = (
  id: string,
  { modality = 'STRENGTH', status = 'PLANNED', executed = null as string | null } = {},
) => ({ id, modality, status, execution: executed ? { status: executed } : null });

const STRENGTH = {
  modality: 'STRENGTH',
  exercises: [{ sets: 4 }, { sets: 3 }],
} as unknown as SessionContent;
const RUN = { modality: 'RUNNING', segments: [] } as unknown as SessionContent;

describe('treino do plano que o aluno conta ter feito', () => {
  it('é o da modalidade que ele fez e que ainda está em aberto', () => {
    const rows = [
      row('feito', { status: 'DONE', executed: 'COMPLETED' }),
      row('pulado', { status: 'SKIPPED' }),
      row('perdido', { status: 'MISSED', executed: 'IN_PROGRESS' }),
      row('corrida', { modality: 'RUNNING' }),
    ];
    expect(pickPlanned(rows, 'STRENGTH')?.id).toBe('perdido');
    expect(pickPlanned(rows, 'RUNNING')?.id).toBe('corrida');
    expect(pickPlanned(rows, 'HYROX')).toBeNull();
  });

  it('sem nenhum em aberto, é o retirado da agenda ou o que já foi feito', () => {
    const done = row('feito', { status: 'DONE', executed: 'COMPLETED' });
    expect(pickPlanned([done, row('pulado', { status: 'SKIPPED' })], 'STRENGTH')?.id).toBe(
      'pulado',
    );
    expect(pickPlanned([done], 'STRENGTH')?.id).toBe('feito');
  });
});

describe('treino que dá lugar ao que foi feito antes da hora', () => {
  it('é o único do dia que ainda não foi feito', () => {
    expect(displacedBy([row('a'), row('b')], 'a')?.id).toBe('b');
    expect(displacedBy([row('a'), row('b', { status: 'MISSED' })], 'a')?.id).toBe('b');
  });

  it('com dois em aberto, com um já feito ou retirado, ninguém muda de dia', () => {
    expect(displacedBy([row('a'), row('b'), row('c')], 'a')).toBeNull();
    expect(displacedBy([row('a'), row('b', { status: 'DONE' })], 'a')).toBeNull();
    expect(displacedBy([row('a'), row('b', { executed: 'PARTIAL' })], 'a')).toBeNull();
  });
});

describe('carga de um treino contado', () => {
  const planned = { minutes: 60, load: 360 };

  it('usa o esforço e a duração que ele disse', () => {
    expect(trainedLoad({ rpe: 8, minutes: 50 }, planned, false)).toBe(400);
  });

  it('completa com o previsto no plano o que ele não disse', () => {
    expect(trainedLoad({ rpe: null, minutes: null }, planned, false)).toBe(360);
    expect(trainedLoad({ rpe: null, minutes: 30 }, planned, true)).toBe(180);
    expect(trainedLoad({ rpe: 8, minutes: null }, planned, false)).toBe(480);
  });

  it('fica em branco quando não há base', () => {
    expect(trainedLoad({ rpe: null, minutes: null }, planned, true)).toBeNull();
    expect(trainedLoad({ rpe: 8, minutes: null }, null, false)).toBeNull();
    expect(trainedLoad({ rpe: 8, minutes: null }, { minutes: 0, load: 0 }, false)).toBeNull();
  });
});

describe('números da corrida que ele conta ou manda no print', () => {
  const run = (extra: object = {}) => ({
    modality: 'RUNNING' as const,
    metrics: null,
    minutes: null,
    ...extra,
  });

  it('com a distância e a duração, o ritmo é calculado', () => {
    expect(trainedMetrics(null, run({ metrics: { distanceMeters: 5_000 }, minutes: 28 }))).toEqual({
      distanceMeters: 5_000,
      movingSeconds: 1_680,
      avgPaceSecondsPerKm: 336,
    });
  });

  it('o ritmo que o relógio mostra vale mais que a conta', () => {
    const metrics = { distanceMeters: 5_020, movingSeconds: 1_694, avgPaceSecondsPerKm: 338 };
    expect(trainedMetrics(null, run({ metrics, minutes: 28 }))).toEqual(metrics);
  });

  it('a correção troca só o que ele corrigiu e refaz o ritmo', () => {
    const saved = {
      distanceMeters: 5_000,
      movingSeconds: 1_680,
      avgPaceSecondsPerKm: 336,
      avgHeartRate: 150,
    };
    expect(trainedMetrics(saved, run({ metrics: { distanceMeters: 6_000 } }))).toEqual({
      distanceMeters: 6_000,
      movingSeconds: 1_680,
      avgPaceSecondsPerKm: 280,
      avgHeartRate: 150,
    });
    expect(trainedMetrics(saved, run({ minutes: 30 }))).toMatchObject({
      movingSeconds: 1_800,
      avgPaceSecondsPerKm: 360,
    });
  });

  it('sem número novo, nada muda; só com a duração, não cria números', () => {
    const saved = { avgHeartRate: 140 };
    expect(trainedMetrics(saved, run())).toBe(saved);
    expect(trainedMetrics(null, run({ minutes: 40 }))).toBeNull();
  });

  it('ritmo impossível ou de outro esporte não é guardado', () => {
    const metrics = { distanceMeters: 30_000 };
    expect(trainedMetrics(null, run({ metrics, minutes: 10 }))).toEqual({
      distanceMeters: 30_000,
      movingSeconds: 600,
    });
    expect(
      trainedMetrics(null, { modality: 'EXTERNAL_SPORT', metrics, minutes: 60 }),
    ).not.toHaveProperty('avgPaceSecondsPerKm');
    expect(trainedMetrics({ avgPaceSecondsPerKm: 340 }, run({ metrics }))).toEqual({
      distanceMeters: 30_000,
      avgPaceSecondsPerKm: 340,
    });
  });

  it('print com distância bem diferente é outro treino do mesmo dia', () => {
    const saved = { distanceMeters: 5_000 };
    const print = (distanceMeters?: number) => ({ printed: true, metrics: { distanceMeters } });
    expect(isAnotherWorkout(saved, print(10_000))).toBe(true);
    expect(isAnotherWorkout(saved, print(5_200))).toBe(false);
    expect(isAnotherWorkout(saved, print())).toBe(false);
    expect(isAnotherWorkout(null, print(5_000))).toBe(false);
    expect(isAnotherWorkout(saved, { metrics: { distanceMeters: 10_000 } })).toBe(false);
  });

  it('o registro guarda se veio de texto ou de print', () => {
    expect(chatSource({})).toBe('WHATSAPP_TEXT');
    expect(chatSource({ printed: true })).toBe('WHATSAPP_SCREENSHOT');
    expect([chatSource({}), chatSource({ printed: true })].every(cameFromChat)).toBe(true);
    expect(cameFromChat('LINK')).toBe(false);
  });
});

describe('treino aberto e esquecido', () => {
  const work = (setsDone: number, ran = false) => ({
    setsDone,
    metrics: ran ? { distanceMeters: 5_000 } : null,
    minutes: null,
  });

  it('com todas as séries feitas, vale inteiro; com menos, vale em parte', () => {
    expect(forgottenStatus(work(7), { content: STRENGTH })).toBe('COMPLETED');
    expect(forgottenStatus(work(5), { content: STRENGTH })).toBe('PARTIAL');
  });

  it('com os números da corrida ou sem plano para comparar, vale inteiro', () => {
    expect(forgottenStatus(work(0, true), { content: RUN })).toBe('COMPLETED');
    expect(forgottenStatus(work(2, true), { content: STRENGTH })).toBe('COMPLETED');
    expect(forgottenStatus(work(3), null)).toBe('COMPLETED');
  });
});
