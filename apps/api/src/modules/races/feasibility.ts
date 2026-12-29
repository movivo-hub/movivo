import {
  formatRaceDistance,
  formatRaceTime,
  type RaceAlternative,
  type RaceAssessment,
  type RaceClimate,
  type RaceDataGap,
  type RaceGoalType,
  type RaceKind,
  type RaceReadiness,
  type RaceRisk,
  type RaceTargetClassification,
  type ReferencePerformance,
} from '@movivo/shared';

import { daysBetween } from '../../core/time/student-clock';
import { WEEKS_READ, currentWeeklyKm } from '../planning/calc/running-volume';

export type AthleteLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';

export interface FeasibilityRun {
  date: string;
  meters: number;
  seconds: number;
  avgHeartRate?: number | null;
}

export interface FeasibilityInput {
  today: string;
  race: {
    kind: RaceKind;
    date: string;
    distanceMeters: number;
    goalType: RaceGoalType;
    declaredTargetSeconds?: number | null;
    climate?: RaceClimate | null;
    elevationGainMeters?: number | null;
  };
  athlete: {
    ageYears: number | null;
    level: AthleteLevel;
    declaredWeeklyKm: number | null;
    bodyMassKg: number | null;
  };
  references: readonly ReferencePerformance[];
  runs: readonly FeasibilityRun[];
  risks: {
    activePainOrInjury: boolean;
    blockingSignal: boolean;
  };
  weeklyIncreaseMaxPct: number | null;
  taperWeeks?: number;
  measured?: { sweatRate: boolean; giTolerance: boolean };
}

type Range = { fastSeconds: number; slowSeconds: number };

const DAY_MS = 86_400_000;
const CONSISTENCY_WEEKS = 4;
const RIEGEL = 1.06;
const RIEGEL_LOW_VOLUME = 1.08;
const RIEGEL_FAR_EXTRAPOLATION = 1.1;
const MAX_RELIABLE_RATIO = 4.2;
const TRAINING_RUN_EFFORT_FACTOR = 0.96;
const TRAINING_OVERRIDE_MARGIN = 0.03;
const STALE_REFERENCE_WEEKS = 13;
const MAX_REFERENCE_WEEKS = 52;
const DEFAULT_WEEKLY_INCREASE_PCT = 10;
const MIN_WEEKLY_STEP_KM = 2;
const LONG_RUN_STEP_KM = 1.5;
const IMPROBABLE_MARGIN = 0.05;
const REALISTIC_POSITION = 0.6;

const IMPROVEMENT: Readonly<
  Record<
    AthleteLevel,
    { conservative: number; optimistic: number; capCons: number; capOpt: number }
  >
> = {
  BEGINNER: { conservative: 0.004, optimistic: 0.009, capCons: 0.08, capOpt: 0.15 },
  INTERMEDIATE: { conservative: 0.002, optimistic: 0.005, capCons: 0.04, capOpt: 0.09 },
  ADVANCED: { conservative: 0.0008, optimistic: 0.0025, capCons: 0.015, capOpt: 0.04 },
};

const DISTANCE_DEMANDS: readonly { meters: number; peakKm: number; longKm: number }[] = [
  { meters: 5_000, peakKm: 12, longKm: 5 },
  { meters: 10_000, peakKm: 25, longKm: 12 },
  { meters: 21_097, peakKm: 35, longKm: 18 },
  { meters: 42_195, peakKm: 50, longKm: 30 },
  { meters: 80_000, peakKm: 70, longKm: 38 },
];

const STANDARD_DISTANCES = [5_000, 10_000, 21_097, 42_195];

const isRunningRace = (kind: RaceKind) => kind === 'ROAD_RUN' || kind === 'TRAIL_RUN';

export function taperWeeksFor(meters: number): number {
  return meters <= 10_000 ? 1 : 2;
}

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

const round = (value: number, step: number) => Math.round(value / step) * step;
const round1 = (value: number) => Math.round(value * 10) / 10;
const km = (value: number) => String(round1(value)).replace('.', ',');

