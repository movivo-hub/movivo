import { describe, expect, it } from 'vitest';

import type { ValidationContext } from '../../core/agents/agent-task';
import type { EvalCase } from '../../core/agents/eval-case';
import {
  recipeAdaptCases,
  recipeAdaptChecks,
  recipeTask,
  recipeValidators,
  type RecipeInput,
  type RecipeOutput,
} from './recipe-task';

const ctx: ValidationContext = { state: {}, methodology: {} };

const input = (over: Partial<RecipeInput> = {}): RecipeInput => ({
  ...(recipeAdaptCases[0]?.input as RecipeInput),
  ...over,
});

const recipe = (over: Partial<NonNullable<RecipeOutput['recipe']>> = {}) => ({
  title: 'Escondidinho de cabotiá com patinho',
  servings: 2,
  minutes: 40,
  ingredients: [
    { label: 'patinho moído cozido', grams: 60, side: false },
    { label: 'abóbora cabotiá cozida', grams: 250, side: false },
    { label: 'azeite de oliva', grams: 5, side: false },
    { label: 'arroz branco cozido', grams: 60, side: true },
  ],
  seasonings: ['sal', 'alho', 'cebola'],
  steps: ['Cozinhe a abóbora e amasse com sal.', 'Refogue a carne e monte no refratário.'],
  ...over,
});

const output = (over: Partial<RecipeOutput> = {}): RecipeOutput => ({
  action: 'RECIPE',
  reply:
    'Dá para comer escondidinho no jantar! Troquei o acém por patinho e deixei o azeite na medida.',
  recipe: recipe(),
  ...over,
});

const run = async (i: RecipeInput, o: RecipeOutput) =>
  JSON.stringify((await Promise.all(recipeValidators.map((v) => v(i, o, ctx)))).flat());

