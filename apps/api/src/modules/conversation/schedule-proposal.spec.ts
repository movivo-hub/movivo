import { describe, expect, it } from 'vitest';

import { askedBefore, proposalAnswerOf, proposalQuestion } from './schedule-proposal';
import type { ScheduleRequestOutput } from './schedule-request-task';

const TODAY = '2026-12-21';
const input = {
  today: TODAY,
  planSessions: [{ key: 'A', title: 'Inferiores' }],
} as unknown as Parameters<typeof proposalQuestion>[1];
const decided = (extra: Partial<ScheduleRequestOutput>): ScheduleRequestOutput => ({
  decision: 'DECLINE',
  move: null,
  add: null,
  routine: null,
  reply: 'ok',
  rationale: 'porque sim',
  ...extra,
});
const routine = {
  weekdays: [],
  sessionMinutes: null,
  daysPerWeek: null,
  slot: null,
  addModality: null,
  removeModalities: [],
  goal: null,
  venues: [],
  training: null,
  instruction: 'instrução interna',
} satisfies NonNullable<ScheduleRequestOutput['routine']>;

describe('pergunta antes de mudar a agenda', () => {
  it.each([
    [
      decided({
        decision: 'MOVE_THIS_WEEK',
        move: { planSessionKey: 'A', fromDate: TODAY, toDate: '2026-12-24' },
      }),
      'Posso passar Inferiores de hoje para quinta?',
    ],
    [
      decided({ decision: 'ADD_THIS_WEEK', add: { planSessionKey: 'Z', date: '2026-12-22' } }),
      'Posso incluir o treino a mais nesta semana (amanhã)?',
    ],
    [
      decided({
        decision: 'CHANGE_ROUTINE',
        routine: { ...routine, weekdays: ['MON', 'FRI'], daysPerWeek: 2, sessionMinutes: 45 },
      }),
      'treinos segunda e sexta; 2 treinos por semana; até 45 min por treino.',
    ],
    [
      decided({
        decision: 'CHANGE_ROUTINE',
        routine: {
          ...routine,
          slot: 'MORNING',
          addModality: { modality: 'RUNNING', level: 'BEGINNER' },
          removeModalities: ['STRENGTH'],
        },
      }),
      'treinar de manhã; entra corrida; sai musculação.',
    ],
    [
      decided({
        decision: 'CHANGE_ROUTINE',
        routine: { ...routine, training: 'blocos de 3 semanas, um por ênfase. ' },
      }),
      'fica assim: blocos de 3 semanas, um por ênfase. Posso fazer?',
    ],
    [
      decided({
        decision: 'CHANGE_ROUTINE',
        routine: { ...routine, goal: 'FAT_LOSS', daysPerWeek: 4 },
      }),
      'seu plano fica assim: o objetivo principal passa a ser *Emagrecimento*; 4 treinos por semana.',
    ],
    [
      decided({
        decision: 'CHANGE_ROUTINE',
        routine: {
          ...routine,
          venues: [
            { modality: 'STRENGTH', venue: 'HOME' },
            { modality: 'RUNNING', venue: 'TRACK' },
          ],
        },
      }),
      'seu plano fica assim: musculação em casa e corrida na pista.',
    ],
  ])('conta o que muda, sem texto interno', (decision, expected) => {
    const question = proposalQuestion(decision, input);
    expect(question).toContain(expected);
    expect(question).toContain('Responda *sim* ou *não*.');
    expect(question).not.toContain('interna');
  });

  it('decisão que não muda nada não vira pergunta', () => {
    expect(proposalQuestion(decided({}), input)).toBeNull();
  });
});

describe('resposta à proposta', () => {
  it('só vale a mensagem que chegou depois da pergunta', () => {
    const proposal = { askedAt: 1_000 } as Parameters<typeof askedBefore>[0];
    expect(askedBefore(proposal, 999)).toBe(false);
    expect(askedBefore(proposal, 1_001)).toBe(true);
    expect(askedBefore(proposal)).toBe(true);
    expect(askedBefore({ ...proposal, askedAt: undefined }, 1_001)).toBe(false);
  });

  it.each([
    ['sim', 'YES'],
    ['pode sim, obrigado', 'YES'],
    ['não', 'NO'],
    ['pode ser domingo?', null],
    ['sim, mas só este mês', null],
    ['não, prefiro sexta', null],
    ['hum', null],
    ['sim e também queria saber como eu faço para melhorar o meu agachamento livre', null],
  ])('"%s" → %s', (text, expected) => {
    expect(proposalAnswerOf(text, TODAY)).toBe(expected);
  });
});