export function distanceDemand(meters: number): { peakKm: number; longKm: number } {
  const first = DISTANCE_DEMANDS[0];
  const last = DISTANCE_DEMANDS.at(-1);
  if (!first || !last) return { peakKm: 0, longKm: 0 };
  if (meters <= first.meters) {
    const f = meters / first.meters;
    return { peakKm: round1(first.peakKm * Math.max(0.6, f)), longKm: round1(first.longKm * f) };
  }
  if (meters >= last.meters) {
    const f = Math.sqrt(meters / last.meters);
    return { peakKm: round1(last.peakKm * f), longKm: round1(last.longKm * f) };
  }
  for (let i = 1; i < DISTANCE_DEMANDS.length; i += 1) {
    const hi = DISTANCE_DEMANDS[i];
    const lo = DISTANCE_DEMANDS[i - 1];
    if (!hi || !lo || meters > hi.meters) continue;
    const f = (meters - lo.meters) / (hi.meters - lo.meters);
    return {
      peakKm: round1(lo.peakKm + f * (hi.peakKm - lo.peakKm)),
      longKm: round1(lo.longKm + f * (hi.longKm - lo.longKm)),
    };
  }
  return { peakKm: last.peakKm, longKm: last.longKm };
}

export function reachableVolume(
  currentKm: number,
  longestKm: number,
  buildWeeks: number,
  increasePct: number,
): { peakKm: number; longKm: number } {
  let weekly = currentKm;
  let long = longestKm;
  for (let week = 1; week <= buildWeeks; week += 1) {
    if (week % 4 === 0) continue;
    weekly = Math.max(weekly * (1 + increasePct / 100), weekly + MIN_WEEKLY_STEP_KM);
    long = Math.min(long + LONG_RUN_STEP_KM, weekly * 0.5);
  }
  return { peakKm: round1(weekly), longKm: round1(Math.max(long, longestKm)) };
}

export function minWeeksFor(
  meters: number,
  currentKm: number,
  longestKm: number,
  increasePct: number,
  taperWeeks: number = taperWeeksFor(meters),
): number {
  const demand = distanceDemand(meters);
  for (let weeks = 0; weeks <= 100; weeks += 1) {
    const reach = reachableVolume(currentKm, longestKm, weeks, increasePct);
    if (reach.peakKm >= demand.peakKm && reach.longKm >= demand.longKm) return weeks + taperWeeks;
  }
  return 104;
}

export function riegel(seconds: number, fromMeters: number, toMeters: number, exponent = RIEGEL) {
  return seconds * (toMeters / fromMeters) ** exponent;
}

interface ChosenReference {
  reference: ReferencePerformance;
  estimateSeconds: number;
  ratio: number;
  ageWeeks: number;
}

interface WeeklyStats {
  recorded: boolean;
  trackedWeeks: number;
  longestRunKm: number | null;
  runningWeeksLast8: number;
}

function weeklyStats(runs: readonly FeasibilityRun[], today: string): WeeklyStats {
  const inWindow = (run: FeasibilityRun, days: number) => {
    const age = daysBetween(run.date, today);
    return age >= 0 && age < days;
  };
  const trackedWeeks = Math.max(
    0,
    ...runs.map((run) => Math.floor(daysBetween(run.date, today) / 7) + 1),
  );
  const last6 = runs.filter((run) => inWindow(run, 42));
  const longestRunKm =
    last6.length > 0 ? round1(Math.max(...last6.map((run) => run.meters)) / 1000) : null;
  const weeks = new Set(
    runs
      .filter((run) => inWindow(run, 56))
      .map((run) => Math.floor(daysBetween(run.date, today) / 7)),
  );
  return {
    recorded: runs.some((run) => inWindow(run, 28)),
    trackedWeeks,
    longestRunKm,
    runningWeeksLast8: weeks.size,
  };
}

