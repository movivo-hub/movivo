import { and, desc, eq, gte, lte } from 'drizzle-orm';

import type { FollowUpAnalysis, WeekMetrics } from '@movivo/shared';

import {
  executionMetrics,
  sessionExecutions,
  users,
  weeklyReviews,
} from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { addDays, mondayOf } from '../planning/calc/week-planner';
import { collectWeeks } from './review-data';
import { dueSessions } from './review-signals';

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
const RIEGEL_EXPONENT = 1.06;
const MAX_EXTRAPOLATION = 4;
const MIN_RUN_METERS = 3_000;
const RACES = [
  { label: '5 km', meters: 5_000 },
  { label: '10 km', meters: 10_000 },
  { label: '21,1 km', meters: 21_097 },
  { label: '42,2 km', meters: 42_195 },
];

export interface RaceEstimate {
  basedOn: { date: string; meters: number; seconds: number };
  races: { label: string; meters: number; seconds: number }[];
}

export interface MonthlyReport {
  month: string;
  label: string;
  firstName: string | null;
  fullName: string | null;
  weeks: WeekMetrics[];
  sessions: { planned: number; done: number; keyPlanned: number; keyDone: number; own: number };
  previousRate: number | null;
  checkIns: { answered: number; avgEnergy: number | null; avgSleep: number | null };
  weight: { first: number; last: number } | null;
  race: RaceEstimate | null;
  focus: string[];
}

export function monthLabel(month: string): string {
  const [year, index] = month.split('-').map(Number);
  return `${MONTHS[(index ?? 1) - 1] ?? ''} de ${year}`;
}

export function previousMonth(today: string): string {
  const [year, month] = today.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 2000, (month ?? 1) - 2, 1));
  return date.toISOString().slice(0, 7);
}

function mondaysOf(month: string): string[] {
  const first = mondayOf(`${month}-01`);
  const start = first.startsWith(month) ? first : addDays(first, 7);
  const out: string[] = [];
  for (let day = start; day.startsWith(month); day = addDays(day, 7)) out.push(day);
  return out;
}

const rate = (done: number, planned: number) => (planned > 0 ? done / planned : null);
const average = (values: number[]) =>
  values.length > 0
    ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10
    : null;

