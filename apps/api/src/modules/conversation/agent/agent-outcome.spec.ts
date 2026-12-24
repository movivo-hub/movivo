import { describe, expect, it } from 'vitest';

import {
  agentStatusOf,
  canRetryWithRoutes,
  heldSignals,
  ROUTES_RETRY_LIMIT_MS,
  withoutQuestions,
} from './agent-outcome';

const effects = (
  writesAttempted: number,
  writesCompleted = writesAttempted,
  marks: { asked?: boolean; forwarded?: boolean } = {},
) => ({
  writesAttempted,
  writesCompleted,
  asked: false,
  answered: false,
  forwarded: false,
  literals: [],
  confirmations: [],
  settled: [],
  unsettled: [],
  ...marks,
});

describe('desfecho do agente', () => {
  it('volta para as rotas só sem escrita e com tempo', () => {
    expect(canRetryWithRoutes(effects(0), 1_000)).toBe(true);
    expect(canRetryWithRoutes(effects(1, 0), 1_000)).toBe(false);
    expect(canRetryWithRoutes(effects(0), ROUTES_RETRY_LIMIT_MS)).toBe(false);
  });

  it('assunto sensível num registro puro não segura a resposta', () => {
    const meal = { intent: 'FOOD_LOG', text: 'comi e tomei meu remédio' } as const;
    const question = { intent: 'HEALTH_QUESTION', text: 'posso tomar?' } as const;
    expect(heldSignals([meal], ['remédio'])).toEqual([]);
    expect(heldSignals([meal, question], ['remédio'])).toEqual(['remédio']);
  });

  it('o status diz se perguntou, se passou para a equipe, se fez ou se só respondeu', () => {
    expect(agentStatusOf(effects(1, 1, { asked: true, forwarded: true }))).toBe('ASKED');
    expect(agentStatusOf(effects(1, 0, { forwarded: true }))).toBe('ESCALATED');
    expect(agentStatusOf(effects(1))).toBe('EXECUTED');
    expect(agentStatusOf(effects(0))).toBe('ANSWERED');
  });
});

describe('uma pergunta por mensagem', () => {
  it('tira a pergunta e mantém o resto', () => {
    expect(
      withoutQuestions(
        'Boa, vou te ajudar.\n\nEm que horário ele entra?\n\nPerto do treino, leve.',
      ),
    ).toBe('Boa, vou te ajudar.\n\nPerto do treino, leve.');
    expect(withoutQuestions('Que horas?')).toBe('');
    expect(withoutQuestions('Está logo abaixo.')).toBe('Está logo abaixo.');
  });
});