function chooseReference(
  input: FeasibilityInput,
  weeklyKm: number,
  requiredPeakKm: number,
): ChosenReference | null {
  const target = input.race.distanceMeters;
  const candidates: ReferencePerformance[] = [
    ...input.references,
    ...input.runs
      .filter((run) => run.meters >= 3_000 && run.seconds > 0)
      .map((run): ReferencePerformance => ({
        distanceMeters: Math.round(run.meters),
        seconds: Math.round(run.seconds),
        on: run.date,
        source: 'EXECUTION',
      })),
  ];
  const estimates: ChosenReference[] = [];
  for (const reference of candidates) {
    const ageWeeks = reference.on ? Math.max(0, daysBetween(reference.on, input.today) / 7) : 8;
    if (ageWeeks > MAX_REFERENCE_WEEKS) continue;
    const ratio = target / reference.distanceMeters;
    const exponent =
      ratio > MAX_RELIABLE_RATIO
        ? RIEGEL_FAR_EXTRAPOLATION
        : ratio > 1 && weeklyKm < requiredPeakKm * 0.6
          ? RIEGEL_LOW_VOLUME
          : RIEGEL;
    const staleness = ageWeeks > STALE_REFERENCE_WEEKS ? 1.02 : 1;
    const effort = reference.source === 'EXECUTION' ? TRAINING_RUN_EFFORT_FACTOR : 1;
    const estimateSeconds =
      riegel(reference.seconds * effort, reference.distanceMeters, target, exponent) * staleness;
    estimates.push({ reference, estimateSeconds, ratio, ageWeeks });
  }
  const byTime = (a: ChosenReference, b: ChosenReference) => a.estimateSeconds - b.estimateSeconds;
  const declared = estimates.filter((e) => e.reference.source !== 'EXECUTION').sort(byTime)[0];
  const training = estimates.filter((e) => e.reference.source === 'EXECUTION').sort(byTime)[0];
  if (declared && training) {
    return training.estimateSeconds < declared.estimateSeconds * (1 - TRAINING_OVERRIDE_MARGIN)
      ? training
      : declared;
  }
  return declared ?? training ?? null;
}

function environmentFactor(
  climate: RaceClimate | null | undefined,
  gain: number | null | undefined,
  meters: number,
): number {
  const heat = climate === 'HOT' ? 1.03 : climate === 'HOT_HUMID' ? 1.05 : 1;
  const climbPerKm = gain ? gain / (meters / 1000) : 0;
  return heat * (1 + Math.min(0.15, climbPerKm / 1000));
}

function improvementRange(
  level: AthleteLevel,
  weeks: number,
  modifiers: { lowConsistency: boolean; ageYears: number | null; activePain: boolean },
): { conservative: number; optimistic: number } {
  const base = IMPROVEMENT[level];
  let factor = 1;
  if (modifiers.lowConsistency) factor *= 0.5;
  if (modifiers.ageYears !== null && modifiers.ageYears >= 65) factor *= 0.6;
  else if (modifiers.ageYears !== null && modifiers.ageYears >= 50) factor *= 0.8;
  const grow = (rate: number, cap: number) =>
    Math.min(cap * factor, 1 - (1 - rate * factor) ** Math.max(0, weeks));
  const conservative = grow(base.conservative, base.capCons);
  const optimistic = modifiers.activePain ? conservative : grow(base.optimistic, base.capOpt);
  return { conservative, optimistic };
}

function classify(
  target: number | null,
  range: Range | null,
  readiness: RaceReadiness,
): RaceTargetClassification {
  if (readiness === 'UNSAFE') return 'INCOMPATIBLE';
  if (target === null) return readiness === 'TIGHT' ? 'POSSIBLE' : 'PROBABLE';
  if (!range) return 'UNKNOWN';
  if (target >= range.slowSeconds) return readiness === 'TIGHT' ? 'POSSIBLE' : 'PROBABLE';
  if (target >= range.fastSeconds) return 'POSSIBLE';
  if (target >= range.fastSeconds * (1 - IMPROBABLE_MARGIN)) return 'IMPROBABLE';
  return 'INCOMPATIBLE';
}

