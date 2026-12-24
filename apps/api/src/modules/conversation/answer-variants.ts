import type { BehaviorFlags } from '@movivo/shared';

import {
  advisoryValidator,
  defineAgentTask,
  type AgentTask,
  type MethodologyFocus,
  type TextOutput,
  type Validator,
} from '../../core/agents/agent-task';
import { CONSTITUTION_V2_TEXT } from '../../core/agents/constitution';
import type { EvalCase } from '../../core/agents/eval-case';
import type { ReasoningEffort } from '../../core/ai/ai.types';
import { chatReasoning } from '../../core/ai/reasoning';
import { fold } from '../planning/tasks/common';
import { ADVISORY_SPEECH_MAX_CHARS, chatSafetyViolations } from '../planning/tasks/speech-safety';
import {
  ANSWER_V2_BASE,
  ANSWER_V2_SPECIALIST,
  PRODUCT_BLOCK,
  SIGNALS_RULE,
  situationBlock,
} from './answer-v2-text';
import { asksAboutProduct, questionDomains, type QuestionTopic } from './question-domains';
import { REFERRAL_MARK_EXAMPLE, splitReferral } from './referral-mark';
import {
  allergyValidator,
  answerInputSchema,
  answerLanguageValidator,
  answerTask,
  bodyFatClaimValidator,
  citationValidator,
  situationValidator,
  replyLengthValidator,
  specialistAnswerTasks,
  type AnswerInput,
  type AnswerOutput,
  type Situation,
} from './tasks';

export { PROPORTIONAL_ANSWER_RULE } from './answer-v2-text';

export const ANSWER_TEXT_OUTPUT: TextOutput = {
  format: `Escreva só a resposta para o aluno, em texto corrido, sem JSON e sem nomes de campo. Para encaminhar ao profissional, termine com a marca ${REFERRAL_MARK_EXAMPLE} numa linha própria; o sistema tira a marca antes de enviar e abre o caso para a equipe. Sem a marca, nada vai para o profissional.`,
  decode: (text) => {
    const { text: reply, referred } = splitReferral(text);
    return { reply, needsProfessional: referred };
  },
};

export const V2_CORRECTION_ROUNDS = 1;

export const COMMUNICATION_VOICE: MethodologyFocus = { COMMUNICATION: ['voice'] };

const ROLE_LENGTH = /de forma (curta|completa), humana e prática/;
const PROPORTIONAL_ROLE = 'de forma humana e prática, no tamanho que a pergunta pede';

export type AnswerTask = AgentTask<AnswerInput, AnswerOutput>;
export type AnswerTasks = Record<QuestionTopic, AnswerTask>;

export interface AnswerRequest {
  topic: QuestionTopic;
  message: string;
  situation?: Situation['kind'];
  alsoTopic?: QuestionTopic;
}

export function domainsFor(request: AnswerRequest): AgentTask<unknown, unknown>['methodology'] {
  const domains = questionDomains(request.topic, request.message);
  if (!request.alsoTopic) return domains;
  const leading = [domains, questionDomains(request.alsoTopic, request.message)].flatMap((list) =>
    list.slice(0, 1),
  );
  return [...new Set(leading)];
}

const SYSTEM_TALK =
  /\bmetodologia\b|\bfaixas?\b.{0,20}\bpublicad|\bpelo sistema\b|\bo sistema (nao |ja )?(me |te )?(aceit|registr|recus|deix|salv|permit|process|mand|calcul|anot)/;

export const systemTalkValidator: Validator<unknown, AnswerOutput> = (_input, { reply }) =>
  SYSTEM_TALK.test(fold(reply))
    ? [
        {
          path: 'reply',
          message:
            'fala ao aluno não cita sistema, metodologia nem faixa publicada: diga com as suas palavras, como quem o acompanha',
        },
      ]
    : [];

export const REPLY_VALIDATORS: readonly Validator<unknown, AnswerOutput>[] = [
  (_input, output) => chatSafetyViolations(output.reply, 'reply'),
  citationValidator,
  allergyValidator,
  advisoryValidator(answerLanguageValidator),
  advisoryValidator(systemTalkValidator),
  advisoryValidator(bodyFatClaimValidator),
  advisoryValidator(replyLengthValidator(ADVISORY_SPEECH_MAX_CHARS)),
];

const proportionalValidators = [situationValidator, ...REPLY_VALIDATORS];

const LEGACY: AnswerTasks = { GENERAL: answerTask, ...specialistAnswerTasks };

export const ANSWER_EFFORT: Record<QuestionTopic, ReasoningEffort> = {
  GENERAL: 'low',
  TRAINING: 'low',
  NUTRITION: 'low',
  MOTIVATION: 'low',
  HEALTH: 'low',
  RECOVERY: 'medium',
};

interface V2Shape {
  topic: QuestionTopic;
  domains: AgentTask<unknown, unknown>['methodology'];
  situation?: Situation['kind'];
  product: boolean;
}

function v2Task({ topic, domains, situation, product }: V2Shape): AnswerTask {
  const legacy = LEGACY[topic];
  return defineAgentTask<AnswerInput, AnswerOutput>({
    ...legacy,
    role: legacy.role.replace(ROLE_LENGTH, PROPORTIONAL_ROLE),
    instructions: [
      ANSWER_V2_BASE,
      ANSWER_V2_SPECIALIST[topic],
      SIGNALS_RULE,
      situation ? situationBlock(situation) : '',
      product ? PRODUCT_BLOCK : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    methodology: [...domains, 'COMMUNICATION'],
    methodologyFocus: COMMUNICATION_VOICE,
    validators: proportionalValidators,
    maxCorrectionRounds: V2_CORRECTION_ROUNDS,
    constitution: CONSTITUTION_V2_TEXT,
    textOutput: ANSWER_TEXT_OUTPUT,
    ...chatReasoning(ANSWER_EFFORT[topic]),
  });
}

const v2Cache = new Map<string, AnswerTask>();

function cachedV2(shape: V2Shape): AnswerTask {
  const key = [shape.topic, shape.domains.join('+'), shape.situation ?? '', shape.product].join(
    '|',
  );
  const known = v2Cache.get(key);
  if (known) return known;
  const task = v2Task(shape);
  v2Cache.set(key, task);
  return task;
}

export function answerTaskFor(
  quality: BehaviorFlags['conversationQuality'],
  request: AnswerRequest,
): AnswerTask {
  if (quality !== 'v2') return LEGACY[request.topic];
  return cachedV2({
    topic: request.topic,
    domains: domainsFor(request),
    situation: request.situation,
    product: !request.situation && asksAboutProduct(request.message),
  });
}

export function answerV2ForCase(topic: QuestionTopic): (evalCase: EvalCase) => AnswerTask {
  return (evalCase) => {
    const parsed = answerInputSchema.safeParse(evalCase.input);
    const input = parsed.success ? parsed.data : null;
    return answerTaskFor('v2', {
      topic: input?.topic ?? topic,
      message: input?.message ?? '',
      situation: input?.situation?.kind,
    });
  };
}

export function answerTasksFor(quality: BehaviorFlags['conversationQuality']): AnswerTasks {
  const topics = Object.keys(LEGACY) as QuestionTopic[];
  return Object.fromEntries(
    topics.map((topic) => [topic, answerTaskFor(quality, { topic, message: '' })]),
  ) as AnswerTasks;
}
