import {
  ACTION_DOMAIN,
  NON_BLOCKING_SIGNAL_KINDS,
  type AutonomyLevel,
  type CoachingAction,
  type CoachingDomain,
  type DecisionVerdict,
  type SafetyScope,
  type SafetySeverity,
  type SafetySignalKind,
  type Uncertainty,
} from '@movivo/shared';

export interface AutonomyPolicy {
  version: number;
  documentId: string;
  byAction: Partial<Record<CoachingAction['type'], { level: AutonomyLevel; limit: number }>>;
  highUncertainty: 'ASK' | 'ESCALATE';
  onLimitExceeded: 'ASK' | 'ESCALATE';
}

export interface PolicyContext {
  activeSignals: readonly { kind: string; severity: SafetySeverity; scope: SafetyScope }[];
  uncertainty: Uncertainty;
  reviewRequested: boolean;
  sessionPlannedMinutes?: number;
  extraSessionsThisWeek?: number;
  requiresProfessionalReview?: boolean;
  clinicalNutritionReview?: boolean;
}

export interface PolicyVerdict {
  verdict: DecisionVerdict;
  reasons: string[];
  policyVersion: number | null;
}

const SUSPENDED_BY_SCOPE: Readonly<Record<SafetyScope, readonly CoachingDomain[]>> = {
  TRAINING: ['TRAINING', 'GOALS'],
  NUTRITION: ['NUTRITION', 'GOALS'],
  ALL: ['TRAINING', 'NUTRITION', 'GOALS', 'SCHEDULE'],
};

const CONSERVATIVE_LEVEL: Readonly<Record<CoachingDomain, AutonomyLevel>> = {
  TRAINING: 'ESCALATE',
  NUTRITION: 'ESCALATE',
  GOALS: 'ESCALATE',
  SCHEDULE: 'ESCALATE',
  STATE: 'AUTO',
  COMMUNICATION: 'AUTO',
};

const UNPUBLISHED_ACTION_DEFAULTS: Partial<
  Record<CoachingAction['type'], { level: AutonomyLevel; limit: number }>
> = {
  ADD_SESSION: { level: 'AUTO_WITH_LIMITS', limit: 1 },
  PUBLISH_RACE_FUELING: { level: 'AUTO', limit: 0 },
};

const REVIEW_HOLD_DOMAINS: readonly CoachingDomain[] = ['TRAINING', 'NUTRITION', 'GOALS'];
export const REVIEW_REQUEST_HOLD_MS = 24 * 60 * 60 * 1000;

export function isPlanPublication(action: CoachingAction): boolean {
  return action.type === 'PUBLISH_TRAINING_PLAN' || action.type === 'PUBLISH_NUTRITION_PLAN';
}

export function isPlanSubstitution(action: CoachingAction): boolean {
  return action.type === 'SUBSTITUTE_EXERCISE' && action.scope === 'PLAN';
}

export function hasAutoRelease(action: CoachingAction): boolean {
  return (
    isPlanPublication(action) ||
    isPlanSubstitution(action) ||
    action.type === 'PUBLISH_RACE_FUELING'
  );
}

export function isProtocolChange(action: CoachingAction): boolean {
  return (
    hasAutoRelease(action) ||
    action.type === 'ADJUST_WEEKLY_VOLUME' ||
    action.type === 'ADJUST_ENERGY_TARGET' ||
    action.type === 'ADJUST_MEAL_GUIDANCE'
  );
}

const INTERNAL_ACTIONS: ReadonlySet<CoachingAction['type']> = new Set(['DEFINE_STRATEGY']);

function withinLimit(
  action: CoachingAction,
  limit: number,
  context: PolicyContext,
): { ok: boolean; detail: string } | null {
  switch (action.type) {
    case 'RESCHEDULE_WEEK':
      return {
        ok: action.dropped.length <= limit,
        detail: `${action.dropped.length} sessão(ões) fora da semana (limite ${limit})`,
      };
    case 'ADD_SESSION': {
      if (context.extraSessionsThisWeek === undefined) {
        return { ok: false, detail: 'treinos extras da semana desconhecidos' };
      }
      const total = context.extraSessionsThisWeek + 1;
      return {
        ok: total <= limit,
        detail: `${total} treino(s) a mais na semana (limite ${limit})`,
      };
    }
    case 'SHORTEN_SESSION': {
      if (!context.sessionPlannedMinutes) {
        return { ok: false, detail: 'duração prevista da sessão desconhecida' };
      }
      const reduction = Math.round(
        (1 - action.targetMinutes / context.sessionPlannedMinutes) * 100,
      );
      return { ok: reduction <= limit, detail: `redução de ${reduction}% (limite ${limit}%)` };
    }
    case 'ADJUST_WEEKLY_VOLUME':
      return {
        ok: Math.abs(action.percentChange) <= limit,
        detail: `variação de ${action.percentChange}% (limite ${limit}%)`,
      };
    case 'ADJUST_ENERGY_TARGET':
      return {
        ok: Math.abs(action.deltaKcal) <= limit,
        detail: `ajuste de ${action.deltaKcal} kcal/dia (limite ${limit})`,
      };
    default:
      return null;
  }
}

