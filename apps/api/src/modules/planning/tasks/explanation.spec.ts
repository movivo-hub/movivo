import { describe, expect, it } from 'vitest';

import type { ValidationContext } from '../../../core/agents/agent-task';
import {
  explanationMessageTask,
  explanationMessageValidators,
  explanationTopicsTask,
  explanationTopicsValidators,
  type ExplanationMessageInput,
  type ExplanationMessageOutput,
  type ExplanationTopicsInput,
  type ExplanationTopicsOutput,
} from './explanation';

const ctx: ValidationContext = { state: {}, methodology: {} };

const topic = {
  domain: 'TRAINING' as const,
  concern: 'A aluna acredita que não pode treinar quadríceps por causa do joelho.',
  choice: 'O treino mantém cadeira extensora com amplitude sem dor e carga moderada.',
  query: 'exercício resistido na dor patelofemoral',
};

const training = { summary: 'Treino', sessions: [] };

async function topicViolations(input: ExplanationTopicsInput, output: ExplanationTopicsOutput) {
  const found = await Promise.all(explanationTopicsValidators.map((v) => v(input, output, ctx)));
  return found.flat();
}

async function messageViolations(input: ExplanationMessageInput, output: ExplanationMessageOutput) {
  const found = await Promise.all(explanationMessageValidators.map((v) => v(input, output, ctx)));
  return found.flat();
}

describe('coordination.find_explanations', () => {
  it('aceita nenhum ponto e um ponto da parte entregue', async () => {
    const input = { training, alreadyExplained: [] };
    expect(await topicViolations(input, { topics: [] })).toEqual([]);
    expect(await topicViolations(input, { topics: [topic] })).toEqual([]);
    expect(explanationTopicsTask.input.safeParse(input).success).toBe(true);
  });

  it('recusa ponto de uma parte que não foi entregue', async () => {
    const onlyTraining = await topicViolations(
      { training, alreadyExplained: [] },
      { topics: [{ ...topic, domain: 'NUTRITION' }] },
    );
    expect(onlyTraining[0]?.message).toContain('alimentação');
    const onlyNutrition = await topicViolations(
      {
        nutrition: {
          strategy: 'DEFICIT',
          summary: 'Dieta',
          trainingDay: { kcalMin: 1, kcalMax: 2, proteinG: 1, carbsG: 1 },
          restDay: { kcalMin: 1, kcalMax: 2, proteinG: 1, carbsG: 1 },
          meals: 4,
        },
        alreadyExplained: [],
      },
      { topics: [topic] },
    );
    expect(onlyNutrition[0]?.message).toContain('treino');
  });

  it('recusa o mesmo ponto repetido', async () => {
    const found = await topicViolations(
      { training, alreadyExplained: [] },
      { topics: [topic, { ...topic, concern: topic.concern.toUpperCase() }] },
    );
    expect(found).toEqual([{ path: 'topics', message: 'um ponto por dúvida: junte os repetidos' }]);
  });
});

describe('coordination.explain_protocol', () => {
  const input: ExplanationMessageInput = {
    firstName: 'Giovana',
    topics: [{ ...topic, evidence: [{ id: 'trecho-1', title: 'Consenso', text: 'texto' }] }],
  };
  const message =
    'Giovana, os estudos indicam o exercício bem dosado como a principal recomendação para dor no joelho como a sua. Por isso a cadeira extensora ficou, com carga moderada e amplitude sem dor.';

  it('aceita mensagem simples que cita os trechos recebidos', async () => {
    expect(await messageViolations(input, { message, sourceIds: ['trecho-1'] })).toEqual([]);
    expect(explanationMessageTask.input.safeParse(input).success).toBe(true);
  });

  it('recusa palavra proibida, linguagem interna, fonte inventada e travessão', async () => {
    const found = await messageViolations(input, {
      message: `${message} É um tratamento definido pela metodologia — siga.`,
      sourceIds: ['trecho-2'],
    });
    const messages = found.map((violation) => violation.message).join('\n');
    expect(messages).toContain('tratamento');
    expect(messages).toContain('metodologia');
    expect(messages).toContain('cite só ids');
    expect(messages).toContain('travessão');
  });
});
