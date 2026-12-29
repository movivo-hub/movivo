import { describe, expect, it } from 'vitest';

import { bestFood, findFoods, needsCooking } from './food-ranking';

const food = (name: string, category: string) => ({ name, category });

const TABLE = [
  food('Macaúba, crua', 'Frutas e derivados'),
  food('Maçã, Argentina, com casca, crua', 'Frutas e derivados'),
  food('Maçã, Fuji, com casca, crua', 'Frutas e derivados'),
  food('Banana, figo, crua', 'Frutas e derivados'),
  food('Banana, prata, crua', 'Frutas e derivados'),
  food('Goiaba, doce, cascão', 'Frutas e derivados'),
  food('Goiaba, vermelha, com casca, crua', 'Frutas e derivados'),
  food('Melão, cru', 'Frutas e derivados'),
  food('Mel, de abelha', 'Produtos açucarados'),
  food('Leite, de vaca, desnatado, pó', 'Leite e derivados'),
  food('Leite, de vaca, desnatado, UHT', 'Leite e derivados'),
  food('Leite, de vaca, integral', 'Leite e derivados'),
  food('Queijo, requeijão, cremoso', 'Leite e derivados'),
  food('Requeijão light', 'Estimados pelo agente'),
  food('Feijão, jalo, cru', 'Leguminosas e derivados'),
  food('Feijão, carioca, cozido', 'Leguminosas e derivados'),
  food('Grão-de-bico, cru', 'Leguminosas e derivados'),
  food('Arroz, tipo 1, cru', 'Cereais e derivados'),
  food('Arroz, tipo 1, cozido', 'Cereais e derivados'),
  food('Aveia, flocos, crua', 'Cereais e derivados'),
  food('Frango, fígado, cru', 'Carnes e derivados'),
  food('Frango, peito, sem pele, grelhado', 'Carnes e derivados'),
  food('Carne, bovina, seca, cozida', 'Carnes e derivados'),
  food('Carne, bovina, paleta, sem gordura, cozida', 'Carnes e derivados'),
  food('Pão, de queijo, cru', 'Verduras, hortaliças e derivados'),
  food('Pão, de queijo, assado', 'Verduras, hortaliças e derivados'),
  food('Tomate, purê', 'Verduras, hortaliças e derivados'),
  food('Tomate, com semente, cru', 'Verduras, hortaliças e derivados'),
  food('Gelatina, sabores variados, pó', 'Miscelâneas'),
  food('Maionese, tradicional com ovos', 'Outros alimentos industrializados'),
  food('Ovo, de galinha, inteiro, cozido/10minutos', 'Ovos e derivados'),
];

describe('bestFood', () => {
  it.each([
    ['maçã', 'Maçã, Fuji, com casca, crua'],
    ['banana', 'Banana, prata, crua'],
    ['goiaba', 'Goiaba, vermelha, com casca, crua'],
    ['mel', 'Mel, de abelha'],
    ['leite', 'Leite, de vaca, integral'],
    ['leite desnatado', 'Leite, de vaca, desnatado, UHT'],
    ['leite desnatado em pó', 'Leite, de vaca, desnatado, pó'],
    ['requeijão', 'Queijo, requeijão, cremoso'],
    ['feijão', 'Feijão, carioca, cozido'],
    ['arroz', 'Arroz, tipo 1, cozido'],
    ['arroz branco cozido', 'Arroz, tipo 1, cozido'],
    ['arroz cru', 'Arroz, tipo 1, cru'],
    ['frango', 'Frango, peito, sem pele, grelhado'],
    ['peito de frango grelhado', 'Frango, peito, sem pele, grelhado'],
    ['carne bovina cozida', 'Carne, bovina, paleta, sem gordura, cozida'],
    ['pão de queijo', 'Pão, de queijo, assado'],
    ['tomate', 'Tomate, com semente, cru'],
    ['ovos', 'Ovo, de galinha, inteiro, cozido/10minutos'],
    ['aveia', 'Aveia, flocos, crua'],
  ])('"%s" vira o alimento do dia a dia, pronto para comer', (label, expected) => {
    expect(bestFood(label, TABLE)?.name).toBe(expected);
  });

  it.each(['grão-de-bico', 'gelatina', 'mate', 'nata', 'pizza', ''])(
    '"%s" não tem equivalente pronto na tabela: nada é escolhido no chute',
    (label) => {
      expect(bestFood(label, TABLE)).toBeNull();
    },
  );
});

describe('findFoods', () => {
  it('acha pela palavra incompleta, com o alimento comum primeiro', () => {
    expect(findFoods('ban', TABLE).map(({ name }) => name)).toEqual([
      'Banana, prata, crua',
      'Banana, figo, crua',
    ]);
    expect(findFoods('maca', TABLE)[0]?.name).toBe('Maçã, Fuji, com casca, crua');
    expect(findFoods('  ', TABLE)).toEqual([]);
  });
});

describe('needsCooking', () => {
  it('separa o que se come cru do que só se come cozido', () => {
    expect(needsCooking(food('Batata, inglesa, crua', 'Verduras, hortaliças e derivados'))).toBe(
      true,
    );
    expect(needsCooking(food('Arroz, integral, cru', 'Cereais e derivados'))).toBe(true);
    expect(needsCooking(food('Alface, lisa, crua', 'Verduras, hortaliças e derivados'))).toBe(
      false,
    );
    expect(needsCooking(food('Aveia, flocos, crua', 'Cereais e derivados'))).toBe(false);
    expect(needsCooking(food('Feijão, preto, cozido', 'Leguminosas e derivados'))).toBe(false);
  });
});
