import { describe, expect, it } from 'vitest';

import { allergenInName, allergenTerms, allergenViolations } from './allergens';

const foundIn = (text: string, ...allergies: string[]) =>
  allergenViolations([{ path: 'reply', text }], allergies);

describe('alergias registradas do aluno', () => {
  it('lê só as alergias dos registros de saúde, sem a gravidade', () => {
    const state = {
      safety: {
        healthRecords: [
          { kind: 'FOOD_ALLERGY', summary: 'Camarão (SEVERE_ALLERGY)' },
          { kind: 'FOOD_ALLERGY', summary: 'x (ALLERGY)' },
          { kind: 'CONDITION', summary: 'asma' },
        ],
      },
    };
    expect(allergenTerms(state)).toEqual(['camarao']);
    expect(allergenTerms({})).toEqual([]);
  });
});

describe('alimento que entra na alergia', () => {
  it.each([
    ['leite', ['Queijo, minas, frescal', 'Iogurte natural', 'Manteiga, com sal', 'Requeijão']],
    [
      'leite',
      ['Whey protein', 'Leite sem lactose', 'Pão, de queijo, assado', 'Chocolate ao leite'],
    ],
    ['laticínios', ['Queijo, prato']],
    ['lactose', ['Leite, de vaca, integral', 'Iogurte natural']],
    ['amendoim', ['Pasta de amendoim', 'Paçoca, amendoim', 'Vatapá']],
    ['glúten', ['Pão, trigo, francês', 'Macarrão', 'Cerveja', 'Aveia, flocos', 'Farinha de trigo']],
    ['trigo', ['Pães', 'Biscoito, doce, maisena', 'Torrada, pão francês']],
    ['ovos', ['Omelete, de queijo', 'Maionese', '3 claras', 'Ovo de codorna']],
    ['camarão', ['Caranguejo, cozido', 'Lula', 'Camarões']],
    ['frutos do mar', ['Camarão', 'Salmão grelhado', 'Mexilhões']],
    ['peixe', ['Atum em água', 'Tilápia', 'Sardinha']],
    ['soja', ['Tofu', 'Shoyu', 'Óleo, de soja']],
    ['castanhas', ['Nozes', 'Amêndoa', 'Castanha-de-caju', 'Creme de avelã']],
    ['amendoim, leite e ovo', ['Amendoim', 'Queijo', 'Gema']],
    ['kiwi', ['Kiwis']],
  ])('%s barra %j', (allergy, foods) => {
    expect(foods.filter((food) => !allergenInName([allergy])(food))).toEqual([]);
  });

  it.each([
    ['leite', ['Leite, de coco', 'Leite de aveia', 'Queijo vegano', 'Soja, queijo (tofu)']],
    ['leite', ['Couve, manteiga, refogada', 'Manteiga de amendoim', 'Ovo', 'Pão francês']],
    ['lactose', ['Leite sem lactose', 'Iogurte zero lactose', 'Leite de amêndoas']],
    ['leite de coco', ['Leite, de vaca, integral']],
    ['glúten', ['Pão sem glúten', 'Pão, de queijo', 'Macarrão de arroz', 'Fruta-pão', 'Arroz']],
    ['glúten', ['Castanha-de-caju, torrada', 'Farinha, de mandioca, torrada', 'Tapioca']],
    ['ovo', ['Pão novo', 'Maionese vegana', 'Povo']],
    ['camarão', ['Salmão', 'Frango']],
    ['peixe', ['Camarão', 'Abóbora, pescoço']],
    ['castanhas', ['Noz-moscada', 'Amendoim']],
    ['amendoim', ['Castanha-do-Brasil']],
  ])('%s aceita %j', (allergy, foods) => {
    expect(foods.filter(allergenInName([allergy]))).toEqual([]);
  });
});

describe('texto que sugere o alérgeno', () => {
  it.each([
    ['Panqueca de banana com aveia e pasta de amendoim.', 'amendoim'],
    ['O que vai:\n- 2 ovos\n- 1 colher de sopa de pasta de amendoim', 'amendoim'],
    ['Receita sem forno com muita pasta de amendoim', 'amendoim'],
    ['Não use amendoim. Finalize com amendoins picados', 'amendoim'],
    ['Pela sua alergia a leite, troque o leite por iogurte natural', 'leite'],
    ['Troque o frango por queijo', 'leite'],
    ['Retire do forno e junte o queijo', 'leite'],
    ['Use queijo, leite sem lactose e tomate', 'lactose'],
    ['Evite fritura; coloque tofu firme com manteiga', 'leite'],
  ])('acusa: %s', (text, allergy) => {
    expect(foundIn(text, allergy)).toHaveLength(1);
  });

  it.each([
    ['Sobre a pasta de amendoim: por causa da sua alergia, ela fica de fora.', 'amendoim'],
    ['A pasta de amendoim fica fora hoje', 'amendoim'],
    ['Evite castanhas, nozes, amêndoas, avelãs e pistache', 'castanhas'],
    ['Troque o queijo por tofu', 'leite'],
    ['Queijo é derivado de leite, então hoje não dá', 'leite'],
    ['No lugar do iogurte, vai de fruta com aveia', 'leite'],
    ['Não use manteiga nem requeijão', 'leite'],
    ['Pode ser iogurte sem lactose', 'lactose'],
    ['Um pão novo com queijo', 'ovo'],
    ['Panqueca de banana com aveia', 'amendoim'],
  ])('aceita: %s', (text, allergy) => {
    expect(foundIn(text, allergy)).toEqual([]);
  });

  it('aponta o texto, o alimento, a alergia e o que fazer', () => {
    const texts = [
      { path: 'reply', text: 'Vai de queijo e mais queijo' },
      { path: 'steps.0', text: 'Aqueça a frigideira' },
    ];
    const [violation, ...others] = allergenViolations(texts, ['leite']);
    expect(violation?.path).toBe('reply');
    expect(violation?.message).toMatch(/"queijo".*\(leite\).*por causa da alergia/);
    expect(others).toEqual([]);
    expect(allergenViolations(texts, [])).toEqual([]);
  });
});
