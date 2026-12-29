import { z } from 'zod';

import { coachedModalitySchema, type SessionModality } from '@movivo/shared';

import {
  asAdvisory,
  defineAgentTask,
  type AgentTask,
  type MethodologyDomain,
  type Validator,
  type Violation,
} from '../../../core/agents/agent-task';
import { coordinatorInputSchema } from './coordinator';
import { internalLanguageViolations, outputLanguageViolations, STUDENT_TEXT_RULE } from './common';

export const MAX_EXPLANATION_TOPICS = 3;
export const MAX_GUIDANCE_CHARS = 1_500;

const domainSchema = z.enum(['TRAINING', 'NUTRITION']);

export const explanationTopicsInputSchema = z.object({
  strategy: coordinatorInputSchema.shape.strategy.optional(),
  training: coordinatorInputSchema.shape.training.optional(),
  nutrition: coordinatorInputSchema.shape.nutrition.optional(),
  alreadyExplained: z.array(z.string().max(300)).max(10),
});
export type ExplanationTopicsInput = z.infer<typeof explanationTopicsInputSchema>;

const topicSchema = z.object({
  domain: domainSchema,
  concern: z.string().trim().min(10).max(300),
  choice: z.string().trim().min(10).max(300),
  query: z.string().trim().min(8).max(200),
});

export const explanationTopicsOutputSchema = z.object({
  topics: z.array(topicSchema).max(MAX_EXPLANATION_TOPICS),
});
export type ExplanationTopicsOutput = z.infer<typeof explanationTopicsOutputSchema>;

export const explanationTopicsValidators: Validator<
  ExplanationTopicsInput,
  ExplanationTopicsOutput
>[] = [
  (input, output) =>
    output.topics.flatMap((topic, i): Violation[] => {
      const missing =
        (topic.domain === 'TRAINING' && !input.training) ||
        (topic.domain === 'NUTRITION' && !input.nutrition);
      return missing
        ? [
            {
              path: `topics.${i}.domain`,
              message: `não há ${topic.domain === 'TRAINING' ? 'treino' : 'alimentação'} nesta entrega: explique só a parte entregue`,
            },
          ]
        : [];
    }),
  (_input, output) => {
    const concerns = output.topics.map((topic) => topic.concern.toLowerCase());
    return new Set(concerns).size === concerns.length
      ? []
      : [{ path: 'topics', message: 'um ponto por dúvida: junte os repetidos' }];
  },
];

export const explanationTopicsTask = defineAgentTask<
  ExplanationTopicsInput,
  ExplanationTopicsOutput
>({
  id: 'coordination.find_explanations',
  role: 'Coordenador dos especialistas de IA da MOVIVO. Você lê o protocolo que vai ser entregue e decide se algo nele precisa ser explicado ao aluno com base científica.',
  instructions: `Compare o protocolo recebido com o Estado do Aluno e aponte só os pontos em que o aluno pode estranhar ou discordar da escolha, e que a ciência explica.

Exemplos de pontos que pedem explicação:
- o aluno registrou dor e o protocolo mantém exercícios da região, com a dose de cautela nas notas;
- uma crença do aluno que os estudos contradizem (ex.: "não posso treinar quadríceps", "carboidrato à noite engorda");
- uma estratégia diferente do que o aluno pediu (ex.: quer ganhar massa e o caso pede déficit primeiro).

Regras:
1. topics vazio é o padrão: se nada do protocolo contraria o que o aluno disse, esperou ou acredita, não invente ponto. Escolha de estilo, preferência ou detalhe técnico não pede explicação.
2. No máximo ${MAX_EXPLANATION_TOPICS} pontos, do mais importante para o menos. Um ponto por dúvida.
3. concern: o que o aluno disse, pediu ou acredita, em uma frase (sem nome nem dado que identifique a pessoa).
4. choice: o que o protocolo faz diferente disso, em uma frase.
5. query: a busca na base científica, em português, curta e técnica, com o tema e o contexto (ex.: "exercício resistido na dor patelofemoral", "horário do carboidrato e perda de gordura"). Sem nome, idade exata nem dado pessoal.
6. Não repita ponto de "alreadyExplained": o aluno já recebeu essa explicação.
7. domain: TRAINING ou NUTRITION, só da parte presente na entrada.`,
  tier: 'REASONING',
  methodology: [],
  state: ['goals', 'restrictions', 'preferences', 'safety'],
  input: explanationTopicsInputSchema,
  output: explanationTopicsOutputSchema,
  validators: explanationTopicsValidators,
  maxCorrectionRounds: 1,
});

const evidenceSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  text: z.string(),
});

export const explanationMessageInputSchema = z.object({
  firstName: z.string().trim().min(1).max(60).nullable(),
  topics: z
    .array(
      topicSchema.extend({
        evidence: z.array(evidenceSchema).min(1).max(6),
      }),
    )
    .min(1)
    .max(MAX_EXPLANATION_TOPICS),
});
export type ExplanationMessageInput = z.infer<typeof explanationMessageInputSchema>;

export const explanationMessageOutputSchema = z.object({
  message: z.string().trim().min(80).max(MAX_GUIDANCE_CHARS),
  sourceIds: z.array(z.string().min(1)).min(1).max(12),
});
export type ExplanationMessageOutput = z.infer<typeof explanationMessageOutputSchema>;

const STUDY_PHRASE = /\b(?:estudos|pesquisas) (?:indicam|mostram|sugerem|apontam)\b/gi;

export const explanationMessageValidators: Validator<
  ExplanationMessageInput,
  ExplanationMessageOutput
>[] = [
  (_input, output) => outputLanguageViolations({ message: output.message }),
  (_input, output) => internalLanguageViolations({ message: output.message }),
  (input, output) => {
    const known = new Set(input.topics.flatMap((topic) => topic.evidence.map((e) => e.id)));
    return output.sourceIds.flatMap((id, i): Violation[] =>
      known.has(id)
        ? []
        : [{ path: `sourceIds.${i}`, message: 'cite só ids dos trechos de evidência recebidos' }],
    );
  },
  (_input, output) =>
    asAdvisory(
      (output.message.match(STUDY_PHRASE) ?? []).length > 1
        ? [
            {
              path: 'message',
              message:
                'diga "os estudos indicam" uma vez só; nos outros pontos, conte o que se sabe com outras palavras',
            },
          ]
        : [],
    ),
  (_input, output) =>
    output.message.includes('—')
      ? [
          {
            path: 'message',
            message: 'não use travessão: troque por vírgula, ponto ou dois-pontos',
          },
        ]
      : [],
];

export const explanationMessageTask = defineAgentTask<
  ExplanationMessageInput,
  ExplanationMessageOutput
>({
  id: 'coordination.explain_protocol',
  role: 'Especialista de comunicação da MOVIVO. Você explica ao aluno, pelo WhatsApp, por que o protocolo dele foi feito assim, com base no que os estudos mostram.',
  instructions: `Escreva UMA mensagem de WhatsApp para o aluno sobre os pontos recebidos, usando só os trechos de evidência de cada ponto.

Para cada ponto, nesta ordem e em linguagem simples:
1. o que os estudos indicam sobre o tema, sem citar autor, revista, ano ou percentual que não esteja no trecho;
2. o que isso muda no protocolo dele (a escolha feita);
3. como acompanhar no dia a dia (ex.: dor no máximo 3/10 durante o treino e no dia seguinte; se passar disso, reduzir a carga ou a amplitude e avisar aqui);
4. quando procurar um profissional de saúde (dor que piora, inchaço, falseio, formigamento, dor à noite ou em repouso).
O item 3 e o item 4 valem para pontos de dor ou de saúde; em pontos só de alimentação ou de estratégia, diga como o resultado vai ser acompanhado.

Regras:
- Tom acolhedor e seguro, frases curtas, sem jargão. Comece pelo primeiro nome se vier e vá direto ao que o aluno contou ou pediu ("concern"), que é o motivo da mensagem.
- Cite exercícios, alimentos, dias e números só como estão em "choice" e nos trechos. Não classifique exercício por conta própria (livre, complexo, arriscado).
- Com mais de um ponto, "os estudos indicam" aparece uma vez só: nos outros, conte o que se sabe com outras palavras.
- Diga que é o que os estudos indicam ("os estudos indicam o exercício bem dosado como a principal recomendação para dor no joelho como a sua"), nunca como certeza absoluta nem como promessa.
- Não diagnostique e não use as palavras diagnóstico, tratamento ou cura. Não prometa resultado.
- Não cite nomes de documentos nem diga "base de conhecimento". Não use travessão.
- Termine dizendo que a equipe acompanha a evolução e que ele pode responder aqui com qualquer dúvida.
- Até ${MAX_GUIDANCE_CHARS} caracteres. Pode separar em parágrafos.
- sourceIds: os ids dos trechos que sustentam a mensagem.
- ${STUDENT_TEXT_RULE}`,
  tier: 'REASONING',
  reasoningEffort: 'medium',
  methodology: [],
  state: [],
  input: explanationMessageInputSchema,
  output: explanationMessageOutputSchema,
  validators: explanationMessageValidators,
  maxCorrectionRounds: 2,
});

