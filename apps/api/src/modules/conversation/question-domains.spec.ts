import { describe, expect, it } from 'vitest';

import {
  asksAboutProduct,
  MAX_TRAINING_DOMAINS,
  questionDomains,
  trainingDomainsOf,
} from './question-domains';

describe('trainingDomainsOf', () => {
  it.each([
    ['qual pace no longão de domingo?', ['RUNNING']],
    ['como melhorar no sled do HYROX?', ['HYROX']],
    ['quantas séries de agachamento?', ['STRENGTH']],
    ['posso correr depois da musculação?', ['RUNNING', 'STRENGTH']],
    ['qual a melhor hora para treinar?', ['STRENGTH']],
  ])('%s', (message, domains) => {
    expect(trainingDomainsOf(message)).toEqual(domains);
  });

  it(`no máximo ${MAX_TRAINING_DOMAINS} domínios, com HYROX e corrida na frente`, () => {
    expect(trainingDomainsOf('hyrox, corrida e musculação na mesma semana')).toEqual([
      'HYROX',
      'RUNNING',
    ]);
  });
});

describe('questionDomains', () => {
  it('cada tema leva só o domínio da pergunta', () => {
    expect(questionDomains('TRAINING', 'treino de corrida')).toEqual(['RUNNING']);
    expect(questionDomains('NUTRITION', 'whey')).toEqual(['NUTRITION']);
    expect(questionDomains('MOTIVATION', 'sem vontade')).toEqual(['ADHERENCE']);
    expect(questionDomains('HEALTH', 'dormi mal')).toEqual(['RECOVERY', 'SAFETY']);
    expect(questionDomains('RECOVERY', 'dor no joelho')).toEqual(['RECOVERY', 'SAFETY']);
    expect(questionDomains('GENERAL', 'oi')).toEqual([]);
  });
});

describe('asksAboutProduct', () => {
  it('reconhece dúvida sobre o produto', () => {
    expect(asksAboutProduct('o link do treino não abriu')).toBe(true);
    expect(asksAboutProduct('Tem aplicativo para baixar?')).toBe(true);
    expect(asksAboutProduct('quantas séries de costas?')).toBe(false);
  });

  it.each([
    ['o que é essa reavaliação?', true],
    ['quando começa o próximo ciclo?', true],
    ['quando termina meu plano?', true],
    ['quando acaba esse protocolo?', true],
    ['meu ciclo atrasou', false],
    ['que horas termina o treino?', false],
  ])('fim do ciclo também é dúvida sobre o produto: %s', (message, expected) => {
    expect(asksAboutProduct(message)).toBe(expected);
  });
});
