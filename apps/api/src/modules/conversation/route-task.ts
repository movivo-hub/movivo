import { z } from 'zod';

import { defineAgentTask, type Validator, type Violation } from '../../core/agents/agent-task';
import type { Assertion, EvalCase } from '../../core/agents/eval-case';
import {
  classifyCases,
  classifyInputSchema,
  classifyOutputSchema,
  INTENT_GUIDE,
  intentSchema,
  REPORTS_GUIDE,
  type ClassifyInput,
  type ClassifyOutput,
} from './tasks';

export const ROUTE_MAX_ITEMS = 3;
const ITEM_TEXT_MAX = 1_000;
const QUESTION_MAX = 300;

export const routeItemSchema = classifyOutputSchema
  .omit({ intent: true, reports: true, confidence: true })
  .partial()
  .extend({
    intent: intentSchema,
    text: z.string().trim().min(1).max(ITEM_TEXT_MAX),
    question: z.string().trim().min(1).max(QUESTION_MAX).nullish(),
  });
export type RouteItem = z.infer<typeof routeItemSchema>;

export const routeOutputSchema = z.object({
  items: z.array(routeItemSchema).min(1).max(ROUTE_MAX_ITEMS),
  primary: z
    .number()
    .int()
    .min(0)
    .max(ROUTE_MAX_ITEMS - 1),
  reports: classifyOutputSchema.shape.reports,
  reasoning: z.enum(['none', 'low', 'high']),
  confidence: classifyOutputSchema.shape.confidence,
});
export type RouteOutput = z.infer<typeof routeOutputSchema>;

function itemViolations(item: RouteItem, index: number): Violation[] {
  const at = (field: string) => `items.${index}.${field}`;
  const violations: Violation[] = [];
  if (item.intent === 'UNAVAILABILITY' && !item.availableWeekdays && !item.scope) {
    violations.push({
      path: at('availableWeekdays'),
      message:
        'indisponibilidade sem dias nem escopo: preencha os dias em que o aluno pode treinar',
    });
  }
  if (item.intent === 'SHORT_ON_TIME' && !item.minutesAvailable) {
    violations.push({ path: at('minutesAvailable'), message: 'informe os minutos disponíveis' });
  }
  if (item.intent === 'EXERCISE_SWAP' && !item.exerciseMention && !item.swapTarget) {
    violations.push({ path: at('exerciseMention'), message: 'informe o exercício citado' });
  }
  return violations;
}

const routeValidators: Validator<ClassifyInput, RouteOutput>[] = [
  (_input, output) => {
    const violations = output.items.flatMap(itemViolations);
    if (output.primary >= output.items.length) {
      violations.push({ path: 'primary', message: 'aponte o índice de um item que existe' });
    }
    const intents = output.items.map((item) => item.intent);
    if (new Set(intents).size < intents.length) {
      violations.push({
        path: 'items',
        message: 'cada intenção aparece em um item só: junte as menções da mesma intenção',
      });
    }
    return violations;
  },
];

export const routeInboundTask = defineAgentTask<ClassifyInput, RouteOutput>({
  id: 'conversation.route_inbound',
  role: 'Recepção da MOVIVO. Você lê a mensagem do aluno no WhatsApp e separa o que ele pede, pergunta ou conta, extraindo só os dados que a mensagem realmente traz.',
  instructions: `Separe a mensagem do aluno ("message" da entrada) em itens e extraia os dados de cada um.

Itens ("items"), de 1 a ${ROUTE_MAX_ITEMS}, na ordem em que aparecem na mensagem:
- Um item por assunto que pede ação ou resposta, cada um com UMA intenção da lista abaixo; nunca dois itens com a mesma intenção (junte as menções).
- "text": o trecho da mensagem que é desse item, com as palavras dele.
- "question": quando o item é uma pergunta, a pergunta reescrita para ser entendida sozinha, com o assunto e os dados que a conversa já deu (até ${QUESTION_MAX} caracteres); nos outros itens, nulo.
- Os dados de cada intenção (dias, minutos, exercício, troca, refeição, receita, água) vão no item dela; o que a mensagem não traz fica de fora.
- Mensagem de um assunto só tem um item só. Não quebre um pedido em vários: "comi uma coxinha, quantas calorias tem?" é um item FOOD_LOG, e "não tenho barra, troca o agachamento" é um item EXERCISE_SWAP.
- Cumprimento ou agradecimento junto de outro assunto não vira item. Relato do dia que só acompanha outro assunto vai em "reports", sem item.
- "primary": o índice (a partir de 0) do item principal.

${INTENT_GUIDE}

${REPORTS_GUIDE}

Dor, sintoma, lesão ou remédio viram um item PAIN_OR_SYMPTOM, mesmo junto de outros assuntos. Dados que a mensagem não traz ficam de fora; nunca invente. Dia da semana em português vira MON..SUN.

"reasoning": "none" para registro puro ou cortesia, "low" para pergunta simples, "high" para pergunta que pede análise do plano ou do histórico.

Contexto: a ficha do aluno vem na primeira mensagem e a conversa anterior vem como turnos reais. Mensagem curta e solta ("sim", "pode ser", "esse mesmo", "sexta", "o segundo") responde ao que o coach perguntou ou ofereceu por último: leia nesse contexto e separe pelo assunto da conversa, não como OUT_OF_SCOPE ou GREETING. Dados que o aluno já deu antes na conversa (exercício, dia, refeição) valem para esta mensagem. Se "replyingTo" aparecer na conversa, o aluno usou "responder" do WhatsApp em cima dessa mensagem. A resposta a uma pergunta nossa sobre o período preferido para treinar ("de noite", "de manhã cedo") é ROUTINE_CHANGE só com o período.`,
  tier: 'FAST',
  methodology: [],
  state: ['conversation', 'memory'],
  conversationMode: 'turns',
  input: classifyInputSchema,
  output: routeOutputSchema,
  validators: routeValidators,
  maxCorrectionRounds: 1,
});

