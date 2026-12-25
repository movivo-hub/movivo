import { describe, expect, it } from 'vitest';

import { dayReading, type DayToRead } from './day-reading';

const DAY: DayToRead = {
  strategy: 'DEFICIT',
  targets: { energyKcal: { min: 1_700, max: 1_800 }, proteinG: 100, fiberG: 28, waterMl: 2_500 },
  menuKcal: null,
  consumed: { energyKcal: 1_750, proteinG: 105, fiberG: 26 },
  waterMl: null,
  meals: [{ foods: [{ label: 'Arroz com feijão', grams: 200 }] }],
  complete: true,
};
const read = (changes: Partial<DayToRead>) => dayReading({ ...DAY, ...changes });
const kinds = (changes: Partial<DayToRead>) => read(changes).map((signal) => signal.kind);
const drinks = (...labels: string[]) => labels.map((label) => ({ foods: [{ label, grams: 200 }] }));

describe('leitura do dia alimentar', () => {
  it('dia dentro da meta não tem nada a corrigir', () => {
    expect(read({})).toEqual([]);
  });

  it.each([
    ['ENERGY_HIGH', { consumed: { energyKcal: 2_300, proteinG: 105, fiberG: 26 } }],
    ['PROTEIN_LOW', { consumed: { energyKcal: 1_750, proteinG: 70, fiberG: 26 } }],
    ['ENERGY_LOW', { consumed: { energyKcal: 1_300, proteinG: 105, fiberG: 26 } }],
    ['FIBER_LOW', { consumed: { energyKcal: 1_750, proteinG: 105, fiberG: 12 } }],
    ['WATER_LOW', { waterMl: 900 }],
    ['PROTEIN_ABOVE', { consumed: { energyKcal: 1_750, proteinG: 153, fiberG: 26 } }],
  ])('reconhece %s', (kind, changes) => {
    expect(kinds(changes)).toEqual([kind]);
  });

  it('quem come o cardápio do plano como está nunca saiu da meta', () => {
    const eaten = (energyKcal: number) => ({ energyKcal, proteinG: 105, fiberG: 26 });
    expect(kinds({ consumed: eaten(2_100) })).toEqual(['ENERGY_HIGH']);
    expect(kinds({ menuKcal: 2_100, consumed: eaten(2_100) })).toEqual([]);
    expect(kinds({ consumed: eaten(1_400) })).toEqual(['ENERGY_LOW']);
    expect(kinds({ menuKcal: 1_400, consumed: eaten(1_400) })).toEqual([]);
    expect(kinds({ menuKcal: 2_100, consumed: eaten(2_500) })).toEqual(['ENERGY_HIGH']);
  });

  it('põe o que mais pesa no resultado na frente', () => {
    expect(
      kinds({ consumed: { energyKcal: 3_200, proteinG: 170, fiberG: 14 }, waterMl: 1_000 }),
    ).toEqual(['ENERGY_HIGH', 'FIBER_LOW', 'WATER_LOW', 'PROTEIN_ABOVE']);
  });

  it('dia com refeição sem registro não vira "comeu pouco", mas o que já passou da faixa conta', () => {
    expect(
      kinds({ complete: false, consumed: { energyKcal: 600, proteinG: 20, fiberG: 4 } }),
    ).toEqual([]);
    expect(
      kinds({ complete: false, consumed: { energyKcal: 2_300, proteinG: 90, fiberG: 4 } }),
    ).toEqual(['ENERGY_HIGH']);
  });

  it('vê o suco repetido nas refeições e diz quais foram', () => {
    expect(
      read({ meals: drinks('Suco de laranja', 'Suco de uva integral', 'Suco de laranja') }),
    ).toEqual([{ kind: 'SWEET_DRINKS', foods: ['Suco de laranja', 'Suco de uva integral'] }]);
    expect(kinds({ meals: [{ foods: [{ label: 'Refrigerante de cola', grams: 600 }] }] })).toEqual([
      'SWEET_DRINKS',
    ]);
  });

  it('um suco no dia, bebida zero e café não contam', () => {
    expect(kinds({ meals: drinks('Suco de laranja', 'Café com leite') })).toEqual([]);
    expect(kinds({ meals: drinks('Refrigerante zero', 'Suco de limão sem açúcar') })).toEqual([]);
  });

  it('para quem precisa de mais energia, o suco ajuda a chegar na meta', () => {
    expect(kinds({ strategy: 'SURPLUS', meals: drinks('Suco de laranja', 'Suco de uva') })).toEqual(
      [],
    );
  });

  it('água sem registro não vira conclusão', () => {
    expect(kinds({ waterMl: null })).toEqual([]);
    expect(kinds({ waterMl: 0 })).toEqual([]);
  });
});
