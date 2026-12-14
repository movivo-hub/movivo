import { describe, expect, it } from 'vitest';

import { ASK_START_DAY_MESSAGE, slotPreferenceMessage, startDateMessage } from './messages';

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
