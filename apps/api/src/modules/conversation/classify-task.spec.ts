import { describe, expect, it } from 'vitest';

import { classifyCases, classifyTask } from './tasks';

describe('conversation.classify_inbound · data de início e conversa de alimentação', () => {
  it('não existe mais aviso de horário de refeição: os lembretes não esperam a refeição', () => {
    expect(classifyTask.instructions).not.toMatch(/MEAL_TIMING/);
    expect(
      classifyTask.output.safeParse({
        intent: 'MEAL_TIMING',
        availableWeekdays: null,
        scope: 'UNSPECIFIED',
        minutesAvailable: null,
        exerciseMention: null,
        swapReason: null,
        confidence: 'HIGH',
      }).success,
    ).toBe(false);
  });

  it('as instruções separam data de início, pergunta sobre comida e resposta citada', () => {
    expect(classifyTask.instructions).toMatch(/START_DATE: conta QUANDO vai começar/);
    expect(classifyTask.instructions).toMatch(
      /Pergunta sobre um alimento ou uma refeição NUNCA é FOOD_LOG/,
    );
    expect(classifyTask.instructions).toMatch(
      /vou almoçar só lá pelas 17h"\), também é NUTRITION_QUESTION/,
    );
    expect(classifyTask.instructions).toMatch(/conversation\.replyingTo/);
    expect(classifyCases.map((c) => c.id)).toEqual(
      expect.arrayContaining([
        'data-de-inicio',
        'refeicao-em-outro-horario',
        'pergunta-sobre-prato-nao-e-registro',
        'posso-comer-nao-e-registro',
      ]),
    );
  });
});
