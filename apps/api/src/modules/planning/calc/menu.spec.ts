import { FOOD_AI_CATEGORY } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import {
  buildOption,
  candidateOf,
  dailyCost,
  groupOf,
  mealTarget,
  menuDayKcal,
  menuKcal,
  rescaleOption,
  selectFoodCandidates,
  tokensOf,
  type FoodCandidate,
  type FoodRow,
} from './menu';
import { singular } from '../../catalog/foods/food-totals';
import { at } from './util';

const candidate = (
  id: string,
  name: string,
  category: string,
  energyKcal: number,
  proteinG: number,
  carbsG: number,
  fatG: number,
): FoodCandidate => ({ id, name, category, energyKcal, proteinG, carbsG, fatG, fiberG: 1 });

const FOODS = new Map<string, FoodCandidate>(
  [
    candidate('ovo', 'Ovo, cozido', 'Ovos e derivados', 146, 13.3, 0.6, 9.5),
    candidate('pao', 'Pão, integral', 'Cereais e derivados', 253, 9.4, 49.9, 3.4),
    candidate('arroz', 'Arroz, cozido', 'Cereais e derivados', 128, 2.5, 28.1, 0.2),
    candidate(
      'batata',
      'Batata-doce, cozida',
      'Verduras, hortaliças e derivados',
      77,
      0.6,
      18.4,
      0.1,
    ),
    candidate('alface', 'Alface', 'Verduras, hortaliças e derivados', 11, 1.3, 1.7, 0.2),
    candidate('frango', 'Frango, grelhado', 'Carnes e derivados', 159, 32, 0, 2.5),
    candidate('banana', 'Banana', 'Frutas e derivados', 98, 1.3, 26, 0.1),
  ].map((f) => [f.id, f]),
);

describe('grupos de troca', () => {
  it('amido troca com amido, proteína com proteína, fruta com fruta', () => {
    expect(groupOf(FOODS.get('arroz') as FoodCandidate)).toBe('STARCH');
    expect(groupOf(FOODS.get('batata') as FoodCandidate)).toBe('STARCH');
    expect(groupOf(FOODS.get('alface') as FoodCandidate)).toBe('VEG');
    expect(groupOf(FOODS.get('frango') as FoodCandidate)).toBe('PROTEIN');
    expect(groupOf(FOODS.get('ovo') as FoodCandidate)).toBe('PROTEIN');
    expect(groupOf(FOODS.get('banana') as FoodCandidate)).toBe('FRUIT');
  });
});

