import { and, desc, eq, gte, inArray } from 'drizzle-orm';

import {
  NON_BLOCKING_SIGNAL_KINDS,
  type MethodologyParameters,
  type RaceDetails,
  type ReferencePerformance,
  type SafetySignalKind,
} from '@movivo/shared';

import {
  bodyMeasurements,
  executionMetrics,
  fuelingTrials,
  safetyEvents,
  sessionExecutions,
  studentHealthRecords,
  studentProfiles,
  studentRaces,
  users,
} from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { daysBetween } from '../../core/time/student-clock';
import { runningRules } from '../planning/calc/params';
import { sweatRateOf } from './fueling-adapt';
import type { AthleteLevel, FeasibilityInput, FeasibilityRun } from './feasibility';

const RUN_HISTORY_DAYS = 84;
const PAIN_RECORD_DAYS = 60;
const PAIN_SIGNALS: readonly string[] = ['SEVERE_PAIN', 'PERSISTENT_PAIN', 'NEW_INJURY'];
const CLINICAL_RECORD_KINDS = ['CONDITION', 'MEDICATION', 'PREGNANCY', 'EATING_DISORDER_HISTORY'];
const CLINICAL_SIGNALS: readonly string[] = [
  'HIGH_BLOOD_PRESSURE',
  'CHEST_PAIN',
  'FAINTING_OR_DIZZINESS',
  'SHORTNESS_OF_BREATH',
  'MEDICATION_CHANGE',
  'PREGNANCY',
  'EATING_DISORDER_SIGNS',
  'RAPID_WEIGHT_CHANGE',
  'PARQ_POSITIVE',
];
const MIN_ADULT_AGE = 18;

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function ageOf(birthDate: string | undefined, today: string): number | null {
  if (!birthDate) return null;
  const years = Math.floor(daysBetween(birthDate, today) / 365.25);
  return Number.isFinite(years) ? years : null;
}

function athleteLevel(level: string | undefined): AthleteLevel {
  return level === 'INTERMEDIATE' || level === 'ADVANCED' ? level : 'BEGINNER';
}

export interface AthleteSnapshot {
  ageYears: number | null;
  biologicalSex: 'MALE' | 'FEMALE' | null;
  level: AthleteLevel;
  declaredWeeklyKm: number | null;
  declared5kSeconds: number | null;
  hyroxBestSeconds: number | null;
  bodyMassKg: number | null;
  runs: FeasibilityRun[];
  activePain: boolean;
  blockingSignal: boolean;
  clinical: boolean;
  clinicalReasons: string[];
}

export async function readAthlete(
  tx: TenantTransaction,
  userId: string,
  today: string,
): Promise<AthleteSnapshot> {
  const [user] = await tx
    .select({ sex: users.biologicalSex })
    .from(users)
    .where(eq(users.id, userId));
  const [profileRow] = await tx
    .select({ profile: studentProfiles.profile })
    .from(studentProfiles)
    .where(eq(studentProfiles.userId, userId));
  const profile = profileRow?.profile;
  const running = profile?.modalities.find((m) => m.modality === 'RUNNING');
  const hyrox = profile?.modalities.find((m) => m.modality === 'HYROX');

  const [weight] = await tx
    .select({ value: bodyMeasurements.value })
    .from(bodyMeasurements)
    .where(and(eq(bodyMeasurements.userId, userId), eq(bodyMeasurements.kind, 'WEIGHT')))
    .orderBy(desc(bodyMeasurements.measuredOn))
    .limit(1);

  const executions = await tx
    .select({
      performedOn: sessionExecutions.performedOn,
      durationMinutes: sessionExecutions.durationMinutes,
      metrics: executionMetrics.metrics,
    })
    .from(sessionExecutions)
    .innerJoin(executionMetrics, eq(executionMetrics.executionId, sessionExecutions.id))
    .where(
      and(
        eq(sessionExecutions.userId, userId),
        eq(sessionExecutions.modality, 'RUNNING'),
        inArray(sessionExecutions.status, ['COMPLETED', 'PARTIAL']),
        gte(sessionExecutions.performedOn, addDays(today, -RUN_HISTORY_DAYS)),
      ),
    );
  const runs: FeasibilityRun[] = executions.flatMap((row) => {
    const meters = row.metrics.distanceMeters;
    const seconds =
      row.metrics.movingSeconds ??
      row.metrics.elapsedSeconds ??
      (row.durationMinutes ? row.durationMinutes * 60 : null);
    if (!meters || !seconds) return [];
    return [
      {
        date: row.performedOn,
        meters,
        seconds,
        avgHeartRate: row.metrics.avgHeartRate ?? null,
      },
    ];
  });

  const signals = await tx
    .select({ kind: safetyEvents.kind, severity: safetyEvents.severity })
    .from(safetyEvents)
    .where(and(eq(safetyEvents.userId, userId), eq(safetyEvents.status, 'ACTIVE')));
  const records = await tx
    .select({ kind: studentHealthRecords.kind, recordedAt: studentHealthRecords.recordedAt })
    .from(studentHealthRecords)
    .where(and(eq(studentHealthRecords.userId, userId), eq(studentHealthRecords.status, 'ACTIVE')));
  const painSince = Date.parse(`${addDays(today, -PAIN_RECORD_DAYS)}T00:00:00Z`);
  const activePain =
    signals.some((s) => PAIN_SIGNALS.includes(s.kind)) ||
    records.some(
      (r) => (r.kind === 'PAIN' || r.kind === 'INJURY') && r.recordedAt.getTime() >= painSince,
    );
  const blockingSignal = signals.some(
    (s) =>
      s.severity !== 'ATTENTION' && !NON_BLOCKING_SIGNAL_KINDS.includes(s.kind as SafetySignalKind),
  );

  const ageYears = ageOf(profile?.birthDate, today);
  const clinicalReasons = [
    ...new Set([
      ...records
        .filter((r) => CLINICAL_RECORD_KINDS.includes(r.kind))
        .map((r) => `registro de saúde: ${r.kind}`),
      ...signals
        .filter((s) => CLINICAL_SIGNALS.includes(s.kind))
        .map((s) => `sinal de segurança ativo: ${s.kind}`),
      ...(ageYears !== null && ageYears < MIN_ADULT_AGE ? ['menor de 18 anos'] : []),
    ]),
  ];

  return {
    ageYears,
    biologicalSex: user?.sex ?? null,
    level: athleteLevel(running?.level ?? hyrox?.level),
    declaredWeeklyKm: running?.weeklyKm ?? null,
    declared5kSeconds: running?.recent5kSeconds ?? null,
    hyroxBestSeconds: hyrox?.hyroxBestSeconds ?? null,
    bodyMassKg: weight?.value ?? null,
    runs,
    activePain,
    blockingSignal,
    clinical: clinicalReasons.length > 0,
    clinicalReasons,
  };
}

