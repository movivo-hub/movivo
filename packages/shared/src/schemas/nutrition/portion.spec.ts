import { describe, expect, it } from 'vitest';

import { portionLabel, quantityLabel } from './portion';

const unit = (singular: string, plural: string) => ({ singular, plural });

describe('quantityLabel', () => {
  it('escreve unidades, gramas ou ml conforme o alimento', () => {
    expect(quantityLabel({ grams: 100, unit: unit('ovo', 'ovos'), units: 2 })).toBe('2 ovos');
    expect(quantityLabel({ grams: 50, unit: unit('fatia', 'fatias'), units: 1 })).toBe('1 fatia');
    expect(quantityLabel({ grams: 120 })).toBe('120 g');
    expect(quantityLabel({ grams: 250, name: 'Leite, de vaca, integral' })).toBe('250 ml');
    expect(quantityLabel({ grams: 30, name: 'Leite, em pó' })).toBe('30 g');
    expect(quantityLabel({ grams: 175, unit: unit('ovo', 'ovos'), units: 3.5 })).toBe('175 g');
  });
});

describe('portionLabel', () => {
  it.each([
    [unit('pão francês', 'pães franceses'), 2, 'Pão francês', '2 pães franceses'],
    [unit('pão', 'pães'), 2, 'Pão francês', '2 pães franceses'],
    [unit('ovo', 'ovos'), 3, 'Ovo de galinha cozido', '3 ovos de galinha cozidos'],
    [unit('ovo', 'ovos'), 1, 'Ovo de galinha cozido', '1 ovo de galinha cozido'],
    [unit('banana', 'bananas'), 1, 'Banana prata crua', '1 banana prata crua'],
    [unit('banana prata', 'bananas prata'), 2, 'Banana prata crua', '2 bananas prata cruas'],
    [unit('asinha', 'asinhas'), 4, 'Asinha de frango assada', '4 asinhas de frango assadas'],
    [unit('fatia', 'fatias'), 2, 'Pão de forma integral', '2 fatias de pão de forma integral'],
    [
      unit('fatia de pão de forma', 'fatias de pão de forma'),
      2,
      'Pão de forma integral',
      '2 fatias de pão de forma integral',
    ],
    [
      unit('pote de iogurte', 'potes de iogurte'),
      1,
      'Iogurte natural',
      '1 pote de iogurte natural',
    ],
    [unit('banana média', 'bananas médias'), 1, 'Banana prata crua', '1 banana média (prata crua)'],
  ])('%o %i "%s" vira "%s", sem repetir o nome', (measure, units, name, expected) => {
    expect(portionLabel({ grams: 100, unit: measure, units, name })).toBe(expected);
  });

  it('sem unidade inteira, escreve o peso ou o volume com o nome do alimento', () => {
    expect(portionLabel({ grams: 120, name: 'Arroz, tipo 1, cozido' })).toBe(
      '120 g de arroz branco cozido',
    );
    expect(portionLabel({ grams: 200, name: 'Leite, de vaca, integral' })).toBe(
      '200 ml de leite integral',
    );
    expect(
      portionLabel({ grams: 75, unit: unit('ovo', 'ovos'), units: 1.5, name: 'Ovo mexido' }),
    ).toBe('75 g de ovo mexido');
  });
});
