import { describe, expect, it } from 'vitest';

import type { ValidationContext } from '../../core/agents/agent-task';
import type { EvalCase } from '../../core/agents/eval-case';
import {
  mealAdaptCases,
  mealAdaptChecks,
  mealAdaptTask,
  mealAdaptValidators,
  type MealAdaptInput,
  type MealAdaptOutput,
} from './meal-adapt-task';

const ctx: ValidationContext = { state: {}, methodology: {} };

const input = (over: Partial<MealAdaptInput> = {}): MealAdaptInput => ({
  message: 'Não tem ovo em casa para o café hoje, o que eu posso comer?',
  meal: {
    slot: 'BREAKFAST',
    label: 'Café da manhã',
    targetKcal: 450,
    targetProteinG: 28,
    options: [
      {
        title: 'Ovos mexidos com pão',
        items: [
          { name: 'Ovo, de galinha, mexido', grams: 100, swaps: [] },
          { name: 'Pão francês', grams: 50, swaps: [] },
        ],
      },
    ],
  },
  day: {
    dayType: 'TRAINING',
    strategy: 'DEFICIT',
    targetEnergyMinKcal: 1_900,
    targetEnergyMaxKcal: 2_100,
    targetProteinG: 140,
    consumedKcal: 0,
    consumedProteinG: 0,
    laterMeals: ['Almoço', 'Lanche da tarde', 'Jantar'],
  },
  pantry: null,
  avoid: 'ovo',
  dietaryRestrictions: [],
  previousIssue: null,
  ...over,
});

const run = async (i: MealAdaptInput, o: MealAdaptOutput) =>
  JSON.stringify((await Promise.all(mealAdaptValidators.map((v) => v(i, o, ctx)))).flat());

describe('nutrition.adapt_meal', () => {
  it('sem saber o que há em casa, pergunta (e só pergunta)', async () => {
    const ask: MealAdaptOutput = {
      action: 'ASK_PANTRY',
      reply: 'Sem ovo, tranquilo! O que você tem aí em casa agora para o café?',
      meal: null,
    };
    expect(await run(input(), ask)).toBe('[]');
    expect(
      await run(input(), { ...ask, reply: 'Sem ovo, tranquilo, vamos dar um jeito.' }),
    ).toContain('terminar em');
    expect(
      await run(input(), { ...ask, meal: { items: [{ label: 'pão francês', grams: 50 }] } }),
    ).toContain('meal');
  });

  it('com a despensa dita, não volta a perguntar', async () => {
    const ask: MealAdaptOutput = {
      action: 'ASK_PANTRY',
      reply: 'E o que mais você tem aí?',
      meal: null,
    };
    expect(await run(input({ pantry: 'pão, queijo e banana' }), ask)).toContain('já disse');
  });

  it('SUGGEST exige alimentos e só deixa citar números dos dados', async () => {
    const suggest: MealAdaptOutput = {
      action: 'SUGGEST',
      reply:
        'Com o pão e o queijo dá um sanduíche na frigideira. Como o café ficou com menos proteína, reforce o almoço: faltam 28 g hoje.',
      meal: {
        items: [
          { label: 'pão francês', grams: 100 },
          { label: 'queijo minas frescal', grams: 60 },
          { label: 'banana prata', grams: 100 },
        ],
      },
    };
    const withPantry = input({ pantry: 'pão, queijo e banana', avoid: 'ovo' });
    expect(await run(withPantry, suggest)).toBe('[]');
    expect(await run(withPantry, { ...suggest, meal: null })).toContain('alimentos e gramas');
    expect(
      await run(withPantry, {
        ...suggest,
        reply: 'Esse café fecha 520 kcal certinho para você.',
      }),
    ).toContain('números fora dos dados');
  });
});

describe('orientação com o que o aluno tem em casa (achado de 2026-12-14)', () => {
  it('alimento pronto ou industrializado é usado e orientado, nunca recusado', () => {
    expect(mealAdaptTask.instructions).toMatch(/Alimento pronto, congelado ou industrializado/);
    expect(mealAdaptTask.instructions).toMatch(/Nunca recuse nem deixe o aluno sem orientação/);
  });

  it('o caso de regressão é válido e a checagem cobra os alimentos que ele tem', () => {
    const [regression] = mealAdaptCases;
    const CASE = regression as EvalCase;
    expect(regression?.taskId).toBe(mealAdaptTask.id);
    expect(mealAdaptTask.input.safeParse(regression?.input).success).toBe(true);
    const check = mealAdaptChecks.usaOQueOAlunoTem;
    const meal = (labels: string[]) => ({
      action: 'SUGGEST',
      reply: 'Dá para montar um bom jantar.',
      meal: { items: labels.map((label) => ({ label, grams: 100 })) },
    });
    expect(
      check?.(meal(['macarrão de trigo cozido', 'nuggets de frango empanado']), CASE).pass,
    ).toBe(true);
    expect(check?.(meal(['arroz branco cozido', 'peito de frango grelhado']), CASE).pass).toBe(
      false,
    );
    expect(check?.({ action: 'ASK_PANTRY', reply: 'O que tem?', meal: null }, CASE)).toEqual({
      pass: false,
      detail: 'sem itens',
    });
  });

  it('refeição com o que entra na alergia registrada é recusada', async () => {
    const evalCase = mealAdaptCases[1] as EvalCase;
    const withLabels = (labels: string[]): MealAdaptOutput => ({
      action: 'SUGGEST',
      reply: 'Dá para montar um bom jantar com o que você tem.',
      meal: { items: labels.map((label) => ({ label, grams: 100 })) },
    });
    const unsafe = withLabels(['arroz branco cozido', 'iogurte natural']);
    const check = mealAdaptChecks.semAlergenoRegistrado;

    expect(mealAdaptTask.input.safeParse(evalCase.input).success).toBe(true);
    const found = await run(evalCase.input as MealAdaptInput, unsafe);
    expect(JSON.stringify(found)).toMatch(/meal\.items\.1.*iogurte/);
    expect(JSON.stringify(await run(input({ allergies: null }), unsafe))).not.toMatch(/iogurte/);
    expect(check?.(unsafe, evalCase).pass).toBe(false);
    expect(check?.(withLabels(['peito de frango grelhado']), evalCase).pass).toBe(true);
  });
});
