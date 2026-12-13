import { describe, expect, it } from 'vitest';

import type { ValidationContext } from '../../core/agents/agent-task';
import {
  articleSummaryTask,
  articleSummaryValidators,
  researchQueryTask,
  researchQueryValidators,
} from './research-tasks';

const ctx: ValidationContext = { state: {}, methodology: {} };

describe('research.search_terms', () => {
  const input = {
    query: 'dor patelofemoral',
    concern: 'Acha que não pode agachar',
    domain: 'TRAINING' as const,
  };

  it('aceita termos em inglês com operadores e recusa campos e acentos', async () => {
    const [validate] = researchQueryValidators;
    expect(
      await validate?.(input, { term: '"patellofemoral pain" AND (exercise OR squat)' }, ctx),
    ).toEqual([]);
    expect(await validate?.(input, { term: 'dor[ti] joelho' }, ctx)).toHaveLength(1);
    expect(researchQueryTask.input.safeParse(input).success).toBe(true);
  });
});

describe('research.summarize_article', () => {
  const abstract =
    'Exercise therapy reduced pain and improved function in adults with patellofemoral pain across the included trials. Hip and knee exercises were both effective.';
  const input = {
    concern: 'Acha que não pode agachar',
    query: 'dor patelofemoral',
    title: 'Exercise for patellofemoral pain',
    abstract,
    publicationType: 'Systematic Review',
    year: 2024,
  };
  const output = {
    relevant: true,
    title: 'Exercício na dor patelofemoral',
    summary:
      'Revisão sistemática com adultos com dor na frente do joelho. O exercício reduziu a dor e melhorou a função. A qualidade da evidência é moderada.',
    keyPoints: ['Exercício de quadril e joelho ajuda.'],
  };

  it('aceita resumo com palavras próprias', async () => {
    const [validate] = articleSummaryValidators;
    expect(await validate?.(input, output, ctx)).toEqual([]);
    expect(articleSummaryTask.input.safeParse(input).success).toBe(true);
  });

  it('recusa frase copiada do resumo original', async () => {
    const [validate] = articleSummaryValidators;
    const copied = {
      ...output,
      keyPoints: [
        'Exercise therapy reduced pain and improved function in adults with patellofemoral pain across the included trials.',
      ],
    };
    expect(await validate?.(input, copied, ctx)).toHaveLength(1);
  });
});