describe('nutrition.recipe', () => {
  it('receita adaptada, com porção, temperos e passos sem grama, passa', async () => {
    expect(await run(input(), output())).toBe('[]');
  });

  it('pergunta só quando não dá para saber o prato, e sem receita', async () => {
    expect(
      await run(input(), { action: 'ASK', reply: 'Que prato você quer fazer?', recipe: null }),
    ).toBe('[]');
    const bad = await run(input(), { action: 'ASK', reply: 'Me diga o prato.', recipe: recipe() });
    expect(bad).toMatch(/fica nulo/);
    expect(bad).toMatch(/terminar em/);
  });

  it('RECIPE sem receita é recusado', async () => {
    expect(await run(input(), output({ recipe: null }))).toMatch(/precisa da receita/);
  });

  it('alimento repetido, prato só de acompanhamento e grama nos passos são recusados', async () => {
    const repeated = recipe({
      ingredients: [
        { label: 'Arroz branco cozido', grams: 60, side: true },
        { label: 'arroz branco cozido', grams: 30, side: true },
      ],
      steps: ['Coloque 200 g de carne na panela.', 'Leve ao forno por 15 minutos.'],
    });
    const result = await run(input(), output({ recipe: repeated }));
    expect(result).toMatch(/aparece uma vez só/);
    expect(result).toMatch(/ingredientes próprios/);
    expect(result).toMatch(/recipe\.steps\.0/);
    expect(result).not.toMatch(/recipe\.steps\.1/);
  });

  it('a mensagem não traz calorias nem números inventados', async () => {
    const result = await run(
      input(),
      output({ reply: 'Fica com umas 450 calorias e 37 coisas boas.' }),
    );
    expect(result).toMatch(/não escreva calorias/);
    expect(result).toMatch(/números fora dos dados.*37/);
  });

  it('pode citar as porções, o tempo e o que falta no dia', async () => {
    const result = await run(
      input(),
      output({ reply: 'Rende 2 porções em 40 minutos e ainda faltam 35 g de proteína hoje.' }),
    );
    expect(result).toBe('[]');
    const ask = await run(input(), {
      action: 'ASK',
      reply: 'Faltam 35 g de proteína hoje: que prato você quer?',
      recipe: null,
    });
    expect(ask).toBe('[]');
  });

  it('ingrediente da alergia registrada é recusado', async () => {
    const result = await run(
      input({ allergies: ['amendoim', ''] }),
      output({
        recipe: recipe({
          ingredients: [{ label: 'pasta de amendoim', grams: 15, side: false }],
        }),
      }),
    );
    expect(result).toMatch(/recipe\.ingredients\.0.*amendoim.*alergia/);
    expect(await run(input({ allergies: null }), output())).toBe('[]');
  });

  it('derivado do alérgeno é recusado no título, no tempero e nos passos', async () => {
    const dairy = output({
      recipe: recipe({
        title: 'Escondidinho gratinado com queijo',
        seasonings: ['manteiga'],
        steps: ['Refogue a carne.', 'Cubra com requeijão e leve ao forno.'],
      }),
    });
    const result = await run(input({ allergies: ['leite'] }), dairy);
    expect(result).toMatch(/recipe\.title/);
    expect(result).toMatch(/recipe\.seasonings\.0/);
    expect(result).toMatch(/recipe\.steps\.1/);

    const evalCase = recipeAdaptCases[1] as EvalCase;
    const check = recipeAdaptChecks.semAlergenoRegistrado;
    expect(recipeTask.input.safeParse(evalCase.input).success).toBe(true);
    expect(check?.(dairy, evalCase).detail).toMatch(/queijo/);
    expect(check?.(output(), evalCase)).toEqual({ pass: true, detail: '' });
  });

  it('linguagem proibida, linguagem interna e tabela são recusadas na mensagem e nos passos', async () => {
    const result = await run(
      input(),
      output({
        reply: 'Resultado garantido: ajustei pelo sistema.',
        recipe: recipe({ steps: ['Monte o prato como tratamento.', 'Confira na tabela.'] }),
      }),
    );
    expect(result).toMatch(/"path":"reply","message":"texto para o aluno não pode conter/);
    expect(result).toMatch(/linguagem interna/);
    expect(result).toMatch(/"path":"recipe\.steps\.0"/);
    expect(result).toMatch(/"path":"recipe\.steps\.1","message":"não fale de tabela/);
  });

  it('o pedido de receita mira a refeição do plano, não a receita genérica', () => {
    expect(recipeTask.instructions).toMatch(/Nunca entregue a receita tradicional genérica/);
    expect(recipeTask.instructions).toMatch(/meal\.target/);
    expect(recipeTask.instructions).toMatch(/previousIssue/);
    expect(recipeTask.input.safeParse(input()).success).toBe(true);
  });

  it('o caso do escondidinho (achado de 2026-12-15) cobre prato, azeite e queijo', () => {
    const [regression] = recipeAdaptCases;
    const evalCase = regression as EvalCase;
    expect(evalCase.taskId).toBe(recipeTask.id);
    const good = recipeAdaptChecks;
    expect(good.mantemOPrato?.(output(), evalCase).pass).toBe(true);
    expect(good.gorduraDePreparoContada?.(output(), evalCase).pass).toBe(true);
    expect(good.queijoContado?.(output(), evalCase)).toEqual({ pass: true, detail: 'sem queijo' });

    const generic = output({
      recipe: recipe({
        ingredients: [
          { label: 'carne moída', grams: 100, side: false },
          { label: 'abóbora cabotiá cozida', grams: 150, side: false },
          { label: 'azeite de oliva', grams: 13, side: false },
          { label: 'queijo muçarela', grams: 40, side: false },
        ],
      }),
    });
    expect(good.gorduraDePreparoContada?.(generic, evalCase).pass).toBe(false);
    expect(good.queijoContado?.(generic, evalCase)).toEqual({
      pass: false,
      detail: 'queijo muçarela 40 g',
    });

    const empty = output({ recipe: null });
    expect(good.mantemOPrato?.(empty, evalCase)).toEqual({
      pass: false,
      detail: 'sem ingredientes',
    });
    expect(good.gorduraDePreparoContada?.(empty, evalCase)).toEqual({
      pass: false,
      detail: 'sem gordura',
    });
  });
});
