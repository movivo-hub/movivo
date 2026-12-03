import { and, asc, desc, eq, gte, inArray, lte } from 'drizzle-orm';

import type { DailyTargets, FuelingLimits, FuelingProtocol } from '@movivo/shared';

import {
  fuelingTrials,
  planSessions,
  raceFuelingProtocols,
  scheduledSessions,
  studentRaces,
} from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

export type RaceDay =
  | {
      kind: 'CARB_LOADING';
      carbsG: number;
    }
  | {
      kind: 'RACE_DAY' | 'TRIAL';
      duringCarbsG: number;
      duringFluidMl: number;
    };

const KCAL_PER_G_CARB = 4;
const LOADING_FIBER_FACTOR = 0.6;
const LOADING_EXTRA_WATER_ML = 500;
const MAX_CARBS_G = 1_000;
const MAX_WATER_ML = 8_000;
const MIN_FIBER_G = 10;

const mid = (range: { min: number; max: number }) => (range.min + range.max) / 2;

export function adjustDayTargets(base: DailyTargets, day: RaceDay | null): DailyTargets {
  if (!day) return base;
  if (day.kind === 'CARB_LOADING') {
    const carbsG = Math.min(MAX_CARBS_G, Math.max(base.carbsG, Math.round(day.carbsG)));
    const extraKcal = (carbsG - base.carbsG) * KCAL_PER_G_CARB;
    return {
      ...base,
      carbsG,
      energyKcal: {
        min: Math.round(base.energyKcal.min + extraKcal),
        max: Math.round(base.energyKcal.max + extraKcal),
      },
      fiberG: Math.max(MIN_FIBER_G, Math.round(base.fiberG * LOADING_FIBER_FACTOR)),
      waterMl: Math.min(MAX_WATER_ML, base.waterMl + LOADING_EXTRA_WATER_ML),
    };
  }
  const extraKcal = Math.round(day.duringCarbsG * KCAL_PER_G_CARB);
  return {
    ...base,
    carbsG: Math.min(MAX_CARBS_G, base.carbsG + Math.round(day.duringCarbsG)),
    energyKcal: { min: base.energyKcal.min + extraKcal, max: base.energyKcal.max + extraKcal },
    waterMl: Math.min(MAX_WATER_ML, base.waterMl + Math.round(day.duringFluidMl)),
  };
}

export function targetsForDay(
  plan: { trainingDay: DailyTargets; restDay: DailyTargets },
  dayType: 'TRAINING' | 'REST',
  day: RaceDay | null,
): DailyTargets {
  const training = dayType === 'TRAINING' || day?.kind === 'RACE_DAY' || day?.kind === 'TRIAL';
  return adjustDayTargets(training ? plan.trainingDay : plan.restDay, day);
}

export function raceDaysOf(input: {
  from: string;
  to: string;
  raceDate: string;
  limits: FuelingLimits;
  protocol: FuelingProtocol;
  trials: readonly {
    date: string;
    carbGPerHour: number;
    fluidMlPerHour: number;
    minutes: number;
  }[];
}): Map<string, RaceDay> {
  const days = new Map<string, RaceDay>();
  const { limits, protocol } = input;
  const loading = limits.carbLoading;
  if (loading && limits.bodyMassKg !== null) {
    for (let back = 1; back <= loading.days; back += 1) {
      const date = shift(input.raceDate, -back);
      if (date >= input.from && date <= input.to) {
        days.set(date, {
          kind: 'CARB_LOADING',
          carbsG: mid(loading.gPerKgPerDay) * limits.bodyMassKg,
        });
      }
    }
  }
  for (const trial of input.trials) {
    if (trial.date < input.from || trial.date > input.to) continue;
    const hours = trial.minutes / 60;
    days.set(trial.date, {
      kind: 'TRIAL',
      duringCarbsG: trial.carbGPerHour * hours,
      duringFluidMl: trial.fluidMlPerHour * hours,
    });
  }
  if (input.raceDate >= input.from && input.raceDate <= input.to) {
    const hours = limits.expectedMinutes / 60;
    days.set(input.raceDate, {
      kind: 'RACE_DAY',
      duringCarbsG: protocol.targets.carbGPerHour * hours,
      duringFluidMl: protocol.targets.fluidMlPerHour * hours,
    });
  }
  return days;
}

export async function loadRaceDays(
  tx: TenantTransaction,
  userId: string,
  from: string,
  to: string,
): Promise<Map<string, RaceDay>> {
  const [race] = await tx
    .select({ id: studentRaces.id, raceDate: studentRaces.raceDate })
    .from(studentRaces)
    .where(
      and(
        eq(studentRaces.userId, userId),
        eq(studentRaces.status, 'ACTIVE'),
        eq(studentRaces.priority, 'A'),
        gte(studentRaces.raceDate, from),
      ),
    )
    .limit(1);
  if (!race) return new Map();
  const [protocol] = await tx
    .select({ limits: raceFuelingProtocols.limits, protocol: raceFuelingProtocols.protocol })
    .from(raceFuelingProtocols)
    .where(and(eq(raceFuelingProtocols.raceId, race.id), eq(raceFuelingProtocols.status, 'ACTIVE')))
    .orderBy(desc(raceFuelingProtocols.stage), desc(raceFuelingProtocols.version))
    .limit(1);
  if (!protocol) return new Map();
  const trials = await tx
    .select({
      date: fuelingTrials.scheduledOn,
      plan: fuelingTrials.plan,
      minutes: planSessions.estimatedMinutes,
    })
    .from(fuelingTrials)
    .innerJoin(scheduledSessions, eq(scheduledSessions.id, fuelingTrials.scheduledSessionId))
    .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
    .where(
      and(
        eq(fuelingTrials.raceId, race.id),
        inArray(fuelingTrials.status, ['PLANNED', 'DONE']),
        gte(fuelingTrials.scheduledOn, from),
        lte(fuelingTrials.scheduledOn, to),
      ),
    )
    .orderBy(asc(fuelingTrials.scheduledOn));
  return raceDaysOf({
    from,
    to,
    raceDate: race.raceDate,
    limits: protocol.limits,
    protocol: protocol.protocol,
    trials: trials.flatMap((t) =>
      t.date
        ? [
            {
              date: t.date,
              carbGPerHour: t.plan.carbGPerHour,
              fluidMlPerHour: t.plan.fluidMlPerHour,
              minutes: t.minutes,
            },
          ]
        : [],
    ),
  });
}

function shift(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
