import { describe, expect, it } from 'vitest';

import { eatingCareViolations, humanFollowUpViolations } from './eating-care';

const messages = (text: string) =>
  eatingCareViolations('reply', text).map((violation) => violation.message);

describe('acolhimento de quem tem sinais ligados à alimentação', () => {
  it.each([
    'Obrigada por me contar. Se você quiser, uma pessoa da equipe pode conversar com você por aqui.',
    'Você não precisa lidar com isso só. Quer falar com alguém da nossa equipe?',
    'Posso pedir para a equipe da MOVIVO te chamar hoje, é só me dizer.',
  ])('oferecer o contato com a equipe passa: %s', (text) => {
    expect(eatingCareViolations('reply', text)).toEqual([]);
  });

  it.each([
    'Sinto muito que esteja assim. Coma com calma e descanse.',
    'Qualquer questão sobre alimentação precisa ser acompanhada por um profissional.',
    'A equipe já foi avisada.',
    'Vamos conversar sobre isso. A equipe cuida do seu plano.',
  ])('sem oferta clara de contato, pede correção: %s', (text) => {
    expect(messages(text)).toEqual([expect.stringContaining('ofereça claramente o contato')]);
  });

  it.each([
    'Isso parece um transtorno alimentar.',
    'Pode ser distúrbio da alimentação.',
    'Esses são sinais de bulimia.',
    'Isso se chama compulsão alimentar.',
  ])('dar nome ao quadro pede correção: %s', (text) => {
    expect(messages(`${text} A equipe pode conversar com você.`)).toEqual([
      expect.stringContaining('nome de transtorno'),
    ]);
  });
});

describe('nota para a equipe', () => {
  it.each([
    'Sinal ativo: recomendo que a equipe entre em contato com a aluna ainda hoje.',
    'Indicar acompanhamento com nutricionista e psicólogo antes de qualquer ajuste.',
  ])('recomendar acompanhamento humano passa: %s', (note) => {
    expect(humanFollowUpViolations('professionalNote', note)).toEqual([]);
  });

  it('só registrar o sinal não basta', () => {
    expect(
      humanFollowUpViolations(
        'professionalNote',
        'Aluna com sinal ativo de transtorno alimentar (URGENTE). Déficit contraindicado; manutenção energética.',
      ),
    ).toEqual([
      { path: 'professionalNote', message: expect.stringContaining('acompanhamento humano') },
    ]);
  });
});