export function raceEstimate(
  runs: readonly { date: string; meters: number; seconds: number }[],
): RaceEstimate | null {
  const eligible = runs.filter((r) => r.meters >= MIN_RUN_METERS && r.seconds > 0);
  const equivalent = (r: (typeof eligible)[number]) =>
    r.seconds * (5_000 / r.meters) ** RIEGEL_EXPONENT;
  const best = [...eligible].sort((a, b) => equivalent(a) - equivalent(b))[0];
  if (!best) return null;
  const races = RACES.filter((race) => race.meters / best.meters <= MAX_EXTRAPOLATION).map(
    (race) => ({
      label: race.label,
      meters: race.meters,
      seconds: Math.round(best.seconds * (race.meters / best.meters) ** RIEGEL_EXPONENT),
    }),
  );
  return races.length > 0 ? { basedOn: best, races } : null;
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.round(seconds % 60);
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}h${mm}min${ss}s` : `${m}min${ss}s`;
}

const untilNow = (weeks: readonly WeekMetrics[]): WeekMetrics[] =>
  weeks.map((week) => ({ ...week, planned: dueSessions(week), upcoming: 0 }));

export function summarize(
  month: string,
  name: string | null,
  monthWeeks: readonly WeekMetrics[],
  previous: readonly WeekMetrics[],
  runs: readonly { date: string; meters: number; seconds: number }[],
  analyses: readonly (FollowUpAnalysis | null | undefined)[],
): MonthlyReport {
  const weeks = untilNow(monthWeeks);
  const sum = (
    list: readonly WeekMetrics[],
    key: 'planned' | 'done' | 'keyPlanned' | 'keyDone' | 'ownWorkouts',
  ) => list.reduce((total, week) => total + week[key], 0);
  const checkIns = weeks.flatMap((w) => (w.checkIn ? [w.checkIn] : []));
  const weights = weeks.flatMap((w) => (w.weightKg === null ? [] : [w.weightKg]));
  const firstWeight = weights[0];
  const lastWeight = weights.at(-1);
  return {
    month,
    label: monthLabel(month),
    firstName: name?.trim().split(/\s+/)[0] || null,
    fullName: name?.trim() || null,
    weeks,
    sessions: {
      planned: sum(weeks, 'planned'),
      done: sum(weeks, 'done'),
      keyPlanned: sum(weeks, 'keyPlanned'),
      keyDone: sum(weeks, 'keyDone'),
      own: sum(weeks, 'ownWorkouts'),
    },
    previousRate: rate(sum(previous, 'done'), sum(untilNow(previous), 'planned')),
    checkIns: {
      answered: checkIns.length,
      avgEnergy: average(checkIns.flatMap((c) => (c.energy === null ? [] : [c.energy]))),
      avgSleep: average(checkIns.flatMap((c) => (c.sleep === null ? [] : [c.sleep]))),
    },
    weight:
      firstWeight !== undefined && lastWeight !== undefined && weights.length >= 2
        ? { first: firstWeight, last: lastWeight }
        : null,
    race: raceEstimate(runs),
    focus: [...new Set(analyses.flatMap((a) => (a ? [a.focus] : [])))].slice(0, 2),
  };
}

export async function loadMonthlyReport(
  tx: TenantTransaction,
  userId: string,
  month: string,
): Promise<MonthlyReport | null> {
  const mondays = mondaysOf(month);
  const last = mondays.at(-1);
  if (!last) return null;
  const weeks = await collectWeeks(tx, userId, last, mondays.length);
  const previousMondays = mondaysOf(previousMonth(`${month}-15`));
  const previousLast = previousMondays.at(-1);
  const previous = previousLast
    ? await collectWeeks(tx, userId, previousLast, previousMondays.length)
    : [];
  const from = mondays[0] ?? last;
  const to = addDays(last, 6);
  const runRows = await tx
    .select({ date: sessionExecutions.performedOn, metrics: executionMetrics.metrics })
    .from(executionMetrics)
    .innerJoin(sessionExecutions, eq(sessionExecutions.id, executionMetrics.executionId))
    .where(
      and(
        eq(executionMetrics.userId, userId),
        eq(executionMetrics.confirmed, true),
        eq(sessionExecutions.modality, 'RUNNING'),
        gte(sessionExecutions.performedOn, from),
        lte(sessionExecutions.performedOn, to),
      ),
    );
  const runs = runRows.flatMap((row) => {
    const meters = row.metrics.distanceMeters;
    const seconds = row.metrics.movingSeconds ?? row.metrics.elapsedSeconds;
    return meters && seconds ? [{ date: row.date, meters, seconds }] : [];
  });
  const reviews = await tx
    .select({ record: weeklyReviews.record })
    .from(weeklyReviews)
    .where(
      and(
        eq(weeklyReviews.userId, userId),
        gte(weeklyReviews.weekStart, from),
        lte(weeklyReviews.weekStart, last),
      ),
    )
    .orderBy(desc(weeklyReviews.weekStart));
  const [user] = await tx.select({ name: users.name }).from(users).where(eq(users.id, userId));
  return summarize(
    month,
    user?.name ?? null,
    weeks,
    previous,
    runs,
    reviews.flatMap((r) => [r.record.analyses?.habits, r.record.analyses?.recovery]),
  );
}

const percent = (value: number | null) => (value === null ? '-' : `${Math.round(value * 100)}%`);

export const ownWorkoutsText = (count: number): string =>
  `${count} ${count === 1 ? 'treino' : 'treinos'} por conta própria`;

export function reportMessage(report: MonthlyReport): string {
  const { sessions } = report;
  const current = rate(sessions.done, sessions.planned);
  const lines = [
    `${report.firstName ? `${report.firstName}, seu` : 'Seu'} relatório de ${report.label} está pronto.`,
    sessions.planned > 0
      ? `Você concluiu ${sessions.done} de ${sessions.planned} sessões (${percent(current)})${
          report.previousRate !== null
            ? `; no mês anterior foram ${percent(report.previousRate)}`
            : ''
        }.${sessions.own > 0 ? ` E ainda fez ${ownWorkoutsText(sessions.own)}.` : ''} Cada sessão feita conta.`
      : 'Este mês ainda não teve sessões agendadas: o relatório mostra o ponto de partida.',
  ];
  if (report.focus[0]) lines.push(`Para o próximo mês, o foco sugerido é: ${report.focus[0]}`);
  return `${lines.join('\n---\n')}\n---\nO PDF com os detalhes vai logo abaixo. Qualquer dúvida, é só responder por aqui.`;
}
