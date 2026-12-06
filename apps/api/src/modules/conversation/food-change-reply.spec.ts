import { describe, expect, it } from 'vitest';

import { foodChangeOf, foodChangesToApply } from './record-update.service';

const plan = {
  meals: [{ options: [{ items: [{ name: 'Salmão assado' }, { name: 'Arroz integral' }] }] }],
};

describe('foodChangeOf', () => {
  it('restrição nova e aversão viram mudança alimentar; gosto não', () => {
    expect(
      foodChangeOf({ type: 'DIETARY_RESTRICTION', restriction: 'VEGETARIAN' } as never),
    ).toEqual({
      kind: 'RESTRICTION',
      label: 'alimentação vegetariana',
    });
    expect(
      foodChangeOf({ type: 'FOOD_PREFERENCE', food: 'peixe', value: 'DISLIKES' } as never),
    ).toEqual({
      kind: 'DISLIKE',
      food: 'peixe',
    });
    expect(
      foodChangeOf({ type: 'FOOD_PREFERENCE', food: 'peixe', value: 'LIKES' } as never),
    ).toBeNull();
  });
});

describe('foodChangesToApply', () => {
  it('restrição sempre refaz o plano', () => {
    expect(
      foodChangesToApply([{ kind: 'RESTRICTION', label: 'alimentação vegana' }], plan),
    ).toEqual(['passou a seguir alimentação vegana']);
  });

  it('aversão só refaz quando o plano tem o alimento', () => {
    expect(foodChangesToApply([{ kind: 'DISLIKE', food: 'peixe' }], plan)).toEqual([
      'não come peixe',
    ]);
    expect(foodChangesToApply([{ kind: 'DISLIKE', food: 'jiló' }], plan)).toEqual([]);
  });

  it('sem plano alimentar ativo não há o que refazer', () => {
    expect(foodChangesToApply([{ kind: 'RESTRICTION', label: 'sem glúten' }], null)).toEqual([]);
  });
});
