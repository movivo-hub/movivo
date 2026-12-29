import { addDays } from '../planning/calc/week-planner';
import { isStressed, type DayScales } from '../student-state/observations';

export interface LoadDay {
  date: string;
  load: number;
}

export interface PlannedDay {
  date: string;
  load: number;
}

export interface ReadinessDay extends DayScales {
  date: string;
  sleepMinutes?: number | null;
}

export type RiskKind =
  | 'ACWR_HIGH'
  | 'ACWR_ELEVATED'
  | 'ACWR_LOW'
  | 'LOAD_SPIKE'
  | 'MONOTONY_HIGH'
  | 'READINESS_LOW'
  | 'SLEEP_LOW'
  | 'STRESS_HIGH'
  | 'PLANNED_UNDERDONE';

export interface RiskFlag {
  kind: RiskKind;
  detail: string;
}

export interface LoadMetrics {
  asOf: string;
  weeklyLoad: number;
  previousWeeklyLoad: number;
  acuteDaily: number;
  chronicDaily: number;
  acwr: number | null;
  monotony: number | null;
  strain: number | null;
  plannedLoad7d: number;
  realizedLoad7d: number;
  adherenceRatio: number | null;
  activeDays7d: number;
  readiness: ReadinessSummary;
  risks: RiskFlag[];
}

export interface ReadinessSummary {
  score: number | null;
  baseline: number | null;
  delta: number | null;
  answeredDays14d: number;
  sleepQualityAvg7d: number | null;
  sleepHoursAvg7d: number | null;
  stressAvg7d: number | null;
  stressedDays7d: number;
}

export const MIN_ACWR_HISTORY_DAYS = 21;
const ACUTE_DAYS = 7;
const CHRONIC_DAYS = 28;
const PLANNED_LOAD_TOLERANCE = 1.1;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => (values.length === 0 ? 0 : sum(values) / values.length);
const round = (value: number, places = 2) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

export function dailySeries(days: LoadDay[], asOf: string, count: number): number[] {
  const byDay = new Map<string, number>();
  for (const day of days) byDay.set(day.date, (byDay.get(day.date) ?? 0) + day.load);
  return Array.from({ length: count }, (_, i) => byDay.get(addDays(asOf, i - count + 1)) ?? 0);
}

function standardDeviation(values: number[]): number {
  const average = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
}

export function readinessScore(day: ReadinessDay): number | null {
  const parts = [
    day.energy,
    day.sleep,
    day.soreness,
    day.mood,
    day.stress === null ? null : 6 - day.stress,
  ].filter((value): value is number => value !== null);
  if (parts.length === 0) return null;
  return Math.round(((mean(parts) - 1) / 4) * 100);
}