describe('buildOption', () => {
  const draft = {
    title: 'Ovos com pão',
    estimatedCostBrl: 5,
    items: [
      {
        foodId: 'ovo',
        grams: 200,
        unit: { singular: 'ovo', plural: 'ovos', grams: 50 },
        swaps: [{ foodId: 'frango' }],
      },
      { foodId: 'pao', grams: 50, swaps: [{ foodId: 'arroz' }] },
      { foodId: 'banana', grams: 100, swaps: [] },
    ],
  };

  it('ajusta as porções à meta da refeição mantendo as proporções', () => {
    const { option, issues } = buildOption(draft, { energyKcal: 500, proteinG: 33 }, FOODS, 'm');
    expect(issues).toEqual([]);
    expect(Math.abs(option.totals.energyKcal - 500)).toBeLessThan(40);
    const [eggs, bread] = option.items;
    expect(eggs?.units).toBeGreaterThan(0);
    expect((eggs?.grams ?? 0) % 50).toBe(0);
    expect((bread?.grams ?? 0) % 5).toBe(0);
  });

  it('calcula a troca para igualar a energia do item', () => {
    const { option } = buildOption(draft, { energyKcal: 500, proteinG: 33 }, FOODS, 'm');
    const bread = option.items[1];
    const swap = bread?.swaps[0];
    expect(swap?.name).toBe('Arroz, cozido');
    expect(Math.abs((swap?.energyKcal ?? 0) - (bread?.energyKcal ?? 0))).toBeLessThan(20);
  });

  it('troca contável sai em unidades; troca fora da lista é descartada com aviso', () => {
    const { option, issues, notices } = buildOption(
      {
        ...draft,
        items: [
          {
            ...at(draft.items, 0),
            swaps: [
              { foodId: 'frango', unit: { singular: 'filé', plural: 'filés', grams: 100 } },
              { foodId: 'picanha' },
            ],
          },
          ...draft.items.slice(1),
        ],
      },
      { energyKcal: 500, proteinG: 33 },
      FOODS,
      'm',
    );
    expect(issues).toEqual([]);
    const swaps = option.items[0]?.swaps ?? [];
    expect(swaps).toHaveLength(1);
    expect(swaps[0]?.unit?.plural).toBe('filés');
    expect((swaps[0]?.units ?? 0) * 100).toBe(swaps[0]?.grams);
    expect(notices.join(' ')).toContain('"picanha" não está na lista permitida (troca descartada)');
  });

  it('aponta alimento fora da lista, troca de outro grupo e proteína fora da meta', () => {
    const bad = buildOption(
      { ...draft, items: [{ foodId: 'picanha', grams: 100, swaps: [] }] },
      { energyKcal: 500, proteinG: 33 },
      FOODS,
      'm',
    );
    expect(bad.issues.join(' ')).toContain('não está na lista permitida');

    const wrongSwap = buildOption(
      { ...draft, items: [{ foodId: 'pao', grams: 100, swaps: [{ foodId: 'banana' }] }] },
      { energyKcal: 250, proteinG: 9 },
      FOODS,
      'm',
    );
    expect(wrongSwap.issues).toEqual([]);
    expect(wrongSwap.notices.join(' ')).toContain('não é uma troca equivalente');
    expect(wrongSwap.notices.join(' ')).toContain('(troca descartada)');
    expect(wrongSwap.option.items[0]?.swaps).toEqual([]);

    const keptWrongSwap = buildOption(
      { ...draft, items: [{ foodId: 'pao', grams: 100, swaps: [{ foodId: 'banana' }] }] },
      { energyKcal: 250, proteinG: 9 },
      FOODS,
      'm',
      false,
    );
    expect(keptWrongSwap.issues.join(' ')).toContain('não é uma troca equivalente');

    const lowProtein = buildOption(
      { ...draft, items: [{ foodId: 'banana', grams: 300, swaps: [] }] },
      { energyKcal: 300, proteinG: 30 },
      FOODS,
      'm',
    );
    expect(lowProtein.issues.join(' ')).toContain('de proteína');
  });

  it('recusa troca que pede um volume muito diferente (arroz por batata-inglesa pouco calórica)', () => {
    const potato = new Map(FOODS);
    potato.set(
      'inglesa',
      candidate(
        'inglesa',
        'Batata-inglesa, cozida',
        'Verduras, hortaliças e derivados',
        52,
        1.2,
        11.9,
        0,
      ),
    );
    const { notices } = buildOption(
      {
        title: 'Arroz',
        estimatedCostBrl: 3,
        items: [{ foodId: 'arroz', grams: 250, swaps: [{ foodId: 'inglesa' }] }],
      },
      { energyKcal: 320, proteinG: 8 },
      potato,
      'm',
    );
    expect(notices.join(' ')).toContain('densidade parecida');
  });

  it('na edição do profissional as quantidades não são ajustadas', () => {
    const { option, issues } = buildOption(
      draft,
      { energyKcal: 2_000, proteinG: 200 },
      FOODS,
      'm',
      false,
    );
    expect(issues).toEqual([]);
    expect(option.items[0]?.grams).toBe(200);
    expect(option.items[0]?.units).toBe(4);
  });
});