function readinessOf(input: {
  running: boolean;
  weeksAvailable: number;
  currentKm: number;
  longestKm: number;
  demand: { peakKm: number; longKm: number };
  reach: { peakKm: number; longKm: number };
}): RaceReadiness {
  const { demand, reach } = input;
  if (!input.running) {
    if (input.weeksAvailable >= 8) return 'ACHIEVABLE';
    return input.weeksAvailable >= 4 ? 'TIGHT' : 'UNSAFE';
  }
  if (input.currentKm >= demand.peakKm * 0.9 && input.longestKm >= demand.longKm * 0.85) {
    return 'READY';
  }
  if (reach.peakKm < demand.peakKm || reach.longKm < demand.longKm) return 'UNSAFE';
  return reach.peakKm >= demand.peakKm * 1.15 ? 'ACHIEVABLE' : 'TIGHT';
}

export function assessRace(input: FeasibilityInput, now: Date = new Date()): RaceAssessment {
  const { race, athlete } = input;
  const running = isRunningRace(race.kind);
  const taper = input.taperWeeks ?? taperWeeksFor(race.distanceMeters);
  const increasePct = input.weeklyIncreaseMaxPct ?? DEFAULT_WEEKLY_INCREASE_PCT;
  const weeksAvailable = Math.max(0, Math.floor(daysBetween(input.today, race.date) / 7));
  const buildWeeks = Math.max(0, weeksAvailable - taper);

  const stats = weeklyStats(input.runs, input.today);
  const weeklyKm = currentWeeklyKm(
    input.runs.map(({ date, meters }) => ({ date, km: meters / 1_000 })),
    athlete.declaredWeeklyKm,
    input.today,
  );
  const currentKm = weeklyKm ?? 0;
  const longestKm =
    stats.longestRunKm !== null && stats.trackedWeeks >= WEEKS_READ
      ? stats.longestRunKm
      : Math.max(stats.longestRunKm ?? 0, round1(currentKm * 0.4));
  const demand = running ? distanceDemand(race.distanceMeters) : { peakKm: 0, longKm: 0 };
  const reach = reachableVolume(currentKm, longestKm, buildWeeks, increasePct);
  const readiness = readinessOf({ running, weeksAvailable, currentKm, longestKm, demand, reach });
  const minWeeksSafe = running
    ? minWeeksFor(race.distanceMeters, currentKm, longestKm, increasePct, taper)
    : 8;

  const lowConsistency =
    stats.trackedWeeks >= CONSISTENCY_WEEKS && stats.runningWeeksLast8 < CONSISTENCY_WEEKS;
  const risks: RaceRisk[] = [];
  if (input.risks.activePainOrInjury) risks.push('ACTIVE_PAIN_OR_INJURY');
  if (input.risks.blockingSignal) risks.push('SAFETY_SIGNAL');
  if (readiness === 'TIGHT') risks.push('VOLUME_JUMP');
  if (lowConsistency) risks.push('LOW_CONSISTENCY');
  if (running && currentKm <= 3) risks.push('NO_RUNNING_BASE');
  if (athlete.ageYears !== null && athlete.ageYears >= 50) risks.push('AGE_RECOVERY');
  if (race.climate === 'HOT' || race.climate === 'HOT_HUMID') risks.push('HEAT');

  const chosen = running
    ? chooseReference(input, currentKm, demand.peakKm)
    : (input.references
        .filter((reference) => reference.distanceMeters === race.distanceMeters)
        .map((reference): ChosenReference => ({
          reference,
          estimateSeconds: reference.seconds,
          ratio: 1,
          ageWeeks: reference.on ? daysBetween(reference.on, input.today) / 7 : 8,
        }))
        .sort((a, b) => a.estimateSeconds - b.estimateSeconds)[0] ?? null);

  const env = environmentFactor(race.climate, race.elevationGainMeters, race.distanceMeters);
  let projectedRange: Range | null = null;
  let currentEstimateSeconds: number | null = null;
  if (chosen) {
    currentEstimateSeconds = Math.round(chosen.estimateSeconds * env);
    const gain = improvementRange(athlete.level, buildWeeks, {
      lowConsistency,
      ageYears: athlete.ageYears,
      activePain: input.risks.activePainOrInjury || input.risks.blockingSignal,
    });
    const fatigue = readiness === 'TIGHT' ? 1.03 : readiness === 'UNSAFE' ? 1.08 : 1;
    projectedRange = {
      fastSeconds: Math.round(chosen.estimateSeconds * (1 - gain.optimistic) * env * fatigue),
      slowSeconds: Math.round(chosen.estimateSeconds * (1 - gain.conservative) * env * fatigue),
    };
  }

  const declared = race.declaredTargetSeconds ?? null;
  const target = race.goalType === 'TIME' ? declared : null;
  const classification = classify(target, projectedRange, readiness);

  let recommendedGoal: RaceGoalType = race.goalType;
  let recommendedTargetSeconds: number | null = null;
  if (readiness === 'UNSAFE' || !projectedRange) {
    recommendedGoal = 'FINISH';
  } else if (target !== null && (classification === 'PROBABLE' || classification === 'POSSIBLE')) {
    recommendedTargetSeconds = target;
  } else if (target !== null) {
    const realistic =
      projectedRange.fastSeconds +
      (projectedRange.slowSeconds - projectedRange.fastSeconds) * REALISTIC_POSITION;
    recommendedTargetSeconds = Math.max(projectedRange.fastSeconds, round(realistic, 30));
  }

  let confidence: RaceAssessment['confidence'] = 'LOW';
  if (
    chosen &&
    chosen.reference.source !== 'EXECUTION' &&
    chosen.ageWeeks <= STALE_REFERENCE_WEEKS &&
    chosen.ratio <= 2.5 &&
    stats.recorded
  ) {
    confidence = 'HIGH';
  } else if (chosen && chosen.ageWeeks <= 26 && chosen.ratio <= MAX_RELIABLE_RATIO) {
    confidence = 'MEDIUM';
  }

  const gaps = gapsOf(input, { chosen, stats, running, currentKm });
  const alternatives = alternativesOf(input, {
    classification,
    readiness,
    recommendedTargetSeconds,
    projectedRange,
    currentKm,
    longestKm,
    increasePct,
    weeksAvailable,
    minWeeksSafe,
  });
  const reasons = reasonsOf(input, {
    chosen,
    currentEstimateSeconds,
    projectedRange,
    readiness,
    weeksAvailable,
    currentKm,
    demand,
    reach,
    increasePct,
    risks,
    running,
  });

  return {
    computedAt: now.toISOString(),
    weeksAvailable,
    confidence,
    basis: {
      reference: chosen?.reference ?? null,
      weeklyKm,
      longestRunKm: stats.longestRunKm,
      runningWeeksLast8: stats.runningWeeksLast8,
      level: athlete.level,
    },
    currentEstimateSeconds,
    projectedRange,
    declaredTargetSeconds: declared,
    classification,
    readiness,
    recommendedGoal,
    recommendedTargetSeconds,
    volume: {
      currentWeeklyKm: round1(currentKm),
      requiredPeakWeeklyKm: demand.peakKm,
      reachablePeakWeeklyKm: running ? Math.min(reach.peakKm, round1(demand.peakKm * 1.5)) : 0,
      requiredLongRunKm: demand.longKm,
    },
    minWeeksSafe,
    risks,
    reasons: reasons.slice(0, 8),
    alternatives: alternatives.slice(0, 4),
    gaps: gaps.slice(0, 9),
  };
}

