import type { DailyTargets, EnergyStrategy } from '@movivo/shared';

import type { NutritionRules, ProteinGoalKey, Range } from './params';
import {
  NON_TRAINING_ACTIVITY,
  trainingDayExtraKcal,
  trainingDaysOf,
  type TrainingWeek,
} from './session-energy';

const KCAL_PER_KG = 7_700;
const OBESITY_BMI = 30;
const EXCESS_WEIGHT_SHARE = 0.25;
const OUTLOOK_WEEKS = 12;
const REAL_LIFE_SHARE = 0.5;
const STEADY_KG = 1;
const LEARNED_ENERGY_SHARE = 0.15;

export interface BodyInputs {
  sex: 'MALE' | 'FEMALE';
  ageYears: number;
  heightCm: number;
  weightKg: number;
  bodyFatPercent?: number | null;
}

export function basalMetabolicRate(
  body: BodyInputs,
  method: NutritionRules['estimationMethod'],
): number {
  if (method === 'KATCH_MCARDLE' && body.bodyFatPercent != null) {
    const leanMass = body.weightKg * (1 - body.bodyFatPercent / 100);
    return Math.round(370 + 21.6 * leanMass);
  }
  const base = 10 * body.weightKg + 6.25 * body.heightCm - 5 * body.ageYears;
  return Math.round(base + (body.sex === 'MALE' ? 5 : -161));
}

export function referenceWeightKg({ weightKg, heightCm }: BodyInputs): number {
  const limit = OBESITY_BMI * (heightCm / 100) ** 2;
  return weightKg <= limit ? weightKg : limit + (weightKg - limit) * EXCESS_WEIGHT_SHARE;
}

export interface EnergyEstimate {
  bmr: number;
  restDayKcal: number;
  trainingDayKcal: number;
}

export function estimateExpenditure(
  body: BodyInputs,
  week: TrainingWeek,
  rules: Pick<NutritionRules, 'estimationMethod'>,
): EnergyEstimate {
  const bmr = basalMetabolicRate(body, rules.estimationMethod);
  const restDayKcal = Math.round(bmr * NON_TRAINING_ACTIVITY);
  return {
    bmr,
    restDayKcal,
    trainingDayKcal: restDayKcal + trainingDayExtraKcal(week, body.weightKg),
  };
}

export function learnedEnergyWithin(learnedKcal: number, restDayKcal: number): number {
  const limit = Math.round(restDayKcal * LEARNED_ENERGY_SHARE);
  return Math.max(-limit, Math.min(limit, learnedKcal));
}

export function energyRangeFor(
  strategy: EnergyStrategy,
  expenditureKcal: number,
  rules: NutritionRules,
  sex: 'MALE' | 'FEMALE',
): Range {
  const scale = (pct: Range | null, sign: -1 | 1, fallback: Range): Range => {
    const r = pct ?? fallback;
    const a = expenditureKcal * (1 + (sign * r.min) / 100);
    const b = expenditureKcal * (1 + (sign * r.max) / 100);
    return { min: Math.round(Math.min(a, b)), max: Math.round(Math.max(a, b)) };
  };
  let range: Range;
  switch (strategy) {
    case 'DEFICIT':
      range = scale(rules.deficitPct, -1, { min: 10, max: 20 });
      break;
    case 'SURPLUS':
      range = scale(rules.surplusPct, 1, { min: 5, max: 10 });
      break;
    case 'RECOMPOSITION':
      range = scale(rules.recompositionPct, -1, { min: 0, max: 10 });
      break;
    case 'PERFORMANCE_FUELING':
      range = {
        min: Math.round(expenditureKcal * 0.97),
        max: Math.round(expenditureKcal * 1.1),
      };
      break;
    case 'MAINTENANCE':
      range = { min: Math.round(expenditureKcal * 0.95), max: Math.round(expenditureKcal * 1.05) };
      break;
  }
  const floor = rules.energyFloorKcal[sex];
  return floor === null
    ? range
    : { min: Math.max(range.min, floor), max: Math.max(range.max, floor) };
}

