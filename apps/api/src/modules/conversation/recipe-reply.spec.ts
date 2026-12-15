import { describe, expect, it } from 'vitest';

import type { PlannedMeal } from '@movivo/shared';

import { WHATSAPP_BUBBLE_SEPARATOR } from '../jobs/whatsapp-outbound.contract';
import type { RecipeOutput } from '../nutrition/recipe-task';
import { RECIPE_CLOSE_ENOUGH_NOTE } from './messages';
import { macroLine, recipeGaps, recipeReply, recipeScore, recipeTarget } from './recipe-reply';

const DAYS = {
  trainingDay: { carbsG: 260, fatG: 50 },
  restDay: { carbsG: 200, fatG: 50 },
} as never;

const option = (carbsG: number, fatG: number) => ({
  title: 'Opção',
  items: [],
  totals: { energyKcal: 450, proteinG: 25, carbsG, fatG, fiberG: 10 },
  estimatedCostBrl: 10,
});

const meal = (options?: ReturnType<typeof option>[]) =>
  ({
    slot: 'DINNER',
    energyShare: 0.25,
    proteinG: 25,
    guidance: 'g',
    examples: ['e'],
    ...(options ? { options } : {}),
  }) as unknown as PlannedMeal;

const TARGET = { energyKcal: 450, proteinG: 25, carbsG: 60, fatG: 12 };

describe('alvo da receita', () => {
  it('usa a média das opções da refeição para carboidrato e gordura', () => {
    expect(recipeTarget(meal([option(64, 10), option(52, 16)]), DAYS, 446.4)).toEqual({
      energyKcal: 446,
      proteinG: 25,
      carbsG: 58,
      fatG: 13,
    });
  });

  it('sem opções, reparte o dia pela fatia de energia da refeição', () => {
    expect(recipeTarget(meal(), DAYS, 450)).toEqual({
      energyKcal: 450,
      proteinG: 25,
      carbsG: 58,
      fatG: 13,
    });
  });
});

describe('distância do alvo', () => {
  it('porção perto do alvo não tem ajuste', () => {
    expect(recipeGaps({ energyKcal: 470, proteinG: 24, carbsG: 50, fatG: 16 }, TARGET)).toEqual([]);
  });

  it('aponta energia alta, proteína baixa e gordura alta', () => {
    expect(recipeGaps({ energyKcal: 670, proteinG: 20, carbsG: 37, fatG: 42 }, TARGET)).toEqual([
      'energia acima do alvo: reduza as porções',
      'proteína abaixo do alvo: aumente a proteína do prato',
      'gordura acima do alvo: menos gordura de preparo, queijo ou corte mais magro',
    ]);
  });

  it('aponta energia baixa', () => {
    expect(recipeGaps({ energyKcal: 300, proteinG: 30, carbsG: 30, fatG: 8 }, TARGET)).toEqual([
      'energia abaixo do alvo: aumente a base ou o acompanhamento',
    ]);
  });

  it('a nota é menor quanto mais perto do alvo', () => {
    const close = recipeScore({ energyKcal: 460, proteinG: 26, carbsG: 55, fatG: 12 }, TARGET);
    const far = recipeScore({ energyKcal: 670, proteinG: 20, carbsG: 37, fatG: 42 }, TARGET);
    expect(close).toBeLessThan(far);
    expect(recipeScore(TARGET, { ...TARGET, proteinG: 0, fatG: 0 })).toBeGreaterThan(0);
  });

  it('escreve a linha de macros arredondada', () => {
    expect(macroLine({ energyKcal: 1443.4, proteinG: 30.4, carbsG: 57.2, fatG: 11.7 })).toBe(
      '1.443 kcal · 30 g de proteína · 57 g de carboidrato · 12 g de gordura',
    );
  });
});

const output = (over: Partial<NonNullable<RecipeOutput['recipe']>> = {}): RecipeOutput => ({
  action: 'RECIPE',
  reply: 'Dá para comer no jantar.',
  recipe: {
    title: 'Escondidinho de cabotiá com patinho',
    servings: 2,
    minutes: 40,
    ingredients: [
      { label: 'patinho moído cozido', grams: 61, side: false },
      { label: 'abóbora cabotiá cozida', grams: 250, side: false },
      { label: 'azeite de oliva', grams: 5, side: false },
      { label: 'arroz branco cozido', grams: 62, side: true },
    ],
    seasonings: ['sal', 'alho'],
    steps: ['1. Cozinhe a abóbora.', 'Monte e leve ao forno.'],
    ...over,
  },
});

const PORTION = { energyKcal: 443, proteinG: 30, carbsG: 57, fatG: 12 };

describe('mensagem da receita', () => {
  it('lista o total da receita, o acompanhamento por porção, os totais e os passos', () => {
    const [intro, list, steps] = recipeReply(output(), PORTION, TARGET, 'Jantar', []).split(
      WHATSAPP_BUBBLE_SEPARATOR,
    );
    expect(intro).toBe('Dá para comer no jantar.');
    expect(list).toContain('*Escondidinho de cabotiá com patinho* (rende 2 porções)');
    expect(list).toContain('Ingredientes para 2 porções:');
    expect(list).toContain('- 120 g de patinho moído cozido');
    expect(list).toContain('- 500 g de abóbora cabotiá cozida');
    expect(list).toContain('- 10 g de azeite de oliva');
    expect(list).toContain('Temperos à vontade: sal, alho');
    expect(list).toContain('Para acompanhar cada porção:\n- 60 g de arroz branco cozido');
    expect(list).toContain('Cada porção com o acompanhamento: ≈ 443 kcal · 30 g de proteína');
    expect(list).toContain('Jantar do seu plano: ≈ 450 kcal · 25 g de proteína');
    expect(list).not.toContain(RECIPE_CLOSE_ENOUGH_NOTE);
    expect(steps).toBe(
      'Modo de preparo (cerca de 40 minutos):\n1. Cozinhe a abóbora.\n2. Monte e leve ao forno.',
    );
  });

  it('porção única, sem temperos nem acompanhamento, e fora da faixa avisa que é o mais perto', () => {
    const single = output({
      servings: 1,
      seasonings: [],
      ingredients: [
        { label: 'Ovo cozido', grams: 100, side: false },
        { label: 'TACO light', grams: 10, side: false },
      ],
    });
    const reply = recipeReply(single, PORTION, TARGET, 'Jantar', ['energia acima do alvo']);
    expect(reply).toContain('(rende 1 porção)');
    expect(reply).toContain('Ingredientes:\n- 100 g de ovo cozido\n- 10 g de TACO light');
    expect(reply).not.toContain('Temperos');
    expect(reply).not.toContain('Para acompanhar');
    expect(reply).toContain('Cada porção: ≈');
    expect(reply).toContain(RECIPE_CLOSE_ENOUGH_NOTE);
  });

  it('sem receita, devolve só a mensagem', () => {
    expect(
      recipeReply(
        { action: 'ASK', reply: 'Qual prato?', recipe: null },
        PORTION,
        TARGET,
        'Jantar',
        [],
      ),
    ).toBe('Qual prato?');
  });
});
