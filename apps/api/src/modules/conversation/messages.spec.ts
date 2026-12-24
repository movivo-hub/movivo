import { describe, expect, it } from 'vitest';

import {
  ASK_START_DAY_MESSAGE,
  chatReplySource,
  ESCALATED_MESSAGE,
  FALLBACK_MESSAGE,
  FORBIDDEN_TOPIC_MESSAGE,
  slotPreferenceMessage,
  startDateMessage,
  swapScopeQuestion,
  swapTodayMessage,
  TECHNICAL_HOLD_MESSAGE,
} from './messages';

describe('mensagens de início e período', () => {
  it('confirma o dia de início sem mexer no calendário', () => {
    expect(startDateMessage('segunda')).toBe(
      'Combinado, a gente começa segunda. Até lá não vou te cobrar treino, e o seu calendário continua como está. Se quiser mudar algum treino de dia, é só me dizer.',
    );
    expect(ASK_START_DAY_MESSAGE).toMatch(/em que dia você vai começar/);
  });

  it('registra o período preferido sem refazer o protocolo', () => {
    expect(slotPreferenceMessage('à noite')).toMatch(/^Anotado: você prefere treinar à noite\./);
  });
});

describe('origem da resposta do chat', () => {
  it.each([
    [ESCALATED_MESSAGE, 'FIXED_ESCALATED'],
    [TECHNICAL_HOLD_MESSAGE, 'FIXED_TECHNICAL'],
    [FALLBACK_MESSAGE, 'FIXED_FALLBACK'],
    [FORBIDDEN_TOPIC_MESSAGE, 'FIXED_FORBIDDEN_TOPIC'],
    [`Anotei a água.\n---\n${ESCALATED_MESSAGE}`, 'FIXED_ESCALATED'],
    ['Pode treinar hoje, sim.', 'CHAT_REPLY'],
  ])('%s vira %s', (reply, source) => {
    expect(chatReplySource(reply)).toBe(source);
  });
});

describe('alcance da troca de exercício', () => {
  it('fala do próximo treino, que nem sempre é hoje', () => {
    const texts = [
      swapScopeQuestion('Supino Reto', 'Supino com Halteres'),
      swapTodayMessage('Supino Reto', 'Supino com Halteres', 'Poupa o ombro.'),
    ];
    for (const text of texts) {
      expect(text).toContain('próximo treino');
      expect(text).not.toContain('hoje');
    }
  });
});
