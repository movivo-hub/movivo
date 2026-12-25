import { describe, expect, it } from 'vitest';

import { eatenLately, type EatenMeal } from './eaten-lately';

const meal = (loggedOn: string, slot: EatenMeal['meal'], ...labels: string[]): EatenMeal => ({
  loggedOn,
  meal: slot,
  items: labels.map((label, index) => ({ label, grams: 100.4 + index })),
});

describe('o que o aluno tem comido', () => {
  const logs = [
    meal('2026-12-20', 'LUNCH', 'Arroz branco cozido', 'Banana prata crua'),
    meal('2026-12-19', 'DINNER', 'arroz branco cozido', 'Feijão carioca cozido'),
    meal('2026-12-10', 'BREAKFAST', 'Banana nanica crua'),
  ];

  it('cada alimento aparece uma vez, com a porção mais recente', () => {
    expect(eatenLately(logs, '2026-12-20', '2026-12-19').usual).toEqual([
      { label: 'Arroz branco cozido', grams: 100 },
      { label: 'Banana prata crua', grams: 101 },
      { label: 'Feijão carioca cozido', grams: 101 },
      { label: 'Banana nanica crua', grams: 100 },
    ]);
  });

  it('hoje e ontem vão com a refeição, para "igual ao do almoço" e "o mesmo de ontem"', () => {
    const { recent } = eatenLately(logs, '2026-12-20', '2026-12-19');
    expect(recent?.map(({ day, meal: slot }) => [day, slot])).toEqual([
      ['HOJE', 'LUNCH'],
      ['ONTEM', 'DINNER'],
    ]);
    expect(recent?.[0]?.items[0]).toEqual({ label: 'Arroz branco cozido', grams: 100 });
  });

  it('listas e nomes longos cabem no que a leitura aceita', () => {
    const many = Array.from({ length: 50 }, (_, index) =>
      meal(
        '2026-12-20',
        'LUNCH',
        `${'Prato da casa com nome comprido '.repeat(4)}${index}`,
        `Item ${index}`,
      ),
    );
    const { usual, recent } = eatenLately(many, '2026-12-20', '2026-12-19');
    expect(usual).toHaveLength(40);
    expect(recent).toHaveLength(12);
    expect(Math.max(...(usual ?? []).map(({ label }) => label.length))).toBe(80);
  });
});
