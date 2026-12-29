import type { MealItem, MealUnit, PlannedMeal } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import { shoppingListMessage } from './shopping-list';

const CATEGORIES = new Map([
  ['arroz', 'Cereais e derivados'],
  ['pao', 'Cereais e derivados'],
  ['feijao', 'Leguminosas e derivados'],
  ['frango', 'Carnes e derivados'],
  ['ovo', 'Ovos e derivados'],
  ['clara', 'Ovos e derivados'],
  ['leite', 'Leite e derivados'],
  ['banana', 'Frutas e derivados'],
  ['mamao', 'Frutas e derivados'],
  ['cenoura', 'Verduras, hortaliças e derivados'],
  ['azeite', 'Gorduras e óleos'],
  ['cafe', 'Bebidas (alcoólicas e não alcoólicas)'],
  ['macarrao', 'Estimados pelo agente'],
]);
const unit = (singular: string, plural: string, grams: number): MealUnit => ({
  singular,
  plural,
  grams,
});
const item = (foodId: string, name: string, grams: number, counted?: MealUnit): MealItem => ({
  foodId,
  name,
  grams,
  ...(counted ? { unit: counted, units: grams / counted.grams } : {}),
  energyKcal: 100,
  proteinG: 5,
  carbsG: 10,
  fatG: 2,
  swaps: [],
});
const meal = (slot: PlannedMeal['slot'], ...options: MealItem[][]): PlannedMeal => ({
  slot,
  energyShare: 0.5,
  proteinG: 30,
  guidance: 'Refeição completa.',
  examples: ['Exemplo'],
  options: options.map((items, index) => ({
    title: `Opção ${index + 1}`,
    items,
    totals: { energyKcal: 500, proteinG: 30, carbsG: 60, fatG: 15, fiberG: 8 },
    estimatedCostBrl: 10,
  })),
});

const BREAD = unit('pão francês', 'pães franceses', 50);
const EGG = unit('ovo', 'ovos', 50);
const PLAN = [
  meal(
    'BREAKFAST',
    [
      item('pao', 'Pão francês', 50, BREAD),
      item('ovo', 'Ovo mexido', 100, EGG),
      item('leite', 'Leite desnatado UHT', 200),
      item('cafe', 'Café', 100),
    ],
    [item('mamao', 'Mamão Formosa cru', 200)],
  ),
  meal(
    'LUNCH',
    [
      item('arroz', 'Arroz branco cozido', 150),
      item('feijao', 'Feijão carioca cozido', 100),
      item('frango', 'Peito de frango grelhado sem pele', 120),
      item('cenoura', 'Cenoura crua', 60),
      item('azeite', 'Azeite de oliva extra virgem', 5),
    ],
    [item('macarrao', 'Macarrão de trigo cozido', 200)],
  ),
];
const listOf = (meals: PlannedMeal[], days: number, everyOption = false) =>
  shoppingListMessage(meals, CATEGORIES, { days, everyOption }) ?? '';

describe('lista de compras do cardápio', () => {
  it('soma a semana na opção A, por seção e no peso do alimento cru (achado de 2026-12-14)', () => {
    const [list, note] = listOf(PLAN, 7).split('\n---\n');
    expect(list).toBe(
      [
        'Lista de compras para 7 dias, com a opção A de cada refeição do seu plano:',
        '*Carnes, peixes e ovos*\n- 14 ovos\n- 1,2 kg de peito de frango sem pele',
        '*Grãos, pães e massas*\n- 7 pães franceses\n- 450 g de arroz branco\n- 300 g de feijão carioca',
        '*Leite e derivados*\n- 1,4 L de leite desnatado UHT',
        '*Verduras e legumes*\n- 550 g de cenoura',
        '*Outros*\n- Café\n- 40 g de azeite de oliva extra virgem',
      ].join('\n\n'),
    );
    expect(note).toMatch(/alimento cru/);
  });

  it('alternando as opções, cada uma entra nos dias dela', () => {
    const list = listOf(PLAN, 3, true);
    expect(list).toContain('para 3 dias, alternando as opções de cada refeição');
    expect(list).toContain('- 2 pães franceses');
    expect(list).toContain('- 300 g de mamão Formosa');
    expect(list).toContain('- 80 g de macarrão de trigo');
  });

  it('junta o mesmo alimento em preparos e medidas diferentes', () => {
    const banana = unit('banana', 'bananas', 100);
    const list = listOf(
      [
        meal('BREAKFAST', [
          item('banana', 'Banana prata crua', 100, banana),
          item('clara', 'Clara de ovo cozida', 66, unit('clara', 'claras', 33)),
          item('cenoura', 'Cenoura cozida', 50),
        ]),
        meal('LUNCH', [
          item('banana', 'Banana prata crua', 50),
          item('ovo', 'Ovo de galinha cozido', 50, EGG),
          item('cenoura', 'Cenoura crua', 50),
        ]),
      ],
      1,
    );
    expect(list).toContain('para 1 dia,');
    expect(list).toContain('- 2 bananas prata');
    expect(list).toContain('- 3 ovos');
    expect(list).toContain('- 150 g de cenoura');
  });

  it('plano sem cardápio não vira lista inventada', () => {
    const { options: _options, ...withoutMenu } = meal('LUNCH', []);
    expect(
      shoppingListMessage([withoutMenu], CATEGORIES, { days: 7, everyOption: false }),
    ).toBeNull();
    expect(
      shoppingListMessage([withoutMenu], CATEGORIES, { days: 7, everyOption: true }),
    ).toBeNull();
  });
});
