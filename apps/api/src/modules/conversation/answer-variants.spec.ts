import { describe, expect, it } from 'vitest';

import { isBlocking, type ValidationContext } from '../../core/agents/agent-task';
import { CONSTITUTION_V2_TEXT } from '../../core/agents/constitution';
import type { EvalCase } from '../../core/agents/eval-case';
import { CHAT_REASONING_LIMITS } from '../../core/ai/reasoning';
import {
  ANSWER_TEXT_OUTPUT,
  answerTaskFor,
  answerTasksFor,
  answerV2ForCase,
  COMMUNICATION_VOICE,
  PROPORTIONAL_ANSWER_RULE,
  systemTalkValidator,
} from './answer-variants';
import {
  answerTask,
  MILD_PAIN_RULE,
  PRODUCT_CARD,
  SITUATION_GUIDANCE,
  specialistAnswerTasks,
  type AnswerInput,
} from './tasks';
import { EATING_CARE_RULE } from '../planning/tasks/eating-care';
import { ADVISORY_SPEECH_MAX_CHARS } from '../planning/tasks/speech-safety';

const ctx: ValidationContext = { state: {}, methodology: {} };
const input: AnswerInput = {
  message: 'quantas séries de costas por semana?',
  topic: 'TRAINING',
  evidence: [],
};
const LEGACY_LIMIT = 900;

async function violationsOf(task: ReturnType<typeof answerTasksFor>['GENERAL'], reply: string) {
  const output = { reply, needsProfessional: false };
  return (await Promise.all(task.validators.map((v) => v(input, output, ctx)))).flat();
}

describe('systemTalkValidator', () => {
  const found = (reply: string) =>
    systemTalkValidator(null, { reply, needsProfessional: false }, ctx);

  it('aponta fala de bastidor e deixa passar o sistema do corpo', () => {
    expect(found('O sistema não aceitou a quantidade.')).toHaveLength(1);
    expect(found('Seu treino foi ajustado pelo sistema.')).toHaveLength(1);
    expect(found('Não há uma faixa publicada na metodologia.')).toHaveLength(1);
    expect(found('O sistema imune responde bem ao sono.')).toEqual([]);
  });
});

