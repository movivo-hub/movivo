import type {
  CoachingActionType,
  ReviewSignal,
  ReviewSignalKind,
  WeekMetrics,
} from '@movivo/shared';

import { isStressed } from '../student-state/observations';

export type GoalDirection = 'LOSE' | 'GAIN' | 'MAINTAIN' | 'NONE';

export interface ReviewContext {
  goal: GoalDirection;
  hasNutritionPlan: boolean;
}

const ADHERENCE_FLOOR = 0.6;
const KEY_FLOOR = 0.5;
const EFFORT_CEILING = 8.5;
const LOAD_SPIKE_RATIO = 1.5;
const PLATEAU_KG_PER_WEEK = 0.1;
const WRONG_WAY_KG_PER_WEEK = 0.15;
const RAPID_KG_PER_WEEK = 1;
const MIN_WEIGHT_POINTS = 3;
const LOW_SCALE = 2;
const HEAVY = 'Pesado demais';

const rate = (done: number, planned: number): number | null =>
  planned > 0 ? done / planned : null;

export function weightSlope(weeks: readonly WeekMetrics[]): number | null {
  const points = weeks.flatMap((week, index) =>
    week.weightKg === null ? [] : [{ x: index, y: week.weightKg }],
  );
  if (points.length < MIN_WEIGHT_POINTS) return null;
  const n = points.length;
  const meanX = points.reduce((sum, p) => sum + p.x, 0) / n;
  const meanY = points.reduce((sum, p) => sum + p.y, 0) / n;
  const denominator = points.reduce((sum, p) => sum + (p.x - meanX) ** 2, 0);
  if (denominator === 0) return null;
  return points.reduce((sum, p) => sum + (p.x - meanX) * (p.y - meanY), 0) / denominator;
}

export const dueSessions = (week: WeekMetrics): number => week.planned - week.upcoming;

const trainedRate = (week: WeekMetrics): number =>
  rate(week.done + week.ownWorkouts, dueSessions(week)) ?? 1;

const signal = (kind: ReviewSignalKind, detail: string): ReviewSignal => ({
  key: kind.toLowerCase(),
  kind,
  detail,
});

export function computeSignals(
  weeks: readonly WeekMetrics[],
  context: ReviewContext,
): ReviewSignal[] {
  const found: ReviewSignal[] = [];
  const recent = weeks.slice(-2);
  const last = weeks.at(-1);
  if (!last) return found;

  if (
    recent.length === 2 &&
    recent.every((w) => dueSessions(w) >= 2 && trainedRate(w) < ADHERENCE_FLOOR)
  ) {
    const own = recent.reduce((sum, w) => sum + w.ownWorkouts, 0);
    found.push(
      signal(
        'ADHERENCE_LOW',
        `Concluiu ${recent.map((w) => `${w.done}/${dueSessions(w)}`).join(' e ')} das sessões nas duas últimas semanas${own > 0 ? ` e fez ${own} por conta própria` : ''}.`,
      ),
    );
  }

  const keyPlanned = recent.reduce((sum, w) => sum + w.keyPlanned, 0);
  const keyDone = recent.reduce((sum, w) => sum + w.keyDone, 0);
  if (keyPlanned >= 2 && keyDone / keyPlanned < KEY_FLOOR) {
    found.push(
      signal(
        'KEY_SESSIONS_SKIPPED',
        `Fez ${keyDone} de ${keyPlanned} sessões-chave nas duas últimas semanas.`,
      ),
    );
  }

  if (recent.length === 2 && recent.every((w) => (w.avgRpe ?? 0) >= EFFORT_CEILING)) {
    found.push(
      signal(
        'EFFORT_HIGH',
        'A percepção de esforço média ficou em 8,5 ou mais nas duas últimas semanas.',
      ),
    );
  }

  const prior = weeks.slice(-4, -1).filter((w) => w.planned > 0 || w.load > 0);
  if (prior.length === 3) {
    const baseline = prior.reduce((sum, w) => sum + w.load, 0) / prior.length;
    if (baseline > 0 && last.load > baseline * LOAD_SPIKE_RATIO) {
      found.push(
        signal(
          'LOAD_SPIKE',
          `A carga da última semana (${Math.round(last.load)}) passou de 1,5 vez a média das três anteriores (${Math.round(baseline)}).`,
        ),
      );
    }
  }

  const slope = context.goal === 'NONE' ? null : weightSlope(weeks.slice(-6));
  if (slope !== null) {
    const perWeek = `${slope >= 0 ? '+' : ''}${slope.toFixed(2).replace('.', ',')} kg/semana`;
    if (Math.abs(slope) >= RAPID_KG_PER_WEEK) {
      found.push(signal('WEIGHT_RAPID_CHANGE', `O peso variou ${perWeek} nas últimas semanas.`));
    } else if (
      (context.goal === 'LOSE' && slope > WRONG_WAY_KG_PER_WEEK) ||
      (context.goal === 'GAIN' && slope < -WRONG_WAY_KG_PER_WEEK)
    ) {
      found.push(
        signal('WEIGHT_WRONG_DIRECTION', `O peso foi na direção oposta ao objetivo (${perWeek}).`),
      );
    } else if (
      (context.goal === 'LOSE' || context.goal === 'GAIN') &&
      Math.abs(slope) < PLATEAU_KG_PER_WEEK
    ) {
      found.push(
        signal('WEIGHT_PLATEAU', `O peso quase não mudou nas últimas semanas (${perWeek}).`),
      );
    }
  }

  if (context.hasNutritionPlan && recent.length === 2 && recent.every((w) => w.foodLogDays <= 2)) {
    found.push(
      signal(
        'NUTRITION_UNDERLOGGED',
        'A alimentação foi registrada em 2 dias ou menos por semana, nas duas últimas semanas.',
      ),
    );
  }

  if (recent.reduce((sum, w) => sum + w.painReports, 0) >= 2) {
    found.push(
      signal('PAIN_REPORTED', 'Relatou dor em mais de um treino nas duas últimas semanas.'),
    );
  }

  const checkIn = last.checkIn;
  if (checkIn) {
    const low = (
      [
        ['sono', checkIn.sleep],
        ['energia', checkIn.energy],
        ['corpo após a força', checkIn.soreness],
        ['motivação', checkIn.motivation ?? null],
      ] as const
    ).filter(([, value]) => value !== null && value <= LOW_SCALE);
    const stressed = isStressed({
      energy: checkIn.energy,
      sleep: checkIn.sleep,
      mood: checkIn.motivation ?? null,
      stress: checkIn.stress ?? null,
    });
    if (low.length > 0 || stressed || checkIn.intensityFeel === HEAVY) {
      const parts = low.map(([label, value]) => `${label} ${value}/5`);
      if (stressed) parts.push(`estresse ${checkIn.stress}/5`);
      if (checkIn.intensityFeel === HEAVY) parts.push('treinos sentidos como pesados demais');
      found.push(signal('RECOVERY_LOW', `No check-in da semana: ${parts.join(', ')}.`));
    }
    const barriers = [checkIn.barrier, checkIn.foodDifficulty].filter(Boolean);
    if (barriers.length > 0) {
      found.push(
        signal('BARRIER_REPORTED', `No check-in, o aluno apontou: ${barriers.join('; ')}.`),
      );
    }
  }
  return found;
}