export type ProteinFocus = Extract<ProteinGoalKey, 'HYPERTROPHY' | 'ENDURANCE' | 'HEALTH'>;

export function proteinGoalKey(strategy: EnergyStrategy, focus: ProteinFocus): ProteinGoalKey {
  if (strategy === 'RECOMPOSITION') return 'RECOMPOSITION';
  if (strategy === 'DEFICIT') return 'FAT_LOSS';
  if (strategy === 'SURPLUS') return 'HYPERTROPHY';
  return focus;
}

export interface DayBounds {
  energyKcal: Range;
  proteinG: Range;
  fatMinG: number | null;
  fiberMinG: number | null;
  waterMinMl: number | null;
}

export function dayBounds(
  strategy: EnergyStrategy,
  expenditureKcal: number,
  body: BodyInputs,
  rules: NutritionRules,
  focus: ProteinFocus,
): DayBounds {
  const energyKcal = energyRangeFor(strategy, expenditureKcal, rules, body.sex);
  const protein = rules.proteinGPerKg[proteinGoalKey(strategy, focus)];
  const kg = referenceWeightKg(body);
  return {
    energyKcal,
    proteinG: protein
      ? { min: Math.round(protein.min * kg), max: Math.round(protein.max * kg) }
      : { min: 0, max: Number.POSITIVE_INFINITY },
    fatMinG: rules.fatMinGPerKg === null ? null : Math.round(rules.fatMinGPerKg * kg),
    fiberMinG:
      rules.fiberGPer1000Kcal === null
        ? null
        : Math.round((rules.fiberGPer1000Kcal * energyKcal.min) / 1000),
    waterMinMl: rules.waterMlPerKg === null ? null : Math.round(rules.waterMlPerKg * kg),
  };
}

export function weeklyLossPct(expenditureKcal: number, intakeKcal: number, weightKg: number) {
  const deficit = Math.max(0, expenditureKcal - intakeKcal);
  return ((deficit * 7) / KCAL_PER_KG / weightKg) * 100;
}

export function minIntakeForWeeklyLoss(
  expenditureKcal: number,
  weightKg: number,
  maxWeeklyLossPct: number,
): number {
  return expenditureKcal - ((maxWeeklyLossPct / 100) * weightKg * KCAL_PER_KG) / 7;
}

export interface WeightOutlook {
  weeks: number;
  direction: 'LOSS' | 'GAIN' | 'STEADY';
  kg: Range | null;
}

const middleOf = ({ min, max }: Range) => (min + max) / 2;

export function weightOutlook(
  body: BodyInputs,
  week: TrainingWeek,
  plan: Record<'trainingDay' | 'restDay', Pick<DailyTargets, 'energyKcal'>> & {
    energyAdjustmentKcal?: number | undefined;
  },
): WeightOutlook {
  const spent = estimateExpenditure(body, week, { estimationMethod: 'MIFFLIN_ST_JEOR' });
  const learned = plan.energyAdjustmentKcal ?? 0;
  const trainingDays = trainingDaysOf(week);
  const weeklyKcal =
    trainingDays * (middleOf(plan.trainingDay.energyKcal) - spent.trainingDayKcal - learned) +
    (7 - trainingDays) * (middleOf(plan.restDay.energyKcal) - spent.restDayKcal - learned);
  const kg = (weeklyKcal * OUTLOOK_WEEKS) / KCAL_PER_KG;
  const full = Math.round(Math.abs(kg));
  if (full <= STEADY_KG) return { weeks: OUTLOOK_WEEKS, direction: 'STEADY', kg: null };
  return {
    weeks: OUTLOOK_WEEKS,
    direction: kg < 0 ? 'LOSS' : 'GAIN',
    kg: { min: Math.max(1, Math.floor(full * REAL_LIFE_SHARE)), max: full },
  };
}

export function macroKcal(targets: Pick<DailyTargets, 'proteinG' | 'carbsG' | 'fatG'>): number {
  return targets.proteinG * 4 + targets.carbsG * 4 + targets.fatG * 9;
}