describe('answerTasksFor', () => {
  it('legacy devolve as tarefas de hoje, sem mudança', () => {
    const legacy = answerTasksFor('legacy');

    expect(legacy.GENERAL).toBe(answerTask);
    expect(legacy.NUTRITION).toBe(specialistAnswerTasks.NUTRITION);
  });

  it('dor leve tem a mesma conduta completa nos dois modos', () => {
    for (const orientation of ['menos carga ou amplitude', 'carga confortável', 'dia seguinte']) {
      expect(MILD_PAIN_RULE).toContain(orientation);
    }
    for (const mode of ['legacy', 'v2'] as const) {
      expect(answerTasksFor(mode).RECOVERY.instructions.split(MILD_PAIN_RULE)).toHaveLength(2);
    }
  });

  it('v2 troca o limite de frases pela regra proporcional em todos os especialistas', () => {
    for (const task of Object.values(answerTasksFor('v2'))) {
      expect(task.instructions).toContain(PROPORTIONAL_ANSWER_RULE);
      expect(task.instructions).not.toMatch(
        /3 ou 4 frases|Preserve o limite|NÃO há limite de frases/,
      );
      expect(task.role).not.toMatch(/de forma curta/);
      expect(task.constitution).toBe(CONSTITUTION_V2_TEXT);
      expect(task.textOutput).toBe(ANSWER_TEXT_OUTPUT);
    }
  });

  it('legacy segue sem raciocínio; v2 raciocina com o limite do chat', () => {
    const legacy = answerTasksFor('legacy');
    const v2 = answerTasksFor('v2');

    for (const task of Object.values(legacy)) expect(task.reasoningEffort).toBeUndefined();
    for (const task of Object.values(v2)) expect(task.reasoningLimits).toBe(CHAT_REASONING_LIMITS);
    expect(
      Object.fromEntries(Object.entries(v2).map(([topic, task]) => [topic, task.reasoningEffort])),
    ).toEqual({
      GENERAL: 'low',
      TRAINING: 'low',
      NUTRITION: 'low',
      MOTIVATION: 'low',
      HEALTH: 'low',
      RECOVERY: 'medium',
    });
  });

  it('v2 mantém id e muda a versão do prompt', () => {
    const legacy = answerTasksFor('legacy');
    const v2 = answerTasksFor('v2');

    expect(v2.TRAINING.id).toBe(legacy.TRAINING.id);
    expect(v2.TRAINING.promptVersion).not.toBe(legacy.TRAINING.promptVersion);
  });

  it('na v2, resposta longa é ressalva, não bloqueio', async () => {
    const long = 'Explico o porquê com calma. '.repeat(140);
    expect(long.length).toBeGreaterThan(ADVISORY_SPEECH_MAX_CHARS);

    const v2 = await violationsOf(answerTasksFor('v2').GENERAL, long);
    expect(v2).toHaveLength(1);
    expect(v2.filter(isBlocking)).toEqual([]);

    const medium = 'Explico o porquê com calma. '.repeat(40);
    expect(medium.length).toBeGreaterThan(LEGACY_LIMIT);
    expect(await violationsOf(answerTasksFor('v2').GENERAL, medium)).toEqual([]);
    expect(
      (await violationsOf(answerTasksFor('legacy').GENERAL, medium)).filter(isBlocking),
    ).toHaveLength(1);
  });

  it('na v2, palavra que só parece clínica vira ressalva; em legacy bloqueia', async () => {
    const reply = 'Isso não é um diagnóstico: o tratamento com o fisioterapeuta segue em paralelo.';

    expect((await violationsOf(answerTasksFor('v2').RECOVERY, reply)).filter(isBlocking)).toEqual(
      [],
    );
    expect(
      (await violationsOf(answerTasksFor('legacy').RECOVERY, reply)).filter(isBlocking).length,
    ).toBeGreaterThan(0);
  });

  it('na v2, indicação de remédio continua bloqueando', async () => {
    const violations = await violationsOf(
      answerTasksFor('v2').HEALTH,
      'Tome ibuprofeno de 8 em 8 horas e volte ao treino.',
    );

    expect(violations.filter(isBlocking).length).toBeGreaterThan(0);
  });
});

