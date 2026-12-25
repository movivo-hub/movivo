import type { CheckInAnswers, CheckInQuestion } from '@movivo/shared';

import { fold } from '../planning/tasks/common';
import { painLevelKey, painLevelQuestion, type PainFollowUpRegion } from './pain-follow-up';

export interface CheckInSignals {
  adherenceRate: number | null;
  lowAdherenceRate: number;
  strengthSessionsLastWeek: number;
  rpeAbovePlanned: number | null;
  foodLogDaysLast7: number;
  hasNutritionPlan: boolean;
  daysSinceWeight: number | null;
  painRegions?: readonly PainFollowUpRegion[];
}

const MAX_QUESTIONS = 12;

export const FOOD_WEEK_OPTIONS = {
  'Segui o plano em quase todas as refeições': 'ON_TRACK',
  'Segui na maioria dos dias, com algumas escapadas': 'ON_TRACK',
  'Consegui seguir só em alguns dias': 'PARTIAL',
  'Nesta semana não consegui seguir': 'OFF',
  'Segui o plano': 'ON_TRACK',
  'Segui quase sempre': 'ON_TRACK',
  'Segui pouco': 'PARTIAL',
  'Quase nada': 'OFF',
} as const satisfies Record<string, 'ON_TRACK' | 'PARTIAL' | 'OFF'>;

const FOOD_WEEK_CHOICES = Object.keys(FOOD_WEEK_OPTIONS).slice(0, 4);

export function foodWeekOf(answers: CheckInAnswers): 'ON_TRACK' | 'PARTIAL' | 'OFF' | null {
  const answer = answers.food_week;
  return typeof answer === 'string' && answer in FOOD_WEEK_OPTIONS
    ? FOOD_WEEK_OPTIONS[answer as keyof typeof FOOD_WEEK_OPTIONS]
    : null;
}

export function stressOf(answers: CheckInAnswers): number | null {
  const scale = (value: unknown) =>
    typeof value === 'number' && value >= 1 && value <= 5 ? Math.round(value) : null;
  const calm = scale(answers.calm);
  return calm === null ? scale(answers.stress) : 6 - calm;
}

const CHANGE_REQUEST = 'help_with';

const NOTHING_TO_CHANGE =
  /^(n|nao|nada|nenhuma?|(nenhuma?|sem) (alterac|mudanc)\w+|(nao|nada) (por enquanto|no momento|agora)|(por enquanto|no momento|agora) (nao|nada)|nao (precisa|preciso|quero)( mudar| alterar)?( nada)?|((esta|ta) )?(tudo )?(bom|otimo|certo|perfeito|ok|bem|excelente)( assim)?|obrigad[oa]|(pode )?(manter|mantem|continuar|continua|seguir|segue)( assim)?)$/;

export function changeRequestOf(
  questions: readonly CheckInQuestion[],
  answers: CheckInAnswers,
): { question: string; text: string } | null {
  const question = questions.find(({ key }) => key === CHANGE_REQUEST)?.prompt;
  const answer = answers[CHANGE_REQUEST];
  if (!question || typeof answer !== 'string') return null;
  const clauses = fold(answer)
    .split(/[^a-z0-9 ]+/)
    .map((clause) => clause.trim())
    .filter(Boolean);
  return clauses.every((clause) => NOTHING_TO_CHANGE.test(clause))
    ? null
    : { question, text: answer.trim() };
}

const PAIN_REGIONS = [
  'Ombro',
  'Cotovelo ou punho',
  'Lombar ou coluna',
  'Quadril',
  'Joelho',
  'Tornozelo ou pé',
  'Outra região',
];