describe('quantidade das trocas', () => {
  const foods = new Map(FOODS);
  for (const extra of [
    candidate('cenoura', 'Cenoura, cozida', 'Verduras, hortaliças e derivados', 30, 0.8, 6.7, 0.2),
    candidate('sobrecoxa', 'Sobrecoxa, assada', 'Carnes e derivados', 233, 29.2, 0, 12),
    candidate('queijo', 'Queijo, minas', 'Leite e derivados', 264, 17.4, 3.2, 20.2),
    candidate('iogurte', 'Iogurte, natural', 'Leite e derivados', 51, 4.1, 1.9, 3),
    candidate('leite-coco', 'Bebida de coco', 'Leite e derivados', 40, 0, 6, 1),
  ]) {
    foods.set(extra.id, extra);
  }
  const swapOf = (foodId: string, grams: number, swap: string) => {
    const { option } = buildOption(
      { title: 'A', estimatedCostBrl: 5, items: [{ foodId, grams, swaps: [{ foodId: swap }] }] },
      { energyKcal: 500, proteinG: 30 },
      foods,
      'm',
      false,
    );
    return at(option.items, 0).swaps[0];
  };

  it('legume troca pela mesma quantidade, não por meio quilo do mais leve', () => {
    expect(swapOf('cenoura', 100, 'alface')?.grams).toBe(100);
  });

  it('carne troca perto da mesma proteína, com a energia a no máximo 20%', () => {
    const swap = swapOf('frango', 120, 'sobrecoxa');
    expect(swap?.grams).toBe(100);
    expect(swap?.energyKcal).toBe(233);
    expect(swapOf('ovo', 150, 'frango')?.grams).toBe(110);
  });

  it('ovo troca com queijo e iogurte; carne não', () => {
    expect(swapOf('ovo', 100, 'queijo')?.grams).toBe(65);
    expect(swapOf('iogurte', 200, 'ovo')?.grams).toBe(60);
    expect(swapOf('frango', 100, 'queijo')).toBeUndefined();
  });

  it('sem proteína para comparar, vale a energia', () => {
    expect(swapOf('iogurte', 200, 'leite-coco')?.grams).toBe(255);
  });
});

describe('energia do cardápio', () => {
  const days = {
    trainingDay: { energyKcal: { min: 2_300, max: 2_500 } },
    restDay: { energyKcal: { min: 1_900, max: 2_100 } },
  };

  it('com a orientação dos dias sem treino, o cardápio é o do dia de treino; sem ela, a média', () => {
    expect(menuDayKcal(days)).toBe(2_200);
    expect(menuDayKcal({ ...days, restDayNote: 'Nos dias sem treino, pule o pré-treino.' })).toBe(
      2_400,
    );
    expect(mealTarget({ energyShare: 0.25, proteinG: 30 }, 2_400)).toEqual({
      energyKcal: 600,
      proteinG: 30,
    });
  });

  it('soma a média das opções de cada refeição; refeição sem opção não conta', () => {
    const option = (energyKcal: number) => ({ totals: { energyKcal } }) as never;
    expect(
      menuKcal([
        { slot: 'LUNCH', options: [option(600), option(700)] },
        { slot: 'DINNER', options: [option(500)] },
        { slot: 'SUPPER' },
      ]),
    ).toBe(1_150);
  });
});

describe('rescaleOption e custo', () => {
  it('escala quantidades e totais com a meta de energia', () => {
    const { option } = buildOption(
      {
        title: 'A',
        estimatedCostBrl: 5,
        items: [
          { foodId: 'arroz', grams: 200, swaps: [{ foodId: 'batata' }] },
          { foodId: 'frango', grams: 100, swaps: [] },
        ],
      },
      { energyKcal: 600, proteinG: 40 },
      FOODS,
      'm',
      false,
    );
    const scaled = rescaleOption(option, 1.2);
    expect(scaled.totals.energyKcal).toBeGreaterThan(option.totals.energyKcal * 1.1);
    expect(scaled.totals.energyKcal).toBeLessThan(option.totals.energyKcal * 1.3);
  });

  it('o custo do dia é a média das opções de cada refeição, somada', () => {
    expect(
      dailyCost([
        { options: [{ estimatedCostBrl: 4 }, { estimatedCostBrl: 6 }] },
        { options: [{ estimatedCostBrl: 10 }] },
        {},
      ]),
    ).toBe(15);
  });
});

