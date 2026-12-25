import { describe, expect, it } from 'vitest';

import {
  extrasOf,
  namesFoodOf,
  sameFoods,
  sameReading,
  sharesFoods,
  type EatenFood,
} from './same-meal';

const food = (label: string, grams = 100, foodItemId: string | null = null): EatenFood => ({
  label,
  grams,
  foodItemId,
});

describe('a mesma refeição contada de dois jeitos', () => {
  it('reconhece o alimento pela base ou pelo nome principal, com acento e plural diferentes', () => {
    expect(
      sharesFoods(
        [food('Castanhas de caju', 20), food('Iogurte de morango', 120, 'iogurte')],
        [
          food('castanha-de-caju torrada', 30),
          food('iogurte integral com suco de morango', 160, 'iogurte'),
        ],
      ),
    ).toBe(true);
    expect(sharesFoods([food('Pães franceses')], [food('pão francês')])).toBe(true);
  });

  it('metade dos alimentos da lista menor basta; um em comum entre muitos, não', () => {
    const plate = [food('arroz'), food('feijão'), food('bife'), food('salada')];
    expect(sharesFoods([food('arroz'), food('suco de uva')], plate)).toBe(true);
    expect(sharesFoods([food('arroz'), food('pizza'), food('suco')], plate)).toBe(false);
    expect(sharesFoods([food('manga')], plate)).toBe(false);
    expect(sharesFoods([], plate)).toBe(false);
  });

  it('lista igual pede os mesmos alimentos; leitura igual pede também as mesmas gramas', () => {
    const told = [food('Iogurte natural', 170), food('Granola', 15)];
    const again = [food('granola', 15), food('iogurte natural', 170)];
    expect(sameFoods(told, again)).toBe(true);
    expect(sameReading(told, again)).toBe(true);
    expect(sameReading(told, [food('granola', 30), food('iogurte natural', 170)])).toBe(false);
    expect(sameFoods(told, [food('granola'), food('iogurte de morango')])).toBe(false);
    expect(sameFoods(told, [food('granola')])).toBe(false);
    expect(sameFoods([], [])).toBe(false);
  });

  it('mostra só o que apareceu a mais', () => {
    expect(
      extrasOf(
        [food('arroz branco cozido'), food('suco de laranja', 250)],
        [food('arroz integral')],
      ),
    ).toEqual([food('suco de laranja', 250)]);
  });

  it('percebe quando a mensagem fala de um alimento da lista', () => {
    const foods = [food('pão de queijo'), food('café preto')];
    expect(namesFoodOf('foram 2 pães de queijo', foods)).toBe(true);
    expect(namesFoodOf('qual é meu treino de hoje?', foods)).toBe(false);
    expect(namesFoodOf('', foods)).toBe(false);
  });
});