function gapsOf(
  input: FeasibilityInput,
  ctx: {
    chosen: ChosenReference | null;
    stats: WeeklyStats;
    running: boolean;
    currentKm: number;
  },
): RaceDataGap[] {
  const gaps: RaceDataGap[] = [];
  const starter = ctx.running && ctx.currentKm <= 3;
  if (ctx.running && (!ctx.chosen || ctx.chosen.ageWeeks > STALE_REFERENCE_WEEKS)) {
    gaps.push(
      starter
        ? {
            key: 'RUN_HISTORY',
            importance: 'USEFUL',
            collectBy: 'WEARABLE',
            label:
              'Registrar as primeiras corridas (relógio, Strava ou página do treino) para medir a evolução.',
          }
        : {
            key: 'RECENT_PERFORMANCE',
            importance: 'ESSENTIAL',
            collectBy: 'TEST_SESSION',
            label: 'Sem marca recente: um teste de 3 a 5 km no plano calibra ritmos e a meta.',
          },
    );
  }
  if (ctx.running && !ctx.stats.recorded && input.athlete.declaredWeeklyKm === null) {
    gaps.push({
      key: 'WEEKLY_VOLUME',
      importance: 'ESSENTIAL',
      collectBy: 'ASK',
      label: 'Quantos km o aluno corre por semana hoje.',
    });
  }
  if (ctx.running && ctx.stats.longestRunKm === null) {
    gaps.push({
      key: 'LONGEST_RUN',
      importance: 'USEFUL',
      collectBy: 'ASK',
      label: 'A maior distância corrida nas últimas semanas.',
    });
  }
  if (ctx.running && !input.runs.some((run) => run.avgHeartRate)) {
    gaps.push({
      key: 'HEART_RATE',
      importance: 'USEFUL',
      collectBy: 'WEARABLE',
      label: 'Frequência cardíaca dos treinos (relógio ou Strava) para acompanhar o esforço.',
    });
  }
  if (input.athlete.bodyMassKg === null) {
    gaps.push({
      key: 'BODY_WEIGHT',
      importance: 'ESSENTIAL',
      collectBy: 'CHECK_IN',
      label: 'Peso atual: as doses de carboidrato, líquido e cafeína são por kg.',
    });
  }
  if (!input.measured?.sweatRate) {
    gaps.push({
      key: 'SWEAT_RATE',
      importance: 'USEFUL',
      collectBy: 'FUELING_TRIAL',
      label: 'Taxa de suor: pesar antes e depois do treino de teste e anotar o que bebeu.',
    });
  }
  if (!input.measured?.giTolerance) {
    gaps.push({
      key: 'GI_TOLERANCE',
      importance: 'USEFUL',
      collectBy: 'FUELING_TRIAL',
      label: 'Como o estômago responde ao carboidrato durante o treino.',
    });
  }
  if (!input.race.climate) {
    gaps.push({
      key: 'RACE_CONDITIONS',
      importance: 'USEFUL',
      collectBy: 'ASK',
      label: 'Horário de largada, clima esperado e altimetria do percurso.',
    });
  }
  return gaps;
}

