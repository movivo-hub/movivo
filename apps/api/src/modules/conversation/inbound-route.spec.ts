import { describe, expect, it } from 'vitest';

import { WHATSAPP_BUBBLE_SEPARATOR } from '@movivo/shared';

import {
  FAILED,
  INTENT_CLASS,
  joinBubbles,
  multiTopicFacts,
  needsVoice,
  planRoute,
  strongestStatus,
  type ItemOutcome,
} from './inbound-route';
import type { RouteItem } from './route-task';
import { INTENTS } from './tasks';

const item = (
  intent: RouteItem['intent'],
  text: string = intent,
  question?: string,
): RouteItem => ({
  intent,
  text,
  ...(question ? { question } : {}),
});

describe('planRoute', () => {
  it('toda intenção tem classe fixa no código', () => {
    expect(Object.keys(INTENT_CLASS).sort()).toEqual([...INTENTS].sort());
  });

  it('registros rodam todos, um fluxo só, o resto adiado, perguntas para a voz e cortesia descartada', () => {
    const plan = planRoute([
      item('GREETING'),
      item('WATER_LOG'),
      item('EXERCISE_SWAP'),
      item('LINK_REQUEST'),
      item('SESSION_MOVE'),
      item('NUTRITION_QUESTION'),
      item('FOOD_LOG'),
    ]);

    expect(plan.records.map((i) => i.intent)).toEqual(['WATER_LOG', 'FOOD_LOG']);
    expect(plan.link).toBe(true);
    expect(plan.flow?.intent).toBe('EXERCISE_SWAP');
    expect(plan.deferred.map((i) => i.intent)).toEqual(['SESSION_MOVE']);
    expect(plan.questions.map((i) => i.intent)).toEqual(['NUTRITION_QUESTION']);
    expect(plan.dropped).toEqual(['GREETING']);
  });
});

describe('strongestStatus', () => {
  it('escalado vence pergunta, que vence execução, que vence informe, que vence resposta', () => {
    expect(strongestStatus(['ANSWERED', 'INFORMED', 'ESCALATED', 'ASKED'])).toBe('ESCALATED');
    expect(strongestStatus(['ANSWERED', 'EXECUTED', 'ASKED'])).toBe('ASKED');
    expect(strongestStatus(['INFORMED', FAILED])).toBe('INFORMED');
    expect(strongestStatus([FAILED])).toBe('ANSWERED');
  });
});

describe('voz e fatos', () => {
  const water: ItemOutcome = {
    item: item('WATER_LOG', 'bebi 500 ml'),
    reply: '500 ml anotados',
    status: 'INFORMED',
  };
  const food: ItemOutcome = {
    item: item('FOOD_LOG', 'comi uma maçã'),
    reply: null,
    status: FAILED,
  };

  it('só registros que deram certo dispensam a voz', () => {
    expect(needsVoice(planRoute([item('WATER_LOG'), item('LINK_REQUEST')]), [water])).toBe(false);
    expect(needsVoice(planRoute([item('WATER_LOG')]), [water, food])).toBe(true);
    expect(needsVoice(planRoute([item('MOTIVATION')]), [])).toBe(true);
    expect(needsVoice(planRoute([item('SESSION_MOVE'), item('EXERCISE_SWAP')]), [])).toBe(true);
    expect(needsVoice(planRoute([item('EXERCISE_SWAP')]), [])).toBe(true);
  });

  it('fatos numerados: feito, enviado, pergunta reescrita, adiado, falha e link', () => {
    const plan = planRoute([
      item('WATER_LOG'),
      item('FOOD_LOG'),
      item('RECIPE_REQUEST'),
      item('LINK_REQUEST'),
    ]);
    plan.questions.push(
      item('NUTRITION_QUESTION', 'e o pós?', 'Quanto de proteína no pós-treino?'),
    );
    plan.questions.push(item('MOTIVATION', 'to sem vontade'));
    plan.deferred.push(item('SESSION_MOVE', 'passa o de hoje pra sexta'));
    const flow: ItemOutcome = {
      item: item('RECIPE_REQUEST'),
      reply: 'receita',
      status: 'ANSWERED',
    };

    expect(multiTopicFacts(plan, [water, food], flow)).toEqual({
      action1: '500 ml anotados',
      failed1: 'comi uma maçã',
      sent1: 'receita',
      question1: 'Quanto de proteína no pós-treino?',
      question2: 'to sem vontade',
      deferred1: 'passa o de hoje pra sexta',
      link: true,
    });
  });

  it('fluxo que falhou não vira enviado, e sem nada não há fatos', () => {
    const flow: ItemOutcome = { item: item('SESSION_MOVE', 'mover'), reply: null, status: FAILED };
    expect(multiTopicFacts(planRoute([]), [], flow)).toEqual({ failed1: 'mover' });
    expect(multiTopicFacts(planRoute([]), [], null)).toEqual({});
  });

  it('balões juntam só o que existe', () => {
    expect(joinBubbles(['a', null, undefined, '', 'b'])).toBe(`a${WHATSAPP_BUBBLE_SEPARATOR}b`);
    expect(joinBubbles([null])).toBeNull();
  });
});