export function allowedActions(signals: readonly ReviewSignal[]): CoachingActionType[] {
  if (signals.length === 0) return [];
  const kinds = new Set(signals.map((s) => s.kind));
  const allowed = new Set<CoachingActionType>(['ASK_STUDENT']);
  if (kinds.has('PAIN_REPORTED') || kinds.has('WEIGHT_RAPID_CHANGE')) return ['ASK_STUDENT'];
  if (
    kinds.has('ADHERENCE_LOW') ||
    kinds.has('KEY_SESSIONS_SKIPPED') ||
    kinds.has('NUTRITION_UNDERLOGGED') ||
    kinds.has('BARRIER_REPORTED')
  ) {
    allowed.add('SEND_MESSAGE');
  }
  if (
    kinds.has('ADHERENCE_LOW') ||
    kinds.has('EFFORT_HIGH') ||
    kinds.has('LOAD_SPIKE') ||
    kinds.has('RECOVERY_LOW')
  ) {
    allowed.add('ADJUST_WEEKLY_VOLUME');
  }
  const weightSignal = kinds.has('WEIGHT_PLATEAU') || kinds.has('WEIGHT_WRONG_DIRECTION');
  if (weightSignal && !kinds.has('NUTRITION_UNDERLOGGED') && !kinds.has('ADHERENCE_LOW')) {
    allowed.add('ADJUST_ENERGY_TARGET');
  }
  return [...allowed];
}

export const RECOVERY_SIGNALS: ReadonlySet<ReviewSignalKind> = new Set([
  'EFFORT_HIGH',
  'LOAD_SPIKE',
  'RECOVERY_LOW',
  'PAIN_REPORTED',
]);
export const HABITS_SIGNALS: ReadonlySet<ReviewSignalKind> = new Set([
  'ADHERENCE_LOW',
  'KEY_SESSIONS_SKIPPED',
  'NUTRITION_UNDERLOGGED',
  'BARRIER_REPORTED',
]);

export function energyDeltaBounds(goal: GoalDirection): { min: number; max: number } | null {
  if (goal === 'LOSE') return { min: -150, max: 0 };
  if (goal === 'GAIN') return { min: 0, max: 150 };
  return null;
}

export const MIN_VOLUME_STEP = -5;
