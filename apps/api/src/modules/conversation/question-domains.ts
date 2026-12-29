import type { MethodologyDomain } from '../../core/agents/agent-task';
import { fold } from '../planning/tasks/common';

export type QuestionTopic =
  'GENERAL' | 'TRAINING' | 'NUTRITION' | 'MOTIVATION' | 'HEALTH' | 'RECOVERY';

export const MAX_TRAINING_DOMAINS = 2;

const TRAINING_TERMS: readonly (readonly [MethodologyDomain, RegExp])[] = [
  ['HYROX', /\b(hyrox|estac(ao|oes)|sled|wall ?balls?|burpees?|skierg|sandbag|farmers?)\b/],
  [
    'RUNNING',
    /\b(corr(er|ida|idas|o|i|endo)|pace|ritmo|km|quilometros?|longao|tiros?|intervalados?|maratona|meia|5k|10k|21k|esteira|trote)\b/,
  ],
  [
    'STRENGTH',
    /\b(musculacao|series?|repeticoes|carga|agachamento|supino|levantamento|hipertrofia|academia|exercicios?|halteres?|barra|maquina|forca)\b/,
  ],
];

const DEFAULT_TRAINING: readonly MethodologyDomain[] = ['STRENGTH'];

const TOPIC_DOMAINS: Record<Exclude<QuestionTopic, 'TRAINING'>, readonly MethodologyDomain[]> = {
  GENERAL: [],
  NUTRITION: ['NUTRITION'],
  MOTIVATION: ['ADHERENCE'],
  HEALTH: ['RECOVERY', 'SAFETY'],
  RECOVERY: ['RECOVERY', 'SAFETY'],
};

const PRODUCT_TERMS =
  /\b(link|pagina|site|app|aplicativo|baixar|pdf|check-?in|cronometro|evolucao|como funciona|movivo|lembretes?|que horas chega|reavaliacao|(?:proximo|novo|fim do) ciclo|(?:acaba|termina|vence) (?:o |meu |esse |este )?(?:plano|protocolo|ciclo))\b/;

export function trainingDomainsOf(message: string): readonly MethodologyDomain[] {
  const folded = fold(message);
  const mentioned = TRAINING_TERMS.filter(([, pattern]) => pattern.test(folded)).map(
    ([domain]) => domain,
  );
  return mentioned.length > 0 ? mentioned.slice(0, MAX_TRAINING_DOMAINS) : DEFAULT_TRAINING;
}

export function questionDomains(
  topic: QuestionTopic,
  message: string,
): readonly MethodologyDomain[] {
  return topic === 'TRAINING' ? trainingDomainsOf(message) : TOPIC_DOMAINS[topic];
}

export function questionTopicOf(intent: string): QuestionTopic {
  if (intent === 'TRAINING_QUESTION') return 'TRAINING';
  if (intent === 'NUTRITION_QUESTION' || intent === 'FOOD_DIFFICULTY') return 'NUTRITION';
  if (intent === 'HEALTH_QUESTION') return 'HEALTH';
  return 'MOTIVATION';
}

export function asksAboutProduct(message: string): boolean {
  return PRODUCT_TERMS.test(fold(message));
}
