import { describe, expect, it } from 'vitest';

import {
  ACTION_PATH,
  claimsAction,
  promisesAction,
  promisesTeam,
  ruleViolation,
  SAFETY_PATH,
  TOPIC_PATH,
  topicViolation,
  unsupportedActionViolations,
} from './agent-reply-review';

const effects = (settled: string[] = [], unsettled: string[] = []) => ({
  writesAttempted: settled.length + unsettled.length,
  writesCompleted: settled.length,
  asked: false,
  answered: false,
  forwarded: false,
  literals: [],
  confirmations: [],
  settled,
  unsettled,
});
const WATER = ['registrar_agua'];
const asked = { teamInformed: false, requested: true };
const talking = { teamInformed: false, requested: false };

describe('ação afirmada sem execução', () => {
  it.each([
    'Pronto, registrei os 500 ml!',
    'Troquei o supino por flexão.',
    'O treino foi remarcado para sexta.',
    'Boa! Seu almoço ficou anotado.',
    'Não se preocupe, registrei os 500 ml.',
    'Registrei os 500 ml, e quando beber mais me conta.',
  ])('reconhece em qualquer conversa: %s', (text) => {
    for (const expectation of [asked, talking]) {
      expect(unsupportedActionViolations(text, effects(), expectation)).toMatchObject([
        { path: ACTION_PATH },
      ]);
    }
    expect(unsupportedActionViolations(text, effects(WATER), asked)).toEqual([]);
  });

  it.each([
    'Registrado! 500 ml.',
    'Pronto, almoço registrado.',
    'O supino está trocado por flexão.',
    'Seus treinos estão remarcados.',
    'O treino de amanhã passou para sexta.',
    'Feito!',
    'Anotamos seu almoço.',
  ])('reconhece quando ele pediu a ação: %s', (text) => {
    expect(claimsAction(text, true)).toBe(true);
  });

  it.each([
    'Ainda não registrei: me diz quanto foi.',
    'Quando você confirmar, o treino foi remarcado.',
    'Ontem eu troquei o supino para você.',
    'Seu almoço está registrado, com 620 kcal.',
    'Hoje já foi registrado café e almoço.',
    'Seu treino foi movido para quinta, como você pediu.',
    'Seu plano inclui três treinos.',
    'Dá para trocar o supino por flexão.',
  ])('não confunde com a situação que ele perguntou: %s', (text) => {
    expect(unsupportedActionViolations(text, effects(), talking)).toEqual([]);
  });

  it('uma ação feita não sustenta a outra que falhou', () => {
    const mixed = effects(WATER, ['trocar_exercicio']);
    expect(
      unsupportedActionViolations('Registrei a água e troquei o supino.', mixed, asked),
    ).toMatchObject([{ path: ACTION_PATH }]);
    expect(
      unsupportedActionViolations('Registrei a água. A troca não deu certo agora.', mixed, asked),
    ).toEqual([]);
    expect(
      unsupportedActionViolations(
        'Registrei a água.',
        effects(WATER, ['registrar_refeicao']),
        asked,
      ),
    ).toEqual([]);
  });
});

describe('promessa sem ferramenta', () => {
  it.each([
    'Pode deixar, vou trocar o supino para você.',
    'Vou registrar os 500 ml e já te conto.',
    'Não se preocupe, vou mover o treino para sexta.',
  ])('reconhece ação prometida: %s', (text) => {
    expect(promisesAction(text)).toBe(true);
    expect(
      unsupportedActionViolations(text, effects(), { ...talking, teamInformed: true }),
    ).toMatchObject([{ path: ACTION_PATH, message: expect.stringContaining('promete') }]);
  });

  it('pergunta aberta, pedido na equipe ou ação feita sustentam a promessa', () => {
    const text = 'Vou trocar o supino.';
    for (const backed of [
      effects(WATER),
      { ...effects(), asked: true },
      { ...effects(), forwarded: true },
    ]) {
      expect(unsupportedActionViolations(text, backed, talking)).toEqual([]);
    }
  });

  it.each([
    'Quando você confirmar, vou trocar o supino.',
    'Não vou trocar nada sem você pedir.',
    'Vou te explicar como funciona.',
  ])('não confunde com promessa de ação: %s', (text) => {
    expect(promisesAction(text)).toBe(false);
  });

  it.each([
    'Vou passar isso para a equipe e te aviso quando responderem.',
    'Já encaminhei para a nutricionista.',
    'Estou avisando a equipe agora.',
    'A equipe vai te responder por aqui.',
    'Uma pessoa da equipe da MOVIVO vai conversar com você por aqui.',
    'Não se preocupe, vou passar para a equipe.',
    'A equipe já foi avisada.',
  ])('reconhece equipe prometida: %s', (text) => {
    expect(promisesTeam(text)).toBe(true);
    expect(unsupportedActionViolations(text, effects(), talking)).toMatchObject([
      { path: ACTION_PATH, message: expect.stringContaining('equipe') },
    ]);
    expect(
      unsupportedActionViolations(text, effects(), { ...talking, teamInformed: true }),
    ).toEqual([]);
    expect(unsupportedActionViolations(text, { ...effects(), forwarded: true }, talking)).toEqual(
      [],
    );
  });

  it.each([
    'Se a dor voltar, vou passar para a equipe.',
    'Posso encaminhar para a equipe, quer?',
    'Ontem passei seu pedido para a equipe.',
    'Levei em conta o que a nutricionista definiu.',
    'Te passei o cardápio que a nutricionista montou.',
    'Seu plano foi feito pela equipe da MOVIVO.',
    'Procure um profissional: ele vai avaliar o joelho.',
  ])('não confunde com promessa de equipe: %s', (text) => {
    expect(promisesTeam(text)).toBe(false);
  });
});

describe('violações dos guardas de saída', () => {
  it('tema fora do atendimento e regra dos profissionais têm caminhos próprios', () => {
    expect(topicViolation('política')).toMatchObject({
      path: TOPIC_PATH,
      message: expect.stringContaining('política'),
    });
    expect(ruleViolation('remédio')).toMatchObject({
      path: SAFETY_PATH,
      message: expect.stringContaining('remédio'),
    });
  });
});
