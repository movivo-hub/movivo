import { describe, expect, it } from 'vitest';

import {
  asksForMore,
  isBareConfirmation,
  isFoodQuestion,
  mealChoiceFrom,
  mealSlotFromText,
  mealSlotsInText,
  mentionsYesterday,
  mentionsOlderDay,
  writtenDaysAgo,
} from './meal-words';

const TODAY = '2026-12-29';

describe('refeição escrita pelo aluno', () => {
  it.each([
    ['Almocei isso no restaurante perto do trabalho', 'LUNCH'],
    ['Lanche da tarde', 'AFTERNOON_SNACK'],
    ['Jantar pós treino', 'DINNER'],
    ['Café pós corrida', 'POST_WORKOUT'],
    ['Café da manhã: tapioca com ovo e queijo', 'BREAKFAST'],
    ['Lanche na faculdade', 'AFTERNOON_SNACK'],
    ['Bom dia! Pré-treino de hoje: café preto e uma banana', 'PRE_WORKOUT'],
    ['Almoço de domingo em família 😅', 'LUNCH'],
    ['antes do treino comi uma banana', 'PRE_WORKOUT'],
    ['depois do treino tomei whey', 'POST_WORKOUT'],
    ['antes de dormir comi um iogurte', 'SUPPER'],
  ])('"%s" → %s', (text, slot) => {
    expect(mealSlotFromText(text)).toBe(slot);
  });

  it('sem refeição citada', () => {
    expect(mealSlotFromText('Comi um pacote de amendoim japonês agora')).toBeNull();
    expect(mealSlotFromText(null)).toBeNull();
  });

  it('ontem (e não anteontem)', () => {
    expect(
      mentionsYesterday('Ontem foi aniversário do meu amigo, comi 4 fatias de pizza', TODAY),
    ).toBe(true);
    expect(mentionsYesterday('anteontem comi pizza', TODAY)).toBe(false);
    expect(mentionsYesterday('comi pizza agora', TODAY)).toBe(false);
  });
});

describe('várias refeições no mesmo relato (achado de 2026-12-14)', () => {
  it('lista as refeições na ordem em que o aluno contou', () => {
    expect(
      mealSlotsInText('De tarde comi dois pães com frango. O almoço foi asinha com arroz.'),
    ).toEqual(['LUNCH']);
    expect(mealSlotsInText('No café da manhã comi ovo e no almoço arroz e feijão')).toEqual([
      'BREAKFAST',
      'LUNCH',
    ]);
  });

  it('um nome de refeição não conta duas vezes por ter palavras em comum', () => {
    expect(mealSlotsInText('lanche da manhã: uma banana')).toEqual(['MORNING_SNACK']);
    expect(mealSlotsInText('tomei café da manhã e almocei')).toEqual(['BREAKFAST', 'LUNCH']);
    expect(mealSlotsInText('jantei arroz e no jantar de ontem também')).toEqual(['DINNER']);
    expect(mealSlotsInText(undefined)).toEqual([]);
  });
});

describe('comparar com outra refeição não diz a refeição (achado de 2026-12-20)', () => {
  it.each([
    ['100 g de batata e coxão mole igual do almoço, 112 g', []],
    ['comi o mesmo do almoço', []],
    ['jantar igual ao almoço', ['DINNER']],
    ['No jantar foi a mesma coisa do almoço de ontem', ['DINNER']],
    ['jantei o que sobrou do almoço', ['DINNER']],
    ['resto do almoço no lanche da tarde', ['AFTERNOON_SNACK']],
    ['igual ao café', []],
    ['comi o mesmo almoço de sempre', ['LUNCH']],
  ])('"%s"', (text, slots) => {
    expect(mealSlotsInText(text)).toEqual(slots);
  });

  it('"igual ao de ontem" é de hoje; "ontem comi igual ao almoço" é de ontem', () => {
    expect(mentionsYesterday('café da manhã igual ao de ontem', TODAY)).toBe(false);
    expect(mentionsYesterday('almocei o que sobrou de ontem', TODAY)).toBe(false);
    expect(mentionsYesterday('ontem no jantar comi igual ao almoço', TODAY)).toBe(true);
    expect(mentionsOlderDay('o mesmo de anteontem', TODAY)).toBe(false);
  });
});

describe('outra porção ou a mesma refeição de novo', () => {
  it('"mais um", "outro" e "repeti" pedem um registro a mais', () => {
    for (const text of ['comi mais uma banana', 'Mais 2 ovos', 'repeti o prato', 'outro café']) {
      expect(asksForMore(text)).toBe(true);
    }
    for (const text of ['iogurte de morango', 'almoço: arroz e feijão', 'era mais arroz']) {
      expect(asksForMore(text)).toBe(false);
    }
  });
});

describe('consulta de calorias', () => {
  it('pergunta sem ter comido é consulta', () => {
    expect(
      isFoodQuestion(
        'Quantas calorias tem um açaí de 500 ml com granola e banana? Não vou comer agora, só quero saber',
      ),
    ).toBe(true);
    expect(isFoodQuestion('Quantas proteínas tem 100 g de lentilha cozida?')).toBe(true);
  });
  it('quem comeu está registrando', () => {
    expect(isFoodQuestion('comi um açaí, quantas calorias tem?')).toBe(false);
    expect(isFoodQuestion('almocei arroz e frango')).toBe(false);
  });
});

