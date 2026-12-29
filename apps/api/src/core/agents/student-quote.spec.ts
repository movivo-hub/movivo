import { describe, expect, it } from 'vitest';

import { saidByStudent } from './student-quote';

const DAY = `Refeições ontem 14.12
Cadê da manhã
200g bolo de cenoura
300mk suco de maçã
Almoço
150g de arroz branco
90g de largato com cebola
60g batata frita na airfrier
Lanche da tarde : iogurte e 2 torradas
Não jantei`;

describe('trecho dito pelo aluno', () => {
  it.each([
    ['o texto inteiro', DAY],
    ['uma parte dele', 'Almoço\n150g de arroz branco\n90g de largato com cebola'],
    ['com a digitação corrigida', 'Café da manhã: 200g bolo de cenoura, 300ml suco de maçã'],
    ['com letras trocadas de lugar', '90g de lagarto com cebola, 60g batata frita na airfryer'],
    ['com o dia junto da refeição', 'Almoço de ontem: 150g arroz branco; 90 g largato com cebola'],
    ['com o dia no começo', 'ontem 14.12, lanche da tarde: iogurte e 2 torradas'],
  ])('aceita %s', (_name, excerpt) => {
    expect(saidByStudent(excerpt, DAY)).toBe(true);
  });

  it.each([
    ['alimento que ele não disse', 'Almoço: 150g de arroz integral com lentilha'],
    ['quantidade que ele não disse', '250g de arroz branco'],
    ['quantidade de outro alimento', '60g de arroz branco'],
    ['refeição que ele não citou', 'ceia: 200g bolo de cenoura'],
    ['o contrário do que ele disse', 'jantei'],
    ['só palavras de ligação', 'de da na com o'],
    ['nada', ' , . '],
  ])('recusa %s', (_name, excerpt) => {
    expect(saidByStudent(excerpt, DAY)).toBe(false);
  });

  it('negação separada por vírgula é resposta, e não o contrário do pedido', () => {
    expect(saidByStudent('comi arroz e feijão', 'não, comi arroz e feijão')).toBe(true);
    expect(saidByStudent('comi arroz e feijão', 'não comi arroz e feijão')).toBe(false);
  });

  it('unidade digitada errada só vale depois de um número', () => {
    expect(saidByStudent('bebi 300 ml', 'bebi 300 mk')).toBe(true);
    expect(saidByStudent('leite ml', 'leite mk')).toBe(false);
    expect(saidByStudent('30 kg', '30 g')).toBe(false);
  });
});
