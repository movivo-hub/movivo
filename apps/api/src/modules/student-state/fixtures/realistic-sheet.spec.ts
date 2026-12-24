import { describe, expect, it } from 'vitest';

import { turnsMessages } from '../../../core/agents/conversation-turns';
import { studentSheet } from '../../../core/agents/student-sheet';
import { studentNow } from '../../../core/time/student-clock';
import { REALISTIC_NOW, REALISTIC_TIMEZONE } from './realistic-conversation';
import { REALISTIC_STUDENTS, realisticSlices, realisticStateContext } from './realistic-state';

const PERSONAS = Object.keys(REALISTIC_STUDENTS) as (keyof typeof REALISTIC_STUDENTS)[];
const LATER_MS = 9 * 3_600_000;

describe('ficha do aluno com o estado realista', () => {
  it.each(PERSONAS)('%s: em texto é menor que o JSON de antes', (persona) => {
    const { conversation: _legacy, ...slices } = realisticSlices(persona);
    const { sheet, day } = studentSheet(slices, studentNow(REALISTIC_NOW, REALISTIC_TIMEZONE));

    expect(sheet.length + day.length).toBeLessThan(JSON.stringify(slices).length);
  });

  it.each(PERSONAS)('%s: horas depois, tudo antes do bloco do dia continua igual', (persona) => {
    const context = realisticStateContext(persona);
    const { conversation: _legacy, ...slices } = context.slices;
    const state = { ...context, slices };
    const later = {
      ...state,
      now: studentNow(new Date(REALISTIC_NOW.getTime() + LATER_MS), REALISTIC_TIMEZONE),
    };
    const input = { message: 'posso trocar o treino de hoje?' };

    const before = turnsMessages(state, input);
    const after = turnsMessages(later, input);

    expect(after.slice(0, -1)).toEqual(before.slice(0, -1));
    expect(after.at(-1)).not.toEqual(before.at(-1));
  });
});