describe('resposta à pergunta da refeição', () => {
  const choices = ['LUNCH', 'AFTERNOON_SNACK', 'DINNER'] as const;

  it.each([
    ['2', 'AFTERNOON_SNACK'],
    ['opção 3', 'DINNER'],
    ['a 1.', 'LUNCH'],
    ['almoço', 'LUNCH'],
    ['Foi meu jantar!', 'DINNER'],
    ['era o café da manhã', 'BREAKFAST'],
  ])('"%s" → %s', (text, slot) => {
    expect(mealChoiceFrom(text, choices)).toBe(slot);
  });

  it('"lanche" vira o único lanche das opções', () => {
    expect(mealChoiceFrom('lanche', ['MORNING_SNACK', 'LUNCH'])).toBe('MORNING_SNACK');
    expect(mealChoiceFrom('foi lanche', ['MORNING_SNACK', 'AFTERNOON_SNACK'])).toBe(
      'AFTERNOON_SNACK',
    );
  });

  it('número fora da lista, texto longo ou sem refeição não é resposta', () => {
    expect(mealChoiceFrom('7', choices)).toBeNull();
    expect(mealChoiceFrom('almocei arroz, feijão, bife e salada com suco', choices)).toBeNull();
    expect(mealChoiceFrom('beleza', choices)).toBeNull();
  });

  it('sobremesa ou parte de uma refeição vai para ela, mesmo fora das opções (achado de 2026-12-14)', () => {
    const open = ['AFTERNOON_SNACK', 'DINNER'] as const;
    expect(mealChoiceFrom('O lanche da tarde foi sobremesa do almoço', open)).toBe('LUNCH');
    expect(mealChoiceFrom('foi a sobremesa do jantar', open)).toBe('DINNER');
    expect(mealChoiceFrom('comi junto com o almoço', open)).toBe('LUNCH');
    expect(mealChoiceFrom('fez parte do café da manhã', open)).toBe('BREAKFAST');
  });

  it('refeição que não apareceu nas opções também é resposta (achado de 2026-12-20)', () => {
    const open = ['PRE_WORKOUT', 'DINNER'] as const;
    for (const text of [
      'Lanche da tarde não tem nas opções',
      'não tem lanche da tarde aí',
      'Foi o lanche da tarde, não está na lista',
    ]) {
      expect(mealChoiceFrom(text, open)).toBe('AFTERNOON_SNACK');
    }
    expect(mealChoiceFrom('não tem nas opções', open)).toBeNull();
    expect(mealChoiceFrom('não tem almoço nem lanche da tarde aí', open)).toBeNull();
    expect(mealChoiceFrom('não tem lanche da tarde', open)).toBeNull();
  });

  it('refeição negada não é resposta', () => {
    expect(mealChoiceFrom('não foi lanche', choices)).toBeNull();
    expect(
      mealChoiceFrom('Os bolos foram sobremesa. Não comi nada de lanche da tarde', choices),
    ).toBeNull();
  });

  it('relato novo e longo citando sobremesa não fecha a pergunta pendente', () => {
    expect(
      mealChoiceFrom(
        'Almoço: arroz, feijão e frango grelhado. Sobremesa do almoço: uma fatia de pudim de leite',
        choices,
      ),
    ).toBeNull();
  });
});

describe('"comi isso" sem dizer o quê', () => {
  it('confirma o que acabou de ser mandado', () => {
    for (const text of [
      'Eu comi isso',
      'comi isso mesmo',
      'foi isso',
      'Isso mesmo!',
      'era esse',
      'Isso',
      'exato',
    ]) {
      expect(isBareConfirmation(text)).toBe(true);
    }
  });

  it('negar, descrever ou perguntar não é confirmação', () => {
    for (const text of ['Eu não comi isso n', 'comi isso e um suco', 'posso comer isso?']) {
      expect(isBareConfirmation(text)).toBe(false);
    }
  });
});

describe('dia que o diário não aceita mais', () => {
  it('reconhece anteontem e semana passada, não ontem', () => {
    expect(mentionsOlderDay('anteontem comi pizza', TODAY)).toBe(true);
    expect(mentionsOlderDay('na semana passada comi pizza', TODAY)).toBe(true);
    expect(mentionsOlderDay('ontem comi pizza', TODAY)).toBe(false);
  });
});

describe('data escrita no lugar de "ontem"', () => {
  it.each([
    ['Refeição de 28.12\nAlmoço: arroz e frango', '2026-12-29', 1],
    ['Refeições hoje 29/12', '2026-12-29', 0],
    ['jantar do dia 2/1: pizza', '2027-01-03', 1],
    ['almoço 31/12: churrasco', '2027-01-02', 2],
    ['1/2 xícara de arroz e 12.10 g de azeite', '2026-12-29', null],
    ['comi 180.12 g de arroz', '2026-12-29', null],
    ['prova em 15/03', '2026-12-29', null],
    ['arroz e feijão', '2026-12-29', null],
  ])('%s, em %s: %s', (text, today, days) => {
    expect(writtenDaysAgo(text, today)).toBe(days);
  });

  it('a data escrita decide o dia do registro, mesmo sem a palavra ontem', () => {
    expect(mentionsYesterday('Refeição de 28.12: pão', TODAY)).toBe(true);
    expect(mentionsYesterday('ontem 27.12 comi pão', TODAY)).toBe(false);
    expect(mentionsOlderDay('dia 27/12 comi pão', TODAY)).toBe(true);
    expect(mentionsOlderDay('ontem 28/12 comi pão', TODAY)).toBe(false);
  });
});