function summarizeReadiness(days: ReadinessDay[], asOf: string): ReadinessSummary {
  const window14 = days.filter((d) => d.date <= asOf && d.date > addDays(asOf, -14));
  const scored = window14
    .map((d) => ({ date: d.date, score: readinessScore(d) }))
    .filter((d): d is { date: string; score: number } => d.score !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
  const latest = [...scored].reverse().find((d) => d.date > addDays(asOf, -3));
  const before = scored.filter((d) => d.date !== latest?.date);
  const baseline = before.length >= 3 ? Math.round(mean(before.map((d) => d.score))) : null;
  const last7 = window14.filter((d) => d.date > addDays(asOf, -7));
  const avgOf = (pick: (d: ReadinessDay) => number | null) => {
    const values = last7.map(pick).filter((value): value is number => value !== null);
    return values.length === 0 ? null : round(mean(values), 1);
  };
  return {
    score: latest?.score ?? null,
    baseline,
    delta: latest && baseline !== null ? latest.score - baseline : null,
    answeredDays14d: scored.length,
    sleepQualityAvg7d: avgOf((d) => d.sleep),
    sleepHoursAvg7d: avgOf((d) => (d.sleepMinutes ? d.sleepMinutes / 60 : null)),
    stressAvg7d: avgOf((d) => d.stress),
    stressedDays7d: last7.filter(isStressed).length,
  };
}

export function computeLoadMetrics(input: {
  asOf: string;
  executions: LoadDay[];
  planned: PlannedDay[];
  checkIns: ReadinessDay[];
  firstTrainingDay: string | null;
}): LoadMetrics {
  const { asOf } = input;
  const series28 = dailySeries(input.executions, asOf, CHRONIC_DAYS);
  const series7 = series28.slice(-ACUTE_DAYS);
  const previous7 = series28.slice(-2 * ACUTE_DAYS, -ACUTE_DAYS);

  const weeklyLoad = sum(series7);
  const previousWeeklyLoad = sum(previous7);
  const acuteDaily = mean(series7);
  const chronicDaily = mean(series28);

  const historyDays = input.firstTrainingDay
    ? Math.round(
        (Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${input.firstTrainingDay}T00:00:00Z`)) /
          86_400_000,
      ) + 1
    : 0;
  const acwr =
    historyDays >= MIN_ACWR_HISTORY_DAYS && chronicDaily > 0
      ? round(acuteDaily / chronicDaily)
      : null;

  const deviation = standardDeviation(series7);
  const monotony = weeklyLoad > 0 && deviation > 1e-9 ? round(acuteDaily / deviation) : null;
  const strain = monotony === null ? null : Math.round(weeklyLoad * monotony);

  const plannedLoad7d = sum(
    input.planned
      .filter((d) => d.date <= asOf && d.date > addDays(asOf, -ACUTE_DAYS))
      .map((d) => d.load),
  );
  const adherenceRatio = plannedLoad7d > 0 ? round(weeklyLoad / plannedLoad7d) : null;
  const readiness = summarizeReadiness(input.checkIns, asOf);

  const risks: RiskFlag[] = [];
  if (acwr !== null && acwr > 1.5) {
    risks.push({
      kind: 'ACWR_HIGH',
      detail: `a carga da semana está ${acwr}× acima do que o corpo vinha absorvendo`,
    });
  } else if (acwr !== null && acwr > 1.3) {
    risks.push({
      kind: 'ACWR_ELEVATED',
      detail: `a carga da semana subiu (${acwr}× a média das últimas semanas)`,
    });
  } else if (acwr !== null && acwr < 0.8) {
    risks.push({
      kind: 'ACWR_LOW',
      detail: `a carga recente está abaixo do habitual (${acwr}× a média das últimas semanas)`,
    });
  }
  const backToPlan = plannedLoad7d > 0 && weeklyLoad <= plannedLoad7d * PLANNED_LOAD_TOLERANCE;
  if (previousWeeklyLoad > 0 && weeklyLoad > previousWeeklyLoad * 1.3 && !backToPlan) {
    risks.push({
      kind: 'LOAD_SPIKE',
      detail: `a carga semanal subiu ${Math.round((weeklyLoad / previousWeeklyLoad - 1) * 100)}% sobre a semana anterior`,
    });
  }
  if (monotony !== null && monotony > 2) {
    risks.push({
      kind: 'MONOTONY_HIGH',
      detail: `os dias de treino da semana foram muito parecidos (monotonia ${monotony})`,
    });
  }
  if (readiness.score !== null && (readiness.score < 40 || (readiness.delta ?? 0) <= -20)) {
    risks.push({
      kind: 'READINESS_LOW',
      detail: `prontidão ${readiness.score}/100${readiness.delta === null ? '' : `, ${Math.abs(readiness.delta)} pontos abaixo do normal dele`}`,
    });
  }
  if (readiness.sleepQualityAvg7d !== null && readiness.sleepQualityAvg7d <= 2.5) {
    risks.push({
      kind: 'SLEEP_LOW',
      detail: `qualidade do sono com nota média ${readiness.sleepQualityAvg7d} de 5 nos últimos 7 dias`,
    });
  }
  if (
    readiness.stressAvg7d !== null &&
    readiness.stressAvg7d >= 4 &&
    readiness.stressedDays7d > 0
  ) {
    risks.push({
      kind: 'STRESS_HIGH',
      detail: `estresse com nota média ${readiness.stressAvg7d} de 5 (5 é muito estressado) nos últimos 7 dias`,
    });
  }
  if (adherenceRatio !== null && adherenceRatio < 0.5 && plannedLoad7d > 0) {
    risks.push({
      kind: 'PLANNED_UNDERDONE',
      detail: `menos da metade da carga planejada foi realizada (${Math.round(adherenceRatio * 100)}%)`,
    });
  }

  return {
    asOf,
    weeklyLoad,
    previousWeeklyLoad,
    acuteDaily: round(acuteDaily, 1),
    chronicDaily: round(chronicDaily, 1),
    acwr,
    monotony,
    strain,
    plannedLoad7d,
    realizedLoad7d: weeklyLoad,
    adherenceRatio,
    activeDays7d: series7.filter((load) => load > 0).length,
    readiness,
    risks,
  };
}

export function loadMetricsView(metrics: LoadMetrics) {
  const { readiness } = metrics;
  return {
    weeklyLoad: metrics.weeklyLoad,
    previousWeeklyLoad: metrics.previousWeeklyLoad,
    plannedLoad7d: metrics.plannedLoad7d,
    adherenceRatio: metrics.adherenceRatio,
    acwr: metrics.acwr,
    monotony: metrics.monotony,
    strain: metrics.strain,
    activeDays7d: metrics.activeDays7d,
    readiness: {
      score: readiness.score,
      baseline: readiness.baseline,
      delta: readiness.delta,
      sleepQualityAvg7d: readiness.sleepQualityAvg7d,
      sleepHoursAvg7d: readiness.sleepHoursAvg7d,
      stressAvg7d: readiness.stressAvg7d,
    },
    risks: metrics.risks,
  };
}