function alternativesOf(
  input: FeasibilityInput,
  ctx: {
    classification: RaceTargetClassification;
    readiness: RaceReadiness;
    recommendedTargetSeconds: number | null;
    projectedRange: Range | null;
    currentKm: number;
    longestKm: number;
    increasePct: number;
    weeksAvailable: number;
    minWeeksSafe: number;
  },
): RaceAlternative[] {
  const out: RaceAlternative[] = [];
  const distance = formatRaceDistance(input.race.distanceMeters);
  const adjusted = ctx.classification === 'IMPROBABLE' || ctx.classification === 'INCOMPATIBLE';
  if (adjusted && ctx.recommendedTargetSeconds !== null && ctx.projectedRange) {
    out.push({
      kind: 'ADJUSTED_TIME',
      description: `Meta realista para ${distance}: ${formatRaceTime(ctx.recommendedTargetSeconds)} (faixa de ${formatRaceTime(ctx.projectedRange.fastSeconds)} a ${formatRaceTime(ctx.projectedRange.slowSeconds)}).`,
    });
  }
  if (ctx.readiness !== 'UNSAFE') return out;
  out.push({
    kind: 'LATER_DATE',
    description: `Com a base de hoje, a preparação segura para ${distance} pede cerca de ${ctx.minWeeksSafe} semanas (prova a partir de ${addDays(input.today, ctx.minWeeksSafe * 7)}).`,
  });
  const shorter = [...STANDARD_DISTANCES]
    .reverse()
    .find(
      (meters) =>
        meters < input.race.distanceMeters &&
        minWeeksFor(meters, ctx.currentKm, ctx.longestKm, ctx.increasePct) <= ctx.weeksAvailable,
    );
  if (shorter) {
    out.push({
      kind: 'SHORTER_DISTANCE',
      description: `Nesta data, ${formatRaceDistance(shorter)} cabe numa preparação segura.`,
    });
  }
  if (input.race.distanceMeters <= 21_097) {
    out.push({
      kind: 'RUN_WALK',
      description:
        'Completar alternando corrida e caminhada, sem meta de tempo, com o corpo protegido.',
    });
  }
  out.push({
    kind: 'FINISH_GOAL',
    description: 'Trocar a meta de tempo por completar bem, e buscar o tempo numa próxima prova.',
  });
  return out;
}

