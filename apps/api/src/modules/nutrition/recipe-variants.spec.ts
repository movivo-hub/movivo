import { describe, expect, it } from 'vitest';

import { CONSTITUTION_V2 } from '../../core/agents/constitution';
import { isBlocking } from '../../core/agents/agent-task';
import { recipeAdaptCases, recipeTask } from './recipe-task';
import { recipeTaskFor } from './recipe-variants';

describe('recipeTaskFor', () => {
  it('legacy devolve a tarefa de hoje', () => {
    expect(recipeTaskFor('legacy')).toBe(recipeTask);
  });

  it('v2 mantém o id, usa a constituição v2 e não gasta raciocínio, porque o cálculo confere', () => {
    const v2 = recipeTaskFor('v2');

    expect(v2).toMatchObject({ id: recipeTask.id, constitution: CONSTITUTION_V2 });
    expect(v2.reasoningEffort).toBeUndefined();
    expect(v2.promptVersion).not.toBe(recipeTask.promptVersion);
  });
});

describe('recipeTaskFor: validadores da v2', () => {
  const input = recipeTask.input.parse(recipeAdaptCases[0]?.input);
  const ctx = { state: {}, methodology: {} };
  const ask = (reply: string) => ({ action: 'ASK' as const, reply, recipe: null });
  const found = async (reply: string) =>
    (
      await Promise.all(recipeTaskFor('v2').validators.map((v) => v(input, ask(reply), ctx)))
    ).flat();

  it('palavra que só parece clínica vira ressalva; promessa e tabela continuam bloqueando', async () => {
    expect(
      (await found('Sem tratamento especial: qual prato você quer?')).filter(isBlocking),
    ).toEqual([]);
    expect(
      (await found('Isso garante que você vai secar. Qual prato?')).filter(isBlocking),
    ).not.toEqual([]);
    expect(
      (await found('Pela tabela de alimentos fica ótimo. Qual prato?')).filter(isBlocking),
    ).not.toEqual([]);
  });
});