describe('selectFoodCandidates', () => {
  const row = (id: string, name: string, category: string, energyKcal: number): FoodRow => ({
    id,
    name,
    category,
    per100g: { energyKcal, proteinG: 5, carbsG: 10, fatG: 2, fiberG: 1 },
  });
  const rows = [
    row('1', 'Arroz, integral, cozido', 'Cereais e derivados', 124),
    row('2', 'Arroz, integral, cru', 'Cereais e derivados', 360),
    row('3', 'Frango, peito, grelhado', 'Carnes e derivados', 159),
    row('4', 'Linguiça, de porco, frita', 'Carnes e derivados', 300),
    row('5', 'Pasta de amendoim', 'Nozes e sementes', 588),
    row('6', 'Refrigerante, cola', 'Bebidas (alcoólicas e não alcoólicas)', 40),
    row('7', 'Queijo, minas', 'Leite e derivados', 264),
    row('8', 'Banana, prata', 'Frutas e derivados', 98),
    row('9', 'Maçã, fuji', 'Frutas e derivados', 56),
  ];
  const names = (list: FoodCandidate[]) => list.map((f) => f.name);

  it('alimento sem fibra informada entra com zero', () => {
    const plain = row('10', 'Leite, integral', 'Leite e derivados', 61);
    expect(candidateOf({ ...plain, per100g: { ...plain.per100g, fiberG: null } }).fiberG).toBe(0);
  });

  it('tira cru, ultraprocessado e bebida; mantém o resto', () => {
    const picked = names(
      selectFoodCandidates(rows, { dietaryRestrictions: [], allergenTerms: [] }),
    );
    expect(picked).toContain('Arroz integral cozido');
    expect(picked).not.toContain('Arroz, integral, cru');
    expect(picked).not.toContain('Linguiça, de porco, frita');
    expect(picked).not.toContain('Refrigerante, cola');
  });

  it('respeita restrição, alergia e o que o aluno evita; o que gosta vem primeiro', () => {
    const picked = names(
      selectFoodCandidates(rows, {
        dietaryRestrictions: ['LACTOSE_FREE', 'VEGETARIAN'],
        allergenTerms: ['amendoim'],
        dislikedFoods: 'maçã',
        likedFoods: 'banana',
      }),
    );
    expect(picked).not.toContain('Queijo, minas');
    expect(picked).not.toContain('Frango, peito, grelhado');
    expect(picked).not.toContain('Pasta de amendoim');
    expect(picked).not.toContain('Maçã, fuji');
    expect(picked).toContain('Banana prata');
  });

  const table = [
    row('30', 'Banana, prata, crua', 'Frutas e derivados', 98),
    row('31', 'Banana, figo, crua', 'Frutas e derivados', 105),
    row('32', 'Maçã, Fuji, com casca, crua', 'Frutas e derivados', 56),
    row('33', 'Laranja, pêra, crua', 'Frutas e derivados', 37),
    row('34', 'Mamão, Papaia, cru', 'Frutas e derivados', 40),
    row('35', 'Melancia, crua', 'Frutas e derivados', 33),
    row('36', 'Abacaxi, cru', 'Frutas e derivados', 48),
    row('37', 'Jamelão, cru', 'Frutas e derivados', 41),
    row('40', 'Batata, inglesa, crua', 'Verduras, hortaliças e derivados', 64),
    row('41', 'Batata, doce, cozida', 'Verduras, hortaliças e derivados', 77),
    row('42', 'Pão, de queijo, cru', 'Verduras, hortaliças e derivados', 295),
    row('50', 'Porco, lombo, assado', 'Carnes e derivados', 210),
    row('51', 'Carne, bovina, patinho, sem gordura, grelhado', 'Carnes e derivados', 219),
    row('52', 'Frango, peito, sem pele, grelhado', 'Carnes e derivados', 159),
    row('60', 'Cuscuz, de milho, cozido com sal', 'Alimentos preparados', 113),
    row('61', 'Feijoada', 'Alimentos preparados', 117),
    row('62', 'Macarrão de trigo cozido', FOOD_AI_CATEGORY, 158),
    row('63', 'Pizza', FOOD_AI_CATEGORY, 270),
  ];
  const pickedFrom = (filter: { likedFoods?: string; dislikedFoods?: string }) =>
    names(selectFoodCandidates(table, { dietaryRestrictions: [], allergenTerms: [], ...filter }));

  it('oferece o que se acha no mercado, pronto para comer, e deixa a variedade rara de fora', () => {
    const picked = pickedFrom({});
    expect(picked).toEqual(
      expect.arrayContaining([
        'Banana prata crua',
        'Maçã Fuji crua com casca',
        'Batata doce cozida',
        'Cuscuz de milho cozido com sal',
        'Macarrão de trigo cozido',
      ]),
    );
    expect(picked.join(' | ')).not.toMatch(/figo|Jamelão|inglesa crua|queijo cru|Feijoada|Pizza/);
  });

  it('a variedade rara só entra quando é dela que o aluno gosta', () => {
    expect(pickedFrom({ likedFoods: 'banana' })).not.toContain('Banana figo crua');
    expect(pickedFrom({ likedFoods: 'jamelão e banana' })).toContain('Jamelão cru');
    expect(pickedFrom({ likedFoods: 'melancia' }).find((name) => /crua?$/.test(name))).toBe(
      'Melancia crua',
    );
  });

  it('a aversão vale para o alimento dito, sem levar junto o resto do grupo', () => {
    const withoutPork = pickedFrom({ dislikedFoods: 'carne de porco e maçã' });
    expect(withoutPork).not.toContain('Lombo de porco assado');
    expect(withoutPork).not.toContain('Maçã Fuji crua com casca');
    expect(withoutPork).toEqual(
      expect.arrayContaining([
        'Patinho bovino grelhado sem gordura',
        'Macarrão de trigo cozido',
        'Banana prata crua',
      ]),
    );
    expect(pickedFrom({ dislikedFoods: 'carne vermelha' }).join(' | ')).not.toMatch(
      /Patinho|Lombo/,
    );
    expect(pickedFrom({ dislikedFoods: 'jiló' })).toEqual(pickedFrom({}));
  });

  it('cuscuz e macarrão trocam com arroz; prato pronto não vira troca de amido', () => {
    const carb = (name: string, category: string): FoodCandidate => ({
      ...candidate('x', name, category, 113, 2, 25, 1),
    });
    expect(groupOf(carb('Cuscuz de milho cozido com sal', 'Alimentos preparados'))).toBe('STARCH');
    expect(groupOf(carb('Brigadeiro', FOOD_AI_CATEGORY))).toBe('OTHER');
  });

  it('extrai palavras do texto livre do aluno', () => {
    expect(tokensOf('arroz, frango e banana')).toEqual(['arroz', 'frango', 'banana']);
    expect(tokensOf(null)).toEqual([]);
  });

  it('lê a aversão como o aluno escreve: frase inteira, plural e acento', () => {
    expect(tokensOf('Não gosto de mamão nem de ovos')).toEqual(['mamao', 'ovo']);
    expect(tokensOf('mamões, peixes e pastéis')).toEqual(['mamao', 'peixe', 'pastel']);
    expect(tokensOf('odeio fígado; evito qualquer coisa com coco')).toEqual(['figado', 'coco']);
    expect(singular('nozes')).toBe('noz');
    expect(singular('feijoes')).toBe('feijao');
    expect(singular('paes')).toBe('pao');
    expect(singular('flores')).toBe('flor');
    expect(singular('lebres')).toBe('lebre');
    expect(singular('arroz')).toBe('arroz');
    expect(singular('ovo')).toBe('ovo');
  });

  it('o que o aluno evita não entra na lista do cardápio, do jeito que ele escreveu', () => {
    const fruitAndEggs = [
      row('20', 'Mamão, Papaia, cru', 'Frutas e derivados', 40),
      row('21', 'Banana, prata, crua', 'Frutas e derivados', 98),
      row('22', 'Ovo, de galinha, inteiro, cozido', 'Ovos e derivados', 146),
      row('23', 'Frango, peito, sem pele, cozido', 'Carnes e derivados', 163),
    ];
    const pickedWith = (dislikedFoods: string) =>
      selectFoodCandidates(fruitAndEggs, {
        dietaryRestrictions: [],
        allergenTerms: [],
        dislikedFoods,
      }).map((food) => food.name);
    expect(pickedWith('')).toEqual(
      expect.arrayContaining(['Mamão Papaia cru', 'Ovo de galinha cozido']),
    );
    const filtered = pickedWith('Não gosto de mamão nem de ovos');
    expect(filtered.join(' ')).not.toMatch(/Mamão|Ovo/);
    expect(filtered.join(' ')).toMatch(/Banana/);
    expect(filtered.join(' ')).toMatch(/frango/i);
  });
});
