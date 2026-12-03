import { describe, expect, it } from 'vitest';

import { isFoodQuestion, mealSlotFromText, mentionsYesterday } from './meal-words';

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
  ])('"%s" → %s', (text, slot) => {
    expect(mealSlotFromText(text)).toBe(slot);
  });

  it('sem refeição citada', () => {
    expect(mealSlotFromText('Comi um pacote de amendoim japonês agora')).toBeNull();
    expect(mealSlotFromText(null)).toBeNull();
  });

  it('ontem (e não anteontem)', () => {
    expect(mentionsYesterday('Ontem foi aniversário do meu amigo, comi 4 fatias de pizza')).toBe(
      true,
    );
    expect(mentionsYesterday('anteontem comi pizza')).toBe(false);
    expect(mentionsYesterday('comi pizza agora')).toBe(false);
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
