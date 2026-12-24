import { AgentTaskError } from '../../core/agents/agent-runner';
import type { QuestionTopic } from './question-domains';

export type AnswerHoldCause = 'GUARDRAIL' | 'NEEDS_PROFESSIONAL' | 'TECHNICAL' | 'SAFE_REPLY';

export type AnswerHoldDomain = 'TRAINING' | 'NUTRITION' | 'GENERAL';

export function holdDomainOf(topic: QuestionTopic): AnswerHoldDomain {
  if (topic === 'NUTRITION') return 'NUTRITION';
  return topic === 'HEALTH' || topic === 'GENERAL' ? 'GENERAL' : 'TRAINING';
}

export const ANSWER_HOLD_EVENT: Record<AnswerHoldCause, string> = {
  GUARDRAIL: 'answer_held_by_guardrail',
  NEEDS_PROFESSIONAL: 'answer_needs_professional',
  TECHNICAL: 'answer_technical_failure',
  SAFE_REPLY: 'answer_replaced_by_safe_reply',
};

export const NEEDS_PROFESSIONAL_SUMMARY =
  'Pergunta que exige profissional (medicamento, diagnóstico ou condição clínica).';

export function guardrailSummary(labels: readonly string[]): string {
  const named = labels.filter((label) => label.trim().length > 0);
  return named.length > 0
    ? `Resposta retida por regra de segurança dos profissionais (${named.join(', ')}).`
    : 'Resposta retida por regra de segurança dos profissionais.';
}

export function safeReplySummary(concerns: readonly string[]): string {
  return `A resposta do especialista tocou num ponto clínico e o aluno recebeu uma resposta segura no lugar (${concerns.join('; ')}). Responder a parte clínica por aqui.`;
}

export function technicalSummary(error: unknown): string {
  const reason =
    error instanceof AgentTaskError
      ? `a resposta não passou na validação depois das correções (${error.taskId})`
      : 'o fornecedor de IA não respondeu';
  return `Pergunta sem resposta por falha técnica: ${reason}. Responder o aluno por aqui; não é caso clínico.`;
}