const METHODOLOGY_IN_EXPLANATION = `Metodologia recebida:
- Ela serve para explicar a escolha feita (item 2) e como acompanhar (item 3). Nunca a apresente como estudo: "os estudos indicam" sai só dos trechos de evidência.
- Use ao menos um trecho de evidência de cada ponto e ponha o id dele em sourceIds.
- Em ponto de dor, 3/10 é o alvo durante o treino e no dia seguinte. O número da metodologia para interromper o exercício é o ponto de parar na hora. Diga os dois sem misturar.`;

const EVERY_TOPIC_CITED: Validator<ExplanationMessageInput, ExplanationMessageOutput> = (
  input,
  output,
) =>
  input.topics.flatMap((topic, i): Violation[] =>
    topic.evidence.some(({ id }) => output.sourceIds.includes(id))
      ? []
      : [
          {
            path: 'sourceIds',
            message: `o ponto ${i + 1} não cita nenhum trecho de evidência: use ao menos um dos ids dele`,
          },
        ],
  );

const STUDY_SENTENCE = /\b(?:estudos?|pesquisas?|ci[eê]ncia)\b/i;
const numbersOf = (text: string) => text.match(/\d+(?:[.,]\d+)?/g) ?? [];

const STUDY_NUMBERS_FROM_EVIDENCE: Validator<ExplanationMessageInput, ExplanationMessageOutput> = (
  input,
  output,
) => {
  const known = new Set(
    input.topics.flatMap((topic) => topic.evidence.flatMap(({ text }) => numbersOf(text))),
  );
  const invented = output.message
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => STUDY_SENTENCE.test(sentence))
    .flatMap(numbersOf)
    .filter((number) => !known.has(number));
  return asAdvisory(
    invented.map((number) => ({
      path: 'message',
      message: `o número ${number} aparece em frase sobre estudos e não está nos trechos de evidência`,
    })),
  );
};

export function explanationDomains(
  topics: ExplanationMessageInput['topics'],
  modalities: readonly SessionModality[],
): MethodologyDomain[] {
  const about = (domain: z.infer<typeof domainSchema>) =>
    topics.some((topic) => topic.domain === domain);
  const coached = coachedModalitySchema.options.filter((modality) => modalities.includes(modality));
  return [
    ...(about('TRAINING')
      ? [...coached, ...(coached.length > 1 ? (['HYBRID'] as const) : []), 'SAFETY' as const]
      : []),
    ...(about('NUTRITION') ? (['NUTRITION'] as const) : []),
  ];
}

export function explanationWithMethodology(
  methodology: readonly MethodologyDomain[],
): AgentTask<ExplanationMessageInput, ExplanationMessageOutput> {
  return defineAgentTask({
    ...explanationMessageTask,
    instructions: `${explanationMessageTask.instructions}\n\n${METHODOLOGY_IN_EXPLANATION}`,
    methodology,
    validators: [...explanationMessageValidators, EVERY_TOPIC_CITED, STUDY_NUMBERS_FROM_EVIDENCE],
  });
}
