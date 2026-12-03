import {
  formatRaceTime,
  type FuelingFeedback,
  type FuelingProtocolStage,
  type FuelingProtocolStatus,
  type FuelingTrialPlan,
  type FuelingTrialStatus,
  type NumberRange,
  type RaceAssessment,
  type RaceDataGap,
  type RacePriority,
  type RaceRisk,
  type RaceSource,
  type RaceStatus,
  type RaceTargetClassification,
  type ReferencePerformance,
  type TimeRange,
} from '@movivo/shared';

export const RACE_STATUS_LABEL: Readonly<Record<RaceStatus, string>> = {
  ACTIVE: 'Ativa',
  COMPLETED: 'Concluída',
  CANCELED: 'Cancelada',
};

export const RACE_PRIORITY_LABEL: Readonly<Record<RacePriority, string>> = {
  A: 'Prova-alvo (A)',
  B: 'Prova de apoio (B)',
  C: 'Prova de apoio (C)',
};

export const RACE_SOURCE_LABEL: Readonly<Record<RaceSource, string>> = {
  ANAMNESIS: 'Anamnese',
  WHATSAPP: 'WhatsApp',
  STAFF: 'Equipe',
};

export const CONFIDENCE_LABEL: Readonly<Record<RaceAssessment['confidence'], string>> = {
  LOW: 'Baixa',
  MEDIUM: 'Média',
  HIGH: 'Alta',
};

export const RACE_RISK_LABEL: Readonly<Record<RaceRisk, string>> = {
  ACTIVE_PAIN_OR_INJURY: 'Dor ou lesão ativa',
  SAFETY_SIGNAL: 'Sinal de segurança aberto',
  VOLUME_JUMP: 'Salto grande de volume semanal',
  LOW_CONSISTENCY: 'Pouca constância nos treinos de corrida',
  NO_RUNNING_BASE: 'Sem base de corrida',
  AGE_RECOVERY: 'Recuperação mais lenta pela idade',
  HEAT: 'Calor no dia da prova',
};

export const GAP_COLLECT_LABEL: Readonly<Record<RaceDataGap['collectBy'], string>> = {
  ASK: 'perguntar ao aluno',
  TEST_SESSION: 'teste de calibração no treino',
  FUELING_TRIAL: 'teste de suplementação',
  WEARABLE: 'relógio/Strava',
  CHECK_IN: 'check-in',
};

export const GAP_IMPORTANCE_LABEL: Readonly<Record<RaceDataGap['importance'], string>> = {
  ESSENTIAL: 'essencial',
  USEFUL: 'útil',
};

export const REFERENCE_SOURCE_LABEL: Readonly<Record<ReferencePerformance['source'], string>> = {
  DECLARED: 'informada pelo aluno',
  EXECUTION: 'treino registrado',
  RACE_RESULT: 'resultado de prova',
  TEST: 'teste de calibração',
};

export const FUELING_STATUS_LABEL: Readonly<Record<FuelingProtocolStatus, string>> = {
  PENDING_REVIEW: 'Em revisão do nutricionista',
  ACTIVE: 'Liberado ao aluno',
  SUPERSEDED: 'Substituído por versão nova',
  REJECTED: 'Recusado',
};

export const FUELING_STAGE_LABEL: Readonly<Record<FuelingProtocolStage, string>> = {
  INITIAL: 'Inicial',
  FINAL: 'Final',
};

export const TRIAL_STATUS_LABEL: Readonly<Record<FuelingTrialStatus, string>> = {
  PLANNED: 'Planejado',
  DONE: 'Feito',
  SKIPPED: 'Não feito',
};

export const TRIAL_SESSION_LABEL: Readonly<Record<FuelingTrialPlan['session'], string>> = {
  LONG: 'Longão',
  QUALITY: 'Treino de qualidade',
};

export const FOLLOWED_PLAN_LABEL: Readonly<Record<FuelingFeedback['followedPlan'], string>> = {
  FULL: 'Seguiu o plano',
  PARTIAL: 'Seguiu em parte',
  NO: 'Não seguiu',
};

export function classificationTone(classification: RaceTargetClassification): {
  tone: 'positive' | 'neutral' | 'attention' | 'quiet';
  variant: 'dot' | 'solid';
} {
  switch (classification) {
    case 'PROBABLE':
      return { tone: 'positive', variant: 'dot' };
    case 'POSSIBLE':
      return { tone: 'neutral', variant: 'dot' };
    case 'IMPROBABLE':
      return { tone: 'attention', variant: 'dot' };
    case 'INCOMPATIBLE':
      return { tone: 'attention', variant: 'solid' };
    default:
      return { tone: 'quiet', variant: 'dot' };
  }
}

const dateOnly = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' });
const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

export function raceDate(date: string): string {
  return dateOnly.format(new Date(`${date}T12:00:00Z`));
}

export function raceDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

export function num(value: number, digits = 1): string {
  return value.toLocaleString('pt-BR', { maximumFractionDigits: digits });
}

export function rangeText(range: NumberRange, unit = ''): string {
  const text = range.min === range.max ? num(range.min) : `${num(range.min)}–${num(range.max)}`;
  return unit ? `${text} ${unit}` : text;
}

export function timeRangeText(range: TimeRange): string {
  return range.fastSeconds === range.slowSeconds
    ? formatRaceTime(range.fastSeconds)
    : `${formatRaceTime(range.fastSeconds)} a ${formatRaceTime(range.slowSeconds)}`;
}

export function perHourText(values: {
  carbGPerHour: number;
  fluidMlPerHour: number;
  sodiumMgPerHour: number;
}): string {
  return `${num(values.carbGPerHour)} g/h de carboidrato · ${num(values.fluidMlPerHour)} ml/h de líquido · ${num(values.sodiumMgPerHour)} mg/h de sódio`;
}