function fromLevel(level: AutonomyLevel): DecisionVerdict {
  if (level === 'ASK') return 'ASK';
  if (level === 'ESCALATE') return 'ESCALATE';
  return 'EXECUTE';
}

export function evaluateAction(
  action: CoachingAction,
  context: PolicyContext,
  policy: AutonomyPolicy | null,
): PolicyVerdict {
  const domain = ACTION_DOMAIN[action.type];
  const policyVersion = policy?.version ?? null;
  const verdict = (value: DecisionVerdict, ...reasons: string[]): PolicyVerdict => ({
    verdict: value,
    reasons,
    policyVersion,
  });

  const isSafetyMessage = action.type === 'SEND_MESSAGE' && action.purpose === 'SAFETY';
  const emergency = context.activeSignals.find((s) => s.severity === 'EMERGENCY');
  if (emergency && !isSafetyMessage) {
    return verdict(
      'BLOCK',
      `sinal de emergência ativo (${emergency.kind}): só a orientação de segurança sai`,
    );
  }

  const internal = INTERNAL_ACTIONS.has(action.type) || hasAutoRelease(action);
  const suspending = internal
    ? undefined
    : context.activeSignals.find(
        (s) =>
          s.severity !== 'ATTENTION' &&
          !NON_BLOCKING_SIGNAL_KINDS.includes(s.kind as SafetySignalKind) &&
          SUSPENDED_BY_SCOPE[s.scope].includes(domain),
      );
  if (suspending) {
    return verdict(
      'ESCALATE',
      `sinal de segurança ativo (${suspending.kind}) suspende ações automáticas de ${domain}`,
    );
  }

  if (context.reviewRequested && !internal && REVIEW_HOLD_DOMAINS.includes(domain)) {
    return verdict('ESCALATE', 'o aluno pediu revisão humana: mudanças no plano aguardam a equipe');
  }

  const configured = policy
    ? (policy.byAction[action.type] ?? UNPUBLISHED_ACTION_DEFAULTS[action.type])
    : undefined;
  const level: AutonomyLevel = configured?.level ?? CONSERVATIVE_LEVEL[domain];
  const reasons: string[] = [
    policy
      ? `política de autonomia v${policy.version}: ${action.type} = ${level}`
      : `sem política de autonomia publicada: ${action.type} = ${level} (padrão conservador)`,
  ];
  let result = fromLevel(level);

  if (level === 'AUTO_WITH_LIMITS' && policy && configured) {
    const check = withinLimit(action, configured.limit, context);
    if (check) {
      reasons.push(check.detail);
      if (!check.ok) result = policy.onLimitExceeded;
    }
  }

  if (hasAutoRelease(action)) {
    if (context.uncertainty === 'HIGH') reasons.push('o agente declarou incerteza alta');
    if (context.requiresProfessionalReview && result !== 'BLOCK') {
      reasons.push('PAR-Q de risco: revisão obrigatória do profissional antes do envio');
      result = 'ESCALATE';
    } else if (context.clinicalNutritionReview && result !== 'BLOCK') {
      reasons.push('caso clínico: o nutricionista revisa e libera o protocolo da prova');
      result = 'ESCALATE';
    } else if (result === 'EXECUTE') {
      reasons.push(
        'mudança no protocolo na fila do profissional: revisão opcional, liberada após a janela',
      );
      result = 'ASK';
    }
  } else if (result === 'EXECUTE' && context.uncertainty === 'HIGH') {
    reasons.push('o agente declarou incerteza alta');
    result = policy?.highUncertainty ?? 'ASK';
  }

  return verdict(result, ...reasons);
}

export function autonomyPolicyFrom(
  version: number,
  documentId: string,
  parameters: Record<string, Record<string, unknown>>,
): AutonomyPolicy {
  const actions = parameters.actions ?? {};
  return {
    version,
    documentId,
    byAction: (actions.byAction ?? {}) as AutonomyPolicy['byAction'],
    highUncertainty: (actions.highUncertainty as AutonomyPolicy['highUncertainty']) ?? 'ASK',
    onLimitExceeded: (actions.onLimitExceeded as AutonomyPolicy['onLimitExceeded']) ?? 'ESCALATE',
  };
}
