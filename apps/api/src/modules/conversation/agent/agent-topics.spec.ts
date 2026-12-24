import { describe, expect, it } from 'vitest';

import type { RouteItem } from '../route-task';
import { agentTopicsOf, questionsOf } from './agent-topics';

const item = (intent: RouteItem['intent'], question?: string): RouteItem => ({
  intent,
  text: 'x',
  ...(question ? { question } : {}),
});

describe('assunto da mensagem para o agente', () => {
  it('a dúvida vem antes do pedido', () => {
    expect(agentTopicsOf([item('EXERCISE_SWAP'), item('NUTRITION_QUESTION')])).toEqual({
      topic: 'NUTRITION',
      alsoTopic: 'TRAINING',
    });
  });

  it('registro puro fica no assunto geral, e assunto repetido aparece uma vez', () => {
    expect(agentTopicsOf([item('WATER_LOG')])).toEqual({ topic: 'GENERAL' });
    expect(agentTopicsOf([item('TRAINING_QUESTION'), item('SESSION_MOVE')])).toEqual({
      topic: 'TRAINING',
    });
  });

  it('as perguntas são as que a triagem reescreveu', () => {
    expect(questionsOf([item('WATER_LOG'), item('TRAINING_QUESTION', 'Quantas séries?')])).toEqual([
      'Quantas séries?',
    ]);
  });
});
