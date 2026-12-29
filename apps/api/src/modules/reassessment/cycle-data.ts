import { and, asc, eq, gte, lte } from 'drizzle-orm';

import {
  bodyMeasurements,
  type cycleReassessments,
  dailyCheckIns,
  sessionExecutions,
  trainingPlans,
} from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { weekIndexOf } from '../planning/calc/rollover';
import { addDays, mondayOf } from '../planning/calc/week-planner';
import { loadMetricsView } from '../progress/load-metrics';
import { collectLoadMetrics } from '../progress/load-metrics-data';
import { regionOf } from '../progress/pain-tasks';
import { collectWeeks } from '../progress/review-data';
import { NUTRITION_CYCLE_WEEKS } from './cycle-end';
import type { CycleReviewInput } from './reassessment-tasks';

const MAX_WEEKS = 16;
const MAX_PAIN_REGIONS = 8;

type Measurement = Pick<typeof bodyMeasurements.$inferSelect, 'kind' | 'value' | 'measuredOn'>;
type CheckInScores = Pick<
  typeof dailyCheckIns.$inferSelect,
  'energy' | 'sleep' | 'stress' | 'mood'
>;
type PainReports = (typeof sessionExecutions.$inferSelect)['painReports'];

export type CycleData = Omit<CycleReviewInput, 'answers' | 'photos'>;

function groupBy<T>(rows: readonly T[], keyOf: (row: T) => string): [string, [T, ...T[]]][] {
  const groups = new Map<string, [T, ...T[]]>();
  for (const row of rows) {
    const group = groups.get(keyOf(row));
    if (group) group.push(row);
    else groups.set(keyOf(row), [row]);
  }
  return [...groups];
}

export function measurementsOf(
  rows: readonly Measurement[],
  startsOn: string,
): CycleData['measurements'] {
  return groupBy(rows, (row) => row.kind).map(([kind, list]) => {
    const start = list.findLast((row) => row.measuredOn <= startsOn) ?? list[0];
    const last = list.at(-1);
    const now = last === start ? undefined : last;
    return {
      kind,
      start: start.value,
      startedOn: start.measuredOn,
      now: now?.value ?? null,
      nowOn: now?.measuredOn ?? null,
    };
  });
}

function averagesOf(checkIns: readonly CheckInScores[]): CycleData['checkIns'] {
  const average = (key: keyof CheckInScores) => {
    const values = checkIns.map((row) => row[key]).filter((value) => value !== null);
    if (values.length === 0) return null;
    return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
  };
  return {
    answeredDays: checkIns.length,
    avgEnergy: average('energy'),
    avgSleep: average('sleep'),
    avgStress: average('stress'),
    avgMood: average('mood'),
  };
}

function painOf(reports: PainReports): CycleData['pain'] {
  const nameOf = ({ region }: PainReports[number]) => regionOf(region) ?? region.toLowerCase();
  return groupBy(reports, nameOf)
    .map(([region, list]) => ({
      region,
      reports: list.length,
      maxIntensity: Math.max(...list.map((report) => report.intensity)),
    }))
    .slice(0, MAX_PAIN_REGIONS);
}

export async function collectCycle(
  tx: TenantTransaction,
  userId: string,
  reassessment: Pick<typeof cycleReassessments.$inferSelect, 'trainingPlanId' | 'cycleEndedOn'>,
): Promise<CycleData> {
  const { trainingPlanId, cycleEndedOn } = reassessment;
  const [training] = trainingPlanId
    ? await tx
        .select({ startsOn: trainingPlans.startsOn, structure: trainingPlans.structure })
        .from(trainingPlans)
        .where(eq(trainingPlans.id, trainingPlanId))
    : [];
  const startsOn = training?.startsOn ?? addDays(cycleEndedOn, -7 * NUTRITION_CYCLE_WEEKS + 1);
  const lastWeek = mondayOf(cycleEndedOn);
  const weeks = weekIndexOf(startsOn, lastWeek) + 1;

  const measured = await tx
    .select({
      kind: bodyMeasurements.kind,
      value: bodyMeasurements.value,
      measuredOn: bodyMeasurements.measuredOn,
    })
    .from(bodyMeasurements)
    .where(eq(bodyMeasurements.userId, userId))
    .orderBy(asc(bodyMeasurements.measuredOn));
  const checkIns = await tx
    .select()
    .from(dailyCheckIns)
    .where(
      and(
        eq(dailyCheckIns.userId, userId),
        gte(dailyCheckIns.onDate, startsOn),
        lte(dailyCheckIns.onDate, cycleEndedOn),
      ),
    );
  const executions = await tx
    .select({ painReports: sessionExecutions.painReports })
    .from(sessionExecutions)
    .where(
      and(
        eq(sessionExecutions.userId, userId),
        gte(sessionExecutions.performedOn, startsOn),
        lte(sessionExecutions.performedOn, cycleEndedOn),
      ),
    );

  return {
    cycle: {
      startsOn,
      endedOn: cycleEndedOn,
      weeks,
      phases: (training?.structure.phases ?? []).map((phase) => ({
        name: phase.name,
        focus: phase.focus,
        endsWithDeload: phase.endsWithDeload,
        mesocycle: phase.mesocycle,
      })),
    },
    weeks: await collectWeeks(tx, userId, lastWeek, Math.min(weeks, MAX_WEEKS)),
    measurements: measurementsOf(measured, startsOn),
    loadMetrics: loadMetricsView(await collectLoadMetrics(tx, userId, cycleEndedOn)),
    checkIns: averagesOf(checkIns),
    pain: painOf(executions.flatMap((execution) => execution.painReports)),
  };
}
