import { describe, expect, it } from 'vitest';

import { CHAT_REASONING_LIMITS } from '../../core/ai/reasoning';
import { agentTaskFor } from './agent/agent-chat-task';
import { lightTalkOf, modelPolicyFor, withPolicy, type PolicyRequest } from './model-policy';

const choose = (extra: Partial<PolicyRequest>) =>
  modelPolicyFor({
    difficulty: 'low',
    topics: ['GENERAL'],
    light: null,
    sensitive: false,
    ...extra,
  });

describe('modelo escolhido pela dificuldade', () => {
  it.each<[string, Partial<PolicyRequest>, object]>([
    [
      'registro puro vai para o modelo rápido, sem raciocínio',
      { difficulty: 'none', light: 'registro' },
      { tier: 'FAST', effort: null, reason: 'registro:none' },
    ],
    [
      'cumprimento também',
      { difficulty: 'none', light: 'saudacao' },
      { tier: 'FAST', effort: null, reason: 'saudacao:none' },
    ],
    [
      'registro com assunto sensível não vai para o modelo rápido',
      { difficulty: 'none', light: 'registro', sensitive: true },
      { tier: 'STANDARD', effort: 'medium', reason: 'cuidado:medium' },
    ],
    [
      'registro que a triagem achou difícil não vai para o modelo rápido',
      { difficulty: 'low', light: 'registro' },
      { tier: 'STANDARD', effort: 'low', reason: 'simples:low' },
    ],
    [
      'pergunta simples pensa pouco',
      { topics: ['MOTIVATION'] },
      { tier: 'STANDARD', effort: 'low', reason: 'simples:low' },
    ],
    [
      'dúvida técnica comum pensa pouco, para responder rápido',
      { topics: ['TRAINING'] },
      { tier: 'STANDARD', effort: 'low', reason: 'tecnica:low' },
    ],
    [
      'dúvida técnica com sinal sensível pensa com mais cuidado',
      { topics: ['NUTRITION'], sensitive: true },
      { tier: 'STANDARD', effort: 'medium', reason: 'cuidado:medium' },
    ],
    [
      'dor pensa no padrão mesmo com a triagem dizendo que é nada',
      { difficulty: 'none', topics: ['RECOVERY'] },
      { tier: 'STANDARD', effort: 'medium', reason: 'cuidado:medium' },
    ],
    [
      'análise do plano pensa mais',
      { difficulty: 'high', topics: ['TRAINING'] },
      { tier: 'STANDARD', effort: 'high', reason: 'analise:high' },
    ],
    [
      'análise que cruza dois domínios técnicos sobe de nível',
      { difficulty: 'high', topics: ['TRAINING', 'NUTRITION'] },
      { tier: 'REASONING', effort: 'high', reason: 'dificil:high' },
    ],
  ])('%s', (_title, request, expected) => {
    expect(choose(request)).toMatchObject(expected);
  });

  it('saúde básica pensa no padrão, e quem pensa mais ganha mais prazo', () => {
    expect(choose({ topics: ['HEALTH'] })).toMatchObject({ effort: 'medium', deadlineMs: 60_000 });
    expect(choose({}).deadlineMs).toBe(40_000);
    expect(choose({ difficulty: 'high' }).deadlineMs).toBe(90_000);
  });

  it('só registro e cortesia são conversa leve', () => {
    expect(lightTalkOf([{ intent: 'WATER_LOG', text: 'bebi' }])).toBe('registro');
    expect(
      lightTalkOf([
        { intent: 'WATER_LOG', text: 'bebi' },
        { intent: 'SESSION_MOVE', text: 'passa para sexta' },
      ]),
    ).toBeNull();
  });

  it('aplica o nível e o esforço sem mudar o texto da tarefa', () => {
    const task = agentTaskFor({ topic: 'TRAINING', message: 'series' });
    const light = withPolicy(task, { tier: 'FAST', effort: null });
    expect(light).toMatchObject({ tier: 'FAST', promptVersion: task.promptVersion });
    expect(light.reasoningEffort).toBeUndefined();
    expect(light.reasoningLimits).toBeUndefined();
    const deep = withPolicy(task, { tier: 'REASONING', effort: 'high' });
    expect(deep).toMatchObject({
      tier: 'REASONING',
      reasoningEffort: 'high',
      reasoningLimits: CHAT_REASONING_LIMITS,
      instructions: task.instructions,
    });
  });
});
