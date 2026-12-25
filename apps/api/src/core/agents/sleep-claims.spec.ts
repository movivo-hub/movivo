import { describe, expect, it } from 'vitest';

import { SLEEP_CLAIM_MESSAGE, sleepClaimViolations } from './sleep-claims';

const paths = (text: string, data: unknown = {}) =>
  sleepClaimViolations({ messages: ['Oi!', text] }, data).map((v) => v.path);

const SCORES = {
  input: { loadMetrics: { readiness: { sleepQualityAvg7d: 4 } }, checkIn: { sleep: 3 } },
};

describe('horas de sono sem dado de horas', () => {
  it.each([
    'Seu sono médio está em 4 horas por noite, bem abaixo do ideal.',
    'Seu sono está em média de 3 horas e o estresse alto.',
    'Seu sono de 3 horas explica muito essa dificuldade.',
    'Você dorme menos de 6h por noite.',
    'Você dormiu 5h30 e o corpo sente.',
    'Com média de 5 horas de sono, o treino pesa mais.',
  ])('barra a nota lida como hora: %s', (text) => {
    expect(paths(text, SCORES)).toEqual(['messages.1']);
    expect(sleepClaimViolations({ a: text }, SCORES)[0]?.message).toBe(SLEEP_CLAIM_MESSAGE);
  });

  it.each([
    'Tente dormir de 7 a 8 horas por noite.',
    'O sono ideal fica em 8 horas.',
    'Seu sono pede entre 7 e 9 horas.',
    'Seu sono foi avaliado em 4 de 5 nesta semana.',
    'Seu treino tem 1 hora.',
  ])('deixa passar orientação e nota: %s', (text) => {
    expect(paths(text, SCORES)).toEqual([]);
  });

  it.each([
    ['campo com as horas', { input: { checkIn: { sleepHours: 4.4 } } }],
    ['média das horas', { input: { readiness: { sleepHoursAvg7d: 4.1 } } }],
    ['relato do dia', { state: { observations: [{ kind: 'SLEEP', score: 2, valueNum: 4 }] } }],
    [
      'mensagem do aluno',
      { state: { conversation: [{ from: 'student', text: 'dormi 4h hoje' }] } },
    ],
    ['comentário do aluno', { input: { feedback: 'só dormi 4 horas' } }],
  ])('aceita quando há %s', (_name, data) => {
    expect(paths('Você dormiu 4 horas e mesmo assim treinou.', data)).toEqual([]);
  });

  it.each([
    ['outra quantidade', { input: { checkIn: { sleepHours: 7 } } }],
    ['nota do relato', { state: { observations: [{ kind: 'SLEEP', score: 4, valueNum: null }] } }],
    [
      'fala da própria MOVIVO',
      { state: { conversation: [{ from: 'coach', text: 'sono de 4 horas' }] } },
    ],
    ['hora que não é de sono', { input: { feedback: 'treinei 4 horas depois do almoço' } }],
  ])('não aceita com %s', (_name, data) => {
    expect(paths('Seu sono médio está em 4 horas.', data)).toEqual(['messages.1']);
  });
});