function reasonsOf(
  input: FeasibilityInput,
  ctx: {
    chosen: ChosenReference | null;
    currentEstimateSeconds: number | null;
    projectedRange: Range | null;
    readiness: RaceReadiness;
    weeksAvailable: number;
    currentKm: number;
    demand: { peakKm: number; longKm: number };
    reach: { peakKm: number; longKm: number };
    increasePct: number;
    risks: readonly RaceRisk[];
    running: boolean;
  },
): string[] {
  const out: string[] = [];
  const distance = formatRaceDistance(input.race.distanceMeters);
  if (ctx.chosen) {
    const ref = ctx.chosen.reference;
    const origin =
      ref.source === 'RACE_RESULT'
        ? 'prova'
        : ref.source === 'DECLARED'
          ? 'informada por você'
          : ref.source === 'TEST'
            ? 'teste de calibração'
            : 'treino registrado';
    out.push(
      `Referência: ${formatRaceDistance(ref.distanceMeters)} em ${formatRaceTime(ref.seconds)} (${origin}).`,
    );
  } else if (ctx.running) {
    out.push('Ainda não há uma marca recente para estimar o tempo da prova.');
  }
  if (ctx.currentEstimateSeconds !== null) {
    out.push(
      `Estimativa de hoje para ${distance}: cerca de ${formatRaceTime(ctx.currentEstimateSeconds)}.`,
    );
  }
  if (ctx.projectedRange) {
    out.push(
      `Com ${ctx.weeksAvailable} semanas de preparação, a faixa plausível no dia da prova vai de ${formatRaceTime(ctx.projectedRange.fastSeconds)} a ${formatRaceTime(ctx.projectedRange.slowSeconds)}.`,
    );
  }
  const declared = input.race.goalType === 'TIME' ? input.race.declaredTargetSeconds : null;
  if (declared && ctx.projectedRange && declared < ctx.projectedRange.fastSeconds) {
    const pct = Math.round((1 - declared / ctx.projectedRange.fastSeconds) * 100);
    out.push(
      `A meta de ${formatRaceTime(declared)} fica cerca de ${pct}% mais rápida que o melhor cenário plausível no prazo.`,
    );
  }
  if (ctx.running && ctx.demand.peakKm > 0) {
    const reachable =
      ctx.reach.peakKm >= ctx.demand.peakKm && ctx.reach.longKm >= ctx.demand.longKm
        ? 'dá para construir essa base no prazo'
        : `no prazo dá para chegar a ~${km(ctx.reach.peakKm)} km por semana`;
    out.push(
      `Hoje são ~${km(ctx.currentKm)} km por semana; ${distance} pede chegar a ~${km(ctx.demand.peakKm)} km por semana e a um longão de ~${km(ctx.demand.longKm)} km. Subindo no máximo ${ctx.increasePct}% por semana, ${reachable}.`,
    );
  }
  if (ctx.readiness === 'UNSAFE') {
    out.push(
      'O prazo não permite construir essa base sem um salto de carga que aumenta o risco de lesão.',
    );
  }
  if (ctx.risks.includes('ACTIVE_PAIN_OR_INJURY')) {
    out.push(
      'Há dor ou lesão registrada: a progressão fica no ritmo conservador até ela melhorar.',
    );
  }
  if (ctx.risks.includes('LOW_CONSISTENCY')) {
    out.push(
      'A frequência de corrida nas últimas semanas foi irregular: a evolução esperada é menor.',
    );
  }
  return out;
}
