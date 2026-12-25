import type { SessionContent } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import { displacedBy, forgottenStatus, pickPlanned, trainedLoad } from './workout-log';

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

describe('treino aberto e esquecido', () => {
  const work = (setsDone: number, hasMetrics = false) => ({ setsDone, hasMetrics, minutes: null });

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