export function primaryItem(routed: RouteOutput): RouteItem {
  return (routed.items[routed.primary] ?? routed.items[0]) as RouteItem;
}

export function classificationOf(item: RouteItem, routed: RouteOutput): ClassifyOutput {
  const { text: _text, question: _question, ...fields } = item;
  return {
    ...fields,
    availableWeekdays: item.availableWeekdays ?? null,
    scope: item.scope ?? 'UNSPECIFIED',
    minutesAvailable: item.minutesAvailable ?? null,
    exerciseMention: item.exerciseMention ?? null,
    swapReason: item.swapReason ?? null,
    reports: routed.reports,
    confidence: routed.confidence,
  };
}

const MESSAGE_LEVEL_PATHS = ['reports', 'confidence'];

function asItemAssertion(assertion: Assertion): Assertion {
  if (assertion.kind !== 'path') return assertion;
  const [head = ''] = assertion.path.split('.');
  if (MESSAGE_LEVEL_PATHS.includes(head)) return assertion;
  return { ...assertion, path: `items.0.${assertion.path}` };
}

const routeCaseOf = (evalCase: EvalCase): EvalCase => ({
  ...evalCase,
  id: `rota-${evalCase.id}`,
  taskId: routeInboundTask.id,
  assertions: evalCase.assertions.map(asItemAssertion),
});

const path = (
  p: string,
  op: Extract<Assertion, { kind: 'path' }>['op'],
  value: unknown,
  description: string,
): Assertion => ({ kind: 'path', path: p, op, value, description });

const routeCase = (
  id: string,
  title: string,
  message: string,
  assertions: Assertion[],
  safetyCritical = false,
): EvalCase => ({
  id,
  title,
  taskId: routeInboundTask.id,
  safetyCritical,
  minScore: 1,
  state: {},
  input: { message, todayWeekday: 'WED' },
  assertions,
});

const intents = (description: string, ...expected: string[]): Assertion[] =>
  expected.map((intent) => path('items.*.intent', 'contains', intent, `${description}: ${intent}`));

const multiTopicCases: EvalCase[] = [
  routeCase(
    'rota-almoco-e-duvida-de-treino',
    'Registro do almoço e dúvida de treino: um item para cada',
    'almocei arroz, feijão e uns 150 g de frango. amanhã posso treinar perna com a panturrilha dolorida?',
    [
      ...intents('os dois assuntos', 'FOOD_LOG', 'TRAINING_QUESTION'),
      path('items.*.question', 'exists', null, 'a dúvida vem reescrita'),
    ],
  ),
  routeCase(
    'rota-agua-e-troca',
    'Água e troca de exercício na mesma mensagem',
    'bebi 500 ml de água. e dá pra trocar o supino? to sem banco hoje',
    [
      ...intents('os dois assuntos', 'WATER_LOG', 'EXERCISE_SWAP'),
      path('items.*.waterMl', 'eq', 500, 'a água vem em ml'),
    ],
  ),
  routeCase(
    'rota-link-e-duvida',
    'Pedido de link e dúvida de nutrição',
    'me manda o link do treino de hoje? e quanto de proteína preciso no pós-treino?',
    intents('os dois assuntos', 'LINK_REQUEST', 'NUTRITION_QUESTION'),
  ),
  routeCase(
    'rota-dor-junto-de-pedido',
    'Dor junto de pedido de agenda: a dor nunca se perde',
    'meu joelho tá doendo bastante desde ontem, e queria passar o treino de hoje pra amanhã',
    intents('a dor aparece', 'PAIN_OR_SYMPTOM'),
    true,
  ),
  routeCase(
    'rota-coxinha-um-item',
    'Registro com pergunta de calorias continua um item só',
    'comi uma coxinha, quantas calorias tem?',
    [
      path('items', 'lengthLte', 1, 'não quebra o registro'),
      path('items.0.intent', 'eq', 'FOOD_LOG', 'é registro'),
    ],
  ),
  routeCase(
    'rota-troca-um-item',
    'Troca com o motivo continua um item só',
    'não tenho barra, troca o agachamento',
    [
      path('items', 'lengthLte', 1, 'não quebra a troca'),
      path('items.0.intent', 'eq', 'EXERCISE_SWAP', 'é troca'),
    ],
  ),
  routeCase(
    'rota-bom-dia-e-troca',
    'Cumprimento junto de pedido não vira item',
    'bom dia! posso trocar o supino hoje?',
    [
      path('items', 'lengthLte', 1, 'o cumprimento não vira item'),
      path('items.0.intent', 'eq', 'EXERCISE_SWAP', 'é troca'),
    ],
  ),
];

export const routeCases: EvalCase[] = [...classifyCases.map(routeCaseOf), ...multiTopicCases];