export async function pastResults(
  tx: TenantTransaction,
  userId: string,
): Promise<ReferencePerformance[]> {
  const rows = await tx
    .select({
      raceDate: studentRaces.raceDate,
      distanceMeters: studentRaces.distanceMeters,
      resultSeconds: studentRaces.resultSeconds,
    })
    .from(studentRaces)
    .where(and(eq(studentRaces.userId, userId), eq(studentRaces.status, 'COMPLETED')));
  return rows.flatMap((row) =>
    row.resultSeconds && row.distanceMeters <= 100_000
      ? [
          {
            distanceMeters: row.distanceMeters,
            seconds: row.resultSeconds,
            on: row.raceDate,
            source: 'RACE_RESULT' as const,
          },
        ]
      : [],
  );
}

export async function measuredByTrials(tx: TenantTransaction, userId: string, raceId: string) {
  const rows = await tx
    .select({ status: fuelingTrials.status, feedback: fuelingTrials.feedback })
    .from(fuelingTrials)
    .where(and(eq(fuelingTrials.userId, userId), eq(fuelingTrials.raceId, raceId)));
  const rates = rows.flatMap((r) => {
    const rate = r.feedback ? sweatRateOf(r.feedback) : null;
    return rate === null ? [] : [rate];
  });
  return {
    sweatRate: rates.length > 0,
    giTolerance: rows.some((r) => r.status === 'DONE' && r.feedback !== null),
    sweatRateMlPerHour:
      rates.length > 0 ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length) : null,
  };
}

export function feasibilityInputOf(input: {
  today: string;
  details: RaceDetails;
  reference: ReferencePerformance | null;
  athlete: AthleteSnapshot;
  results: readonly ReferencePerformance[];
  runningParams: MethodologyParameters | undefined;
  measured: { sweatRate: boolean; giTolerance: boolean };
}): FeasibilityInput {
  const { details, athlete } = input;
  const references: ReferencePerformance[] = [...input.results];
  if (input.reference) references.push(input.reference);
  if (athlete.declared5kSeconds) {
    references.push({
      distanceMeters: 5_000,
      seconds: athlete.declared5kSeconds,
      source: 'DECLARED',
    });
  }
  if (details.kind === 'HYROX' && athlete.hyroxBestSeconds) {
    references.push({
      distanceMeters: details.distanceMeters,
      seconds: athlete.hyroxBestSeconds,
      source: 'DECLARED',
    });
  }
  return {
    today: input.today,
    race: {
      kind: details.kind,
      date: details.date,
      distanceMeters: details.distanceMeters,
      goalType: details.goalType,
      declaredTargetSeconds: details.declaredTargetSeconds ?? null,
      climate: details.climate ?? null,
      elevationGainMeters: details.elevationGainMeters ?? null,
    },
    athlete: {
      ageYears: athlete.ageYears,
      level: athlete.level,
      declaredWeeklyKm: athlete.declaredWeeklyKm,
      bodyMassKg: athlete.bodyMassKg,
    },
    references,
    runs: athlete.runs,
    risks: { activePainOrInjury: athlete.activePain, blockingSignal: athlete.blockingSignal },
    weeklyIncreaseMaxPct: runningRules(input.runningParams, athlete.level).weeklyIncreaseMaxPct,
    measured: input.measured,
  };
}