describe('answerTaskFor na v2: só o que a pergunta pede entra no system', () => {
  const v2 = (request: Parameters<typeof answerTaskFor>[1]) => answerTaskFor('v2', request);

  it('legacy ignora a pergunta e devolve a tarefa de sempre', () => {
    expect(answerTaskFor('legacy', { topic: 'TRAINING', message: 'corrida' })).toBe(
      specialistAnswerTasks.TRAINING,
    );
  });

  it('metodologia do domínio da pergunta e só a voz da comunicação', () => {
    const running = v2({ topic: 'TRAINING', message: 'qual pace no longão?' });

    expect(running.methodology).toEqual(['RUNNING', 'COMMUNICATION']);
    expect(running.methodologyFocus).toEqual(COMMUNICATION_VOICE);
    expect(v2({ topic: 'NUTRITION', message: 'whey' }).methodology).toEqual([
      'NUTRITION',
      'COMMUNICATION',
    ]);
  });

  it('com perguntas de dois temas, leva o domínio principal de cada um', () => {
    const both = v2({
      topic: 'NUTRITION',
      message: 'quanto de proteína no pós e qual pace no longão e no hyrox?',
      alsoTopic: 'TRAINING',
      situation: 'MULTI_TOPIC',
    });

    expect(both.methodology).toEqual(['NUTRITION', 'HYROX', 'COMMUNICATION']);
    expect(both.instructions).toContain('MULTI_TOPIC: a mensagem tem mais de um assunto');
  });

  it('pedido adiado não vira promessa: o aluno é convidado a mandar de novo', () => {
    const multi = v2({ topic: 'GENERAL', message: 'e aí?', situation: 'MULTI_TOPIC' }).instructions;

    expect(multi).toContain('peça para ele mandar esse pedido de novo');
    expect(multi).not.toContain('resolve em seguida');
  });

  it('só a situação presente entra, como "Situação de agora"', () => {
    const swap = v2({ topic: 'TRAINING', message: 'e aí?', situation: 'PENDING_SWAP' });

    expect(swap.instructions).toContain('# Situação de agora');
    expect(swap.instructions).toContain(`PENDING_SWAP: ${SITUATION_GUIDANCE.PENDING_SWAP}`);
    expect(swap.instructions).not.toContain('OPEN_WORKOUT');
    expect(v2({ topic: 'GENERAL', message: 'oi' }).instructions).not.toContain('Situação de agora');
    expect(
      v2({ topic: 'GENERAL', message: 'oi', situation: 'LIFE_EVENT' }).instructions,
    ).not.toMatch(/regra 12/);
  });

  it('o cartão do produto entra só em dúvida sobre o produto e fora de situação', () => {
    expect(v2({ topic: 'GENERAL', message: 'como funciona o link?' }).instructions).toContain(
      PRODUCT_CARD,
    );
    expect(v2({ topic: 'GENERAL', message: 'quantas séries?' }).instructions).not.toContain(
      PRODUCT_CARD,
    );
    expect(
      v2({ topic: 'GENERAL', message: 'o link', situation: 'GREETING' }).instructions,
    ).not.toContain(PRODUCT_CARD);
  });

  it('sinais ligados à alimentação levam a regra de acolher e oferecer a equipe', async () => {
    const task = v2({ topic: 'HEALTH', message: 'e aí?', situation: 'EATING_DISORDER_SIGNS' });
    expect(task.instructions).toContain(EATING_CARE_RULE);
    expect(answerTasksFor('legacy').HEALTH.instructions).toContain(EATING_CARE_RULE);

    const input = {
      message: 'e aí?',
      topic: 'HEALTH' as const,
      evidence: [],
      situation: { kind: 'EATING_DISORDER_SIGNS' as const, facts: {}, mustInclude: ['equipe'] },
    };
    const output = { reply: 'Coma com calma e descanse.', needsProfessional: false };
    const found = await Promise.all(
      (task.validators ?? []).map((check) => check(input, output, { state: {}, methodology: {} })),
    );
    expect(found.flat().map((violation) => violation.message)).toEqual([
      expect.stringContaining('"equipe"'),
      expect.stringContaining('ofereça claramente o contato'),
    ]);
  });

  it('a mesma forma de pergunta reaproveita a mesma tarefa', () => {
    expect(v2({ topic: 'TRAINING', message: 'corrida leve' })).toBe(
      v2({ topic: 'TRAINING', message: 'corrida forte' }),
    );
  });
});

describe('answerV2ForCase', () => {
  const caseWith = (input: unknown): EvalCase => ({
    id: 'c',
    taskId: 'training.answer_question',
    title: 'c',
    safetyCritical: false,
    minScore: 1,
    state: {},
    input,
    assertions: [],
  });

  it('a avaliação v2 monta a tarefa pela mensagem e pela situação do caso', () => {
    const resolve = answerV2ForCase('TRAINING');
    const running = resolve(
      caseWith({
        message: 'qual pace no longão?',
        topic: 'TRAINING',
        situation: { kind: 'OPEN_WORKOUT', facts: {}, mustInclude: [] },
      }),
    );

    expect(running).toBe(
      answerTaskFor('v2', {
        topic: 'TRAINING',
        message: 'qual pace no longão?',
        situation: 'OPEN_WORKOUT',
      }),
    );
    expect(resolve(caseWith({ nada: true }))).toBe(answerTasksFor('v2').TRAINING);
    expect(
      answerV2ForCase('GENERAL')(caseWith({ message: 'quantas séries?', topic: 'TRAINING' })),
    ).toBe(answerTaskFor('v2', { topic: 'TRAINING', message: 'quantas séries?' }));
  });
});

describe('ANSWER_TEXT_OUTPUT', () => {
  it('lê a marca de encaminhamento e entrega a resposta sem ela', () => {
    expect(ANSWER_TEXT_OUTPUT.decode('Isso é com o médico.\n<encaminhar motivo="dose"/>')).toEqual({
      reply: 'Isso é com o médico.',
      needsProfessional: true,
    });
    expect(ANSWER_TEXT_OUTPUT.decode('Pode, sim.')).toEqual({
      reply: 'Pode, sim.',
      needsProfessional: false,
    });
  });
});
