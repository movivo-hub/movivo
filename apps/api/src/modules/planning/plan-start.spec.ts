import { describe, expect, it } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { scheduledSessions } from '../../core/database/schema';
import { studentNow } from '../../core/time/student-clock';
import { planStartOn, trainedAround } from './plan-start';

const at = (utc: string) => studentNow(new Date(utc), 'America/Sao_Paulo');

describe('dia em que o treino começa', () => {
  it('o primeiro plano começa hoje só quando chega até o meio da tarde', () => {
    expect(planStartOn(at('2026-12-22T14:00:00Z'), false)).toBe('2026-12-22');
    expect(planStartOn(at('2026-12-22T18:00:00Z'), false)).toBe('2026-12-23');
    expect(planStartOn(at('2026-12-23T01:00:00Z'), false)).toBe('2026-12-23');
  });

  it('o plano que substitui outro começa no dia seguinte, a qualquer hora', () => {
    expect(planStartOn(at('2026-12-22T10:00:00Z'), true)).toBe('2026-12-23');
  });
});

describe('o que já foi treinado perto do início do plano', () => {
  const structure = {
    sessions: [
      {
        key: 'PERNA',
        title: 'Inferiores',
        priority: 'KEY',
        weeklyFrequency: 2,
        weekdays: ['MON', 'THU'],
        estimatedMinutes: 50,
        estimatedRpe: 8,
        content: { modality: 'STRENGTH', focus: 'Inferiores', exercises: [] },
      },
    ],
  };
  const row = (over: Record<string, unknown>) => ({
    on: '2026-12-22',
    status: 'DONE',
    key: 'PERNA',
    structure,
    ...over,
  });
  const read = async (rows: unknown[]) => {
    const { tx } = fakeTransaction([[scheduledSessions, rows]]);
    return trainedAround(tx, 'aluno', {
      weekStart: '2026-12-21',
      today: '2026-12-23',
      from: '2026-12-24',
    });
  };

  it('conta cada sessão feita uma vez, no dia em que aconteceu', async () => {
    const trained = await read([row({}), row({ on: '2026-12-21', status: 'PARTIAL' })]);
    expect(trained.map((o) => [o.fixedOn, o.done, o.strength])).toEqual([
      ['2026-12-22', true, true],
      ['2026-12-21', true, true],
    ]);
  });

  it('o treino de hoje do plano anterior continua valendo; o de ontem não feito não conta', async () => {
    const trained = await read([
      row({ on: '2026-12-23', status: 'PLANNED' }),
      row({ on: '2026-12-22', status: 'PLANNED' }),
      row({ on: '2026-12-25', status: 'PLANNED' }),
    ]);
    expect(trained.map((o) => o.fixedOn)).toEqual(['2026-12-23']);
  });

  it('sessão que não está mais na estrutura do plano é ignorada', async () => {
    expect(await read([row({ key: 'OUTRA' })])).toEqual([]);
  });
});
