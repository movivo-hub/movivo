import type { CoachingActionType } from './schemas/coaching/coaching.schema';
import { SAFETY_SIGNAL_LABELS } from './schemas/methodology/domains';

export const ACTION_TYPE_NAMES: Readonly<Record<CoachingActionType, string>> = {
  PUBLISH_TRAINING_PLAN: 'publicar o protocolo de treino',
  PUBLISH_NUTRITION_PLAN: 'publicar o protocolo alimentar',
  PUBLISH_RACE_FUELING: 'publicar o protocolo de suplementação da prova',
  SUBSTITUTE_EXERCISE: 'trocar exercício',
  ADJUST_WEEKLY_VOLUME: 'ajustar o volume semanal',
  ADJUST_ENERGY_TARGET: 'ajustar a meta de energia',
  ADJUST_MEAL_GUIDANCE: 'ajustar a orientação de refeição',
  RESCHEDULE_WEEK: 'reorganizar a semana',
  ADD_SESSION: 'incluir um treino a mais na semana',
  SHORTEN_SESSION: 'encurtar a sessão',
  DEFINE_STRATEGY: 'definir a estratégia',
  RECORD_CONSTRAINT: 'registrar a disponibilidade da semana',
  RECORD_PREFERENCE: 'registrar uma preferência do aluno',
  ASK_STUDENT: 'perguntar ao aluno',
  SEND_MESSAGE: 'enviar mensagem ao aluno',
};

export function actionTypeName(type: string): string {
  return (ACTION_TYPE_NAMES as Record<string, string>)[type] ?? 'esta ação';
}

export const AUTONOMY_LEVEL_NAMES: Readonly<Record<string, string>> = {
  AUTO: 'automático',
  AUTO_WITH_LIMITS: 'automático dentro dos limites',
  ASK: 'pede revisão',
  ESCALATE: 'exige profissional',
};

export const SAFETY_SEVERITY_NAMES: Readonly<Record<string, string>> = {
  ATTENTION: 'atenção',
  URGENT: 'urgente',
  EMERGENCY: 'emergência',
};

export const SAFETY_SCOPE_NAMES: Readonly<Record<string, string>> = {
  TRAINING: 'treino',
  NUTRITION: 'alimentação',
  ALL: 'treino e alimentação',
};

export function safetySignalName(kind: string): string {
  return (SAFETY_SIGNAL_LABELS as Record<string, string>)[kind] ?? 'Sinal de segurança';
}

export const MESSAGE_FLOW_LABELS: Readonly<Record<string, string>> = {
  training: 'acompanhamento do treino',
  nutrition: 'acompanhamento da alimentação',
  workout: 'retorno do treino concluído',
  pain: 'orientação sobre dor',
  'pain-guidance': 'orientação sobre dor',
  missed: 'treino perdido',
  'missed-session': 'treino perdido',
  'meal-reminder': 'lembrete de refeição',
  'day-summary': 'resumo do dia da alimentação',
  'logging-gap': 'retomada dos registros de refeição',
  cycle: 'ciclo (fechamento, reavaliação ou ciclo menstrual)',
  silence: 'reaproximação do aluno em silêncio',
  nudge: 'lembrete de compromisso',
  'specialist-daily': 'recado diário dos especialistas',
  review: 'revisão semanal',
  'weekly-review': 'revisão semanal',
  'monthly-report': 'relatório mensal',
  exception: 'decisão da equipe',
  'workout-feedback': 'retorno do treino concluído',
};

export function messageFlowName(flow: string): string {
  return MESSAGE_FLOW_LABELS[flow] ?? 'mensagem dos agentes';
}

export const AGENT_APPROACH_LABELS: Readonly<Record<string, string>> = {
  WARM_CHECK_IN: 'contato acolhedor',
  REMOVE_FRICTION: 'tirar o que atrapalha',
  MINIMUM_VERSION: 'versão mínima do plano',
  RESET_GOAL: 'reajustar a meta',
  PERSONAL_TOUCH: 'contato pessoal',
  OPEN_DOOR: 'porta aberta para voltar',
  CHECK_IN: 'perguntar como foi',
  OFFER_REORGANIZE: 'oferecer reorganizar a semana',
  OFFER_SHORT_VERSION: 'oferecer uma versão curta',
  ENCOURAGE_NEXT: 'incentivar o próximo treino',
  SIMPLIFY: 'simplificar o registro',
  UNDERSTAND: 'entender o motivo',
  ADJUST_REMINDERS: 'ajustar os lembretes',
  REFRAME: 'mudar o enfoque',
};

const ENUM_TOKEN =
  /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b|\b(?:AUTO|ASK|ESCALATE|URGENT|EMERGENCY|ATTENTION)\b/g;

function tokenName(token: string): string | null {
  if (token in ACTION_TYPE_NAMES) return actionTypeName(token);
  if (token in SAFETY_SIGNAL_LABELS) return safetySignalName(token).toLocaleLowerCase('pt-BR');
  if (token in SAFETY_SEVERITY_NAMES) return SAFETY_SEVERITY_NAMES[token] ?? null;
  if (token in AUTONOMY_LEVEL_NAMES) return AUTONOMY_LEVEL_NAMES[token] ?? null;
  if (token in AGENT_APPROACH_LABELS) return AGENT_APPROACH_LABELS[token] ?? null;
  return null;
}

export function humanizeSystemText(text: string): string {
  return text
    .replace(
      /política de autonomia v(\d+): ([A-Z_]+) = ([A-Z_]+)/g,
      (_m, version: string, action: string, level: string) =>
        `política de autonomia (versão ${version}): ${actionTypeName(action)} é ${AUTONOMY_LEVEL_NAMES[level] ?? 'definido pela equipe'}`,
    )
    .replace(
      /sem política de autonomia publicada: ([A-Z_]+) = ([A-Z_]+)/g,
      (_m, action: string, level: string) =>
        `sem política publicada: ${actionTypeName(action)} segue o padrão conservador (${AUTONOMY_LEVEL_NAMES[level] ?? 'exige profissional'})`,
    )
    .replace(
      /Sinal de segurança: ([A-Z_]+) \(([A-Z_]+)\)/g,
      (_m, kind: string, severity: string) =>
        `Sinal de segurança: ${safetySignalName(kind)} (${SAFETY_SEVERITY_NAMES[severity] ?? 'atenção'})`,
    )
    .replace(/\(([A-Z][A-Z0-9_]+)\)/g, (match, token: string) => {
      const name = tokenName(token);
      return name ? `(${name})` : match;
    })
    .replace(
      /mensagem do fluxo ([a-z][a-z-]*) merece revisão/g,
      (_m, flow: string) => `mensagem de ${messageFlowName(flow)} merece revisão`,
    )
    .replace(ENUM_TOKEN, (token) => tokenName(token) ?? token)
    .replace(/\s*\(\s*\)/g, '')
    .replace(/([^.!?\s])\s+Proposta:/g, '$1. Proposta:')
    .replace(
      /([.!?]\s+)([a-zà-ú])/g,
      (_m, stop: string, letter: string) => `${stop}${letter.toLocaleUpperCase('pt-BR')}`,
    );
}
