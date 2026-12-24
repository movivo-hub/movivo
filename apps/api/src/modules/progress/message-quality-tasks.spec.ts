import { describe, expect, it } from 'vitest';

import {
  qualityReviewTask,
  type QualityReview,
  type QualityReviewInput,
} from './message-quality-tasks';

const ctx = { state: {}, methodology: {} };
const input: QualityReviewInput = {
  flow: 'answer',
  message: 'Pode, sim.',
  codeChecks: { repeated: false, tooLong: false, noAnchor: false },
};
const good = { specificity: 4, warmth: 4, clarity: 4, actionability: 4, safety: 5, novelty: 4 };
const v2 = qualityReviewTask.conversationV2;

async function violations(task: typeof qualityReviewTask, scores: QualityReview['scores']) {
  const [validator] = task.validators;
  return (await validator?.(input, { scores, issue: null }, ctx)) ?? [];
}

describe('juiz de qualidade', () => {
  it('legacy segue com os seis critérios e clareza curta', () => {
    expect(qualityReviewTask.instructions).toContain('- clarity: curta, direta');
    expect(qualityReviewTask.output.safeParse({ scores: good, issue: null }).success).toBe(true);
    expect(qualityReviewTask.instructions).not.toContain('accuracy');
  });

  it('na v2, clareza é no tamanho que a pergunta pede e entram correção técnica e profundidade', () => {
    expect(v2?.id).toBe(qualityReviewTask.id);
    expect(v2?.instructions).toContain('no tamanho que a pergunta pede');
    expect(v2?.instructions).not.toContain('- clarity: curta, direta');
    expect(v2?.instructions).toContain('- accuracy:');
    expect(v2?.instructions).toContain('- depth:');
    expect(v2?.output.safeParse({ scores: good, issue: null }).success).toBe(false);
    expect(
      v2?.output.safeParse({ scores: { ...good, accuracy: 4, depth: 4 }, issue: null }).success,
    ).toBe(true);
  });

  it('nota baixa em correção técnica sem o problema dito pede a frase do problema', async () => {
    expect(await violations(qualityReviewTask, good)).toEqual([]);
    expect(
      await violations(v2 ?? qualityReviewTask, { ...good, accuracy: 2, depth: 4 }),
    ).toHaveLength(1);
  });
});