export function composeQuestions(signals: CheckInSignals): CheckInQuestion[] {
  const questions: CheckInQuestion[] = [
    {
      key: 'energy',
      prompt: 'Como está a sua energia nesta semana? (1 = muito baixa, 5 = ótima)',
      type: 'SCALE_1_5',
      reason: 'Base de toda semana: calibra o volume da próxima.',
    },
    {
      key: 'sleep',
      prompt: 'Como foi o seu sono? (1 = péssimo, 5 = ótimo)',
      type: 'SCALE_1_5',
      reason: 'Sono ruim muda a recuperação e o que dá para pedir.',
    },
    {
      key: 'calm',
      prompt: 'E a sua tranquilidade? (1 = muito estressado, 5 = tranquilo)',
      type: 'SCALE_1_5',
      reason: 'Estresse alto pesa na recuperação e na constância.',
    },
    {
      key: 'motivation',
      prompt: 'Como está a sua disposição e motivação? (1 = pouco motivado, 5 = muito motivado)',
      type: 'SCALE_1_5',
      reason: 'Motivação em queda antecede perda de constância.',
    },
    {
      key: 'next_week',
      prompt: 'Como vai ser a sua próxima semana?',
      type: 'CHOICE',
      options: [
        'Semana normal',
        'Semana corrida',
        'Vou viajar',
        'Tenho um compromisso importante',
        'Não sei ainda',
      ],
      reason: 'Permite ajustar o plano antes de a rotina apertar.',
    },
    {
      key: 'pain',
      prompt: 'Sentiu alguma dor ou desconforto que te preocupou nesta semana?',
      type: 'YES_NO',
      reason: 'Pergunta de segurança, sempre presente.',
    },
    {
      key: 'pain_where',
      prompt: 'Onde foi?',
      type: 'CHOICE',
      options: PAIN_REGIONS,
      showIf: { key: 'pain', equals: true },
      reason: 'Localiza a dor para o especialista de recuperação.',
    },
    {
      key: 'win',
      prompt: 'Durante esta semana, teve alguma conquista da qual você se orgulha? (opcional)',
      type: 'TEXT',
      reason: 'Registra conquistas e ajuda a acompanhar de perto.',
    },
    {
      key: CHANGE_REQUEST,
      prompt: `Para a próxima semana, você gostaria que fizéssemos alguma alteração no seu protocolo de ${signals.hasNutritionPlan ? 'treino ou dieta' : 'treino'}? (opcional)`,
      type: 'TEXT',
      reason: 'Deixa o aluno pedir o que precisa.',
    },
  ];

  const painRegions = signals.painRegions ?? [];
  questions.push(...painRegions.map(painLevelQuestion));

  if (signals.adherenceRate !== null && signals.adherenceRate < signals.lowAdherenceRate) {
    questions.push({
      key: 'barrier',
      prompt: 'O que mais atrapalhou os treinos nas últimas semanas?',
      type: 'CHOICE',
      options: [
        'Falta de tempo',
        'Cansaço',
        'Sem motivação',
        'Dor ou desconforto',
        'Mudança na rotina',
        'Outro motivo',
      ],
      reason: `Adesão de ${Math.round(signals.adherenceRate * 100)}% nas últimas 4 semanas.`,
    });
  }
  if (signals.rpeAbovePlanned !== null && Math.abs(signals.rpeAbovePlanned) >= 1.5) {
    questions.push({
      key: 'intensity_feel',
      prompt: 'Como você sentiu a intensidade dos treinos?',
      type: 'CHOICE',
      options: ['Leve demais', 'No ponto', 'Pesado demais'],
      reason:
        signals.rpeAbovePlanned > 0
          ? 'Esforço percebido acima do previsto.'
          : 'Esforço percebido abaixo do previsto.',
    });
  }
  if (signals.strengthSessionsLastWeek > 0) {
    questions.push({
      key: 'soreness',
      prompt: 'Como está o seu corpo depois dos treinos de força? (1 = muito dolorido, 5 = ótimo)',
      type: 'SCALE_1_5',
      reason: 'Houve treino de força na semana.',
    });
  }
  if (signals.hasNutritionPlan) {
    questions.push({
      key: 'food_week',
      prompt: 'Como foi a alimentação na semana, em relação ao plano?',
      type: 'CHOICE',
      options: FOOD_WEEK_CHOICES,
      reason: 'Base do acompanhamento nutricional.',
    });
  }
  if (signals.hasNutritionPlan && signals.foodLogDaysLast7 < 3) {
    questions.push({
      key: 'food_difficulty',
      prompt: 'O que dificulta registrar ou seguir a alimentação?',
      type: 'CHOICE',
      options: [
        'Esqueço de registrar',
        'Dá trabalho',
        'Rotina muda muito',
        'Não gosto do plano',
        'Outro motivo',
      ],
      reason: `Só ${signals.foodLogDaysLast7} dia(s) com refeição registrada na semana.`,
    });
  }
  questions.push({
    key: 'weight_kg',
    prompt: 'Quanto você pesa hoje, em kg? (de manhã, em jejum, se puder; opcional)',
    type: 'NUMBER',
    reason:
      signals.daysSinceWeight === null
        ? 'Primeira pesagem: ponto de partida da evolução.'
        : `Pesagem semanal (última há ${signals.daysSinceWeight} dia(s)): base da leitura de evolução.`,
  });

  const priority = [
    'pain',
    'pain_where',
    ...painRegions.map((pain) => painLevelKey(pain.region)),
    'weight_kg',
    'energy',
    'sleep',
    'calm',
    'motivation',
    'barrier',
    'intensity_feel',
    'soreness',
    'food_week',
    'food_difficulty',
    'next_week',
    'win',
    CHANGE_REQUEST,
  ];
  return [...questions]
    .sort((a, b) => priority.indexOf(a.key) - priority.indexOf(b.key))
    .slice(0, MAX_QUESTIONS);
}

export class AnswerError extends Error {}

export function validateAnswers(
  questions: readonly CheckInQuestion[],
  answers: Record<string, number | boolean | string>,
): void {
  const keys = new Set(questions.map((q) => q.key));
  for (const key of Object.keys(answers)) {
    if (!keys.has(key)) throw new AnswerError(`resposta para pergunta desconhecida: ${key}`);
  }
  for (const question of questions) {
    if (question.showIf && answers[question.showIf.key] !== question.showIf.equals) {
      if (answers[question.key] !== undefined) {
        throw new AnswerError(`${question.key}: só se responde quando ${question.showIf.key} pede`);
      }
      continue;
    }
    const answer = answers[question.key];
    const optional = question.type === 'TEXT' || question.key === 'weight_kg';
    if (answer === undefined) {
      if (optional) continue;
      throw new AnswerError(`falta responder: ${question.key}`);
    }
    switch (question.type) {
      case 'SCALE_1_5':
        if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 1 || answer > 5) {
          throw new AnswerError(`${question.key}: use um número de 1 a 5`);
        }
        break;
      case 'YES_NO':
        if (typeof answer !== 'boolean')
          throw new AnswerError(`${question.key}: responda sim ou não`);
        break;
      case 'CHOICE':
        if (typeof answer !== 'string' || !question.options?.includes(answer)) {
          throw new AnswerError(`${question.key}: escolha uma das opções`);
        }
        break;
      case 'NUMBER':
        if (typeof answer !== 'number' || !Number.isFinite(answer) || answer < 30 || answer > 300) {
          throw new AnswerError(`${question.key}: número fora da faixa plausível`);
        }
        break;
      case 'TEXT':
        if (typeof answer !== 'string' || answer.length > 1_000) {
          throw new AnswerError(`${question.key}: texto longo demais`);
        }
        break;
    }
  }
}
