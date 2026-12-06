import { describe, expect, it } from 'vitest';

import { foodChangeInstruction, foodTermsOf, planMentionsFood } from './food-change';

const plan = {
  meals: [
    { slot: 'LUNCH', options: [{ items: [{ name: 'Filé de tilápia grelhado', grams: 150 }] }] },
    { slot: 'BREAKFAST', options: [{ items: [{ name: 'Ovos mexidos', grams: 100 }] }] },
    { slot: 'DINNER', options: [{ items: [{ name: 'Brócolis cozido', grams: 80 }] }] },
  ],
};

describe('planMentionsFood', () => {
  it('acha o alimento pelo nome, sem acento e no singular', () => {
    expect(planMentionsFood(plan, 'brócolis')).toBe(true);
    expect(planMentionsFood(plan, 'ovos')).toBe(true);
  });

  it('acha a categoria pelo alimento do plano (peixe → tilápia)', () => {
    expect(planMentionsFood(plan, 'peixe')).toBe(true);
  });

  it('alimento que não está no plano não pede refazer', () => {
    expect(planMentionsFood(plan, 'jiló')).toBe(false);
    expect(planMentionsFood(plan, 'carne vermelha')).toBe(false);
  });

  it('não confunde pedaço de palavra (ovo não casa com "renovo")', () => {
    expect(planMentionsFood({ note: 'renovo' }, 'ovo')).toBe(false);
  });
});

describe('foodTermsOf', () => {
  it('laticínios incluem leite, queijo e iogurte', () => {
    expect(foodTermsOf('laticínios')).toEqual(
      expect.arrayContaining(['leite', 'queijo', 'iogurte']),
    );
  });
});

describe('foodChangeInstruction', () => {
  it('lista as mudanças sem repetir e manda preservar energia e macros', () => {
    const text = foodChangeInstruction([
      'não come peixe',
      'não come peixe',
      'passou a seguir sem lactose',
    ]);
    expect(text).toContain('não come peixe; passou a seguir sem lactose');
    expect(text).toContain('meta de energia');
    expect(text).not.toContain('—');
  });
});
