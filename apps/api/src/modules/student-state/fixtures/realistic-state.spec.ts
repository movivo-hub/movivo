import {
  constraintSchema,
  declaredGoalSchema,
  goalStrategySchema,
  healthRecordPayloadSchema,
  personaOf,
  preferenceSchema,
  type PersonaKey,
} from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import { scrubContacts, scrubStructured } from '../../../core/ai/pii-scrubber';
import { withoutEmDash } from '../../../core/text/punctuation';
import { weekdayOf } from '../../../core/time/student-clock';
import { localDateOf } from '../follow-up-start';
import {
  REALISTIC_LOCAL_TODAY,
  REALISTIC_NOW,
  REALISTIC_TIMEZONE,
  realisticConversation,
} from './realistic-conversation';
import { REALISTIC_STUDENTS, realisticSlices, realisticStateContext } from './realistic-state';

const PERSONAS: readonly PersonaKey[] = ['PERSONA_FEMALE', 'PERSONA_MALE'];
const CONVERSATION_TURNS = 20;
const READER_TURN_CHARS = 500;
const MINUTE_MS = 60_000;

describe('estado realista do aluno', () => {
  it.each(PERSONAS)('monta o contexto com todas as fatias na persona %s', (persona) => {
    const context = realisticStateContext(persona);

    expect(Object.keys(context.slices)).toHaveLength(21);
    expect(context.version).toBeGreaterThan(0);
  });

  it.each(PERSONAS)('detalha as sessões que não são de força na persona %s', (persona) => {
    const sessions = realisticSlices(persona).training.activePlan.sessions;

    for (const session of sessions.filter((s) => s.modality !== 'STRENGTH')) {
      expect('details' in session ? session.details?.length : 0).toBeGreaterThan(1);
    }
  });

  it.each(PERSONAS)(
    'o hoje da nutrição bate com o último dia registrado na persona %s',
    (persona) => {
      const { today, last7Days } = realisticSlices(persona).nutrition;
      const lastDay = last7Days.at(-1);

      expect(today.date).toBe(REALISTIC_LOCAL_TODAY);
      expect(lastDay).toEqual({
        day: today.date,
        energyKcal: today.consumed.energyKcal,
        proteinG: today.consumed.proteinG,
        meals: today.meals.length,
      });
    },
  );

  it.each(PERSONAS)('traz o agora local e o dia da semana da agenda na persona %s', (persona) => {
    const context = realisticStateContext(persona);

    expect(context.now).toMatchObject({ data: REALISTIC_LOCAL_TODAY, diaDaSemana: 'quarta-feira' });
    for (const item of realisticSlices(persona).training.next7Days) {
      expect(item.weekday).toBe(weekdayOf(item.scheduledOn));
    }
  });

  it.each(PERSONAS)('segue os schemas reais na persona %s', (persona) => {
    const slices = realisticSlices(persona);

    for (const constraint of [...slices.availability, ...slices.restrictions]) {
      expect(constraintSchema.safeParse(constraint).success).toBe(true);
    }
    for (const preference of slices.preferences) {
      expect(preferenceSchema.safeParse(preference).success).toBe(true);
    }
    for (const { kind: _kind, ...payload } of slices.safety.healthRecords) {
      expect(healthRecordPayloadSchema.safeParse(payload).success).toBe(true);
    }
    expect(declaredGoalSchema.safeParse(slices.goals.declared).success).toBe(true);
    expect(goalStrategySchema.safeParse(slices.goals.strategy).success).toBe(true);
  });

  it('diferencia aluna e aluno pelo sexo que define a persona', () => {
    const female = realisticSlices('PERSONA_FEMALE');
    const male = realisticSlices('PERSONA_MALE');

    expect(personaOf(female.identity.biologicalSex)).toBe('PERSONA_FEMALE');
    expect(personaOf(male.identity.biologicalSex)).toBe('PERSONA_MALE');
    expect(female.cycle).not.toBeNull();
    expect(male.cycle).toBeNull();
  });

  it('traz a lesão no menisco no registro de saúde e na memória', () => {
    const slices = realisticSlices('PERSONA_FEMALE');

    expect(slices.safety.healthRecords.map((record) => record.summary)).toContain(
      'Lesão no menisco do joelho direito em 2023, já liberado pelo ortopedista',
    );
    expect(slices.memory.items.some((item) => item.text.includes('lesão no menisco'))).toBe(true);
  });

  it.each([
    ['PERSONA_FEMALE', 'Leite'],
    ['PERSONA_MALE', 'Branco'],
  ] as const)(
    'usa na persona %s um sobrenome que também é alimento do cardápio',
    (persona, surname) => {
      const slices = realisticSlices(persona);
      const foodNames = slices.nutrition.activePlan.meals.flatMap((meal) =>
        meal.options.flatMap((option) => option.items.map((item) => item.name.toLowerCase())),
      );

      expect(REALISTIC_STUDENTS[persona].identity.fullName).toContain(surname);
      expect(foodNames.some((name) => name.includes(surname.toLowerCase()))).toBe(true);
    },
  );

  it('tem conversa de 20 turnos alternados com respostas longas da treinadora', () => {
    const turns = realisticConversation('Ana Paula');
    const longCoachTurns = turns.filter(
      (turn) => turn.from === 'coach' && turn.text.length > READER_TURN_CHARS,
    );

    expect(turns).toHaveLength(CONVERSATION_TURNS);
    expect(
      turns.every((turn, index) => turn.from === (index % 2 === 0 ? 'student' : 'coach')),
    ).toBe(true);
    expect(longCoachTurns.length).toBeGreaterThanOrEqual(3);
  });

  it('calcula há quantos minutos foi cada turno a partir do agora da fixture', () => {
    const turns = realisticConversation('Ana Paula');

    for (const turn of turns) {
      const elapsed = Math.round((REALISTIC_NOW.getTime() - Date.parse(turn.at)) / MINUTE_MS);
      expect(turn.agoMinutes).toBe(elapsed);
    }
    expect(turns.at(-1)?.agoMinutes).toBe(9);
  });

  it('cai no fim da noite de Brasília, quando o dia em UTC já virou', () => {
    expect(localDateOf(REALISTIC_NOW, REALISTIC_TIMEZONE)).toBe(REALISTIC_LOCAL_TODAY);
    expect(REALISTIC_NOW.toISOString().slice(0, 10)).not.toBe(REALISTIC_LOCAL_TODAY);
  });

  it.each(PERSONAS)('não tem travessão em nenhum texto na persona %s', (persona) => {
    const text = JSON.stringify(realisticSlices(persona));

    expect(withoutEmDash(text)).toBe(text);
  });

  it.each(PERSONAS)(
    'passa pelo filtro de identidade e pelo gateway sem perder nada na persona %s',
    (persona) => {
      const slices = realisticSlices(persona);
      const filtered = scrubStructured(slices, REALISTIC_STUDENTS[persona].identity);
      const sent = scrubContacts(JSON.stringify(filtered));

      expect(filtered).toEqual(slices);
      expect(JSON.parse(sent)).toEqual(JSON.parse(JSON.stringify(slices)));
    },
  );
});
