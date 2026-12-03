import {
  ergogenicSchema,
  type Ergogenic,
  type FuelingLimits,
  type MethodologyParameters,
  type NumberRange,
  type RaceClimate,
  type RaceKind,
} from '@movivo/shared';

export interface RaceFuelingRules {
  carbGPerHourByDuration: Record<'UNDER_45' | 'MIN_45_75' | 'MIN_75_150' | 'OVER_150', NumberRange>;
  fluidMlPerHour: NumberRange;
  maxBodyMassLossPct: number;
  sodiumMgPerHour: NumberRange;
  carbLoadingGPerKg: NumberRange;
  carbLoadingMinMinutes: number;
  preRaceMealCarbGPerKg: NumberRange;
  preRaceMealHoursBefore: NumberRange;
  allowedErgogenics: Ergogenic[];
  caffeineMgPerKg: NumberRange;
  bicarbonateGPerKg: NumberRange;
  nitrateMmol: NumberRange;
  trialsRequired: number;
  lastTrialDaysBeforeRace: number;
}

export const DEFAULT_RACE_FUELING_RULES: RaceFuelingRules = {
  carbGPerHourByDuration: {
    UNDER_45: { min: 0, max: 0 },
    MIN_45_75: { min: 0, max: 30 },
    MIN_75_150: { min: 30, max: 60 },
    OVER_150: { min: 60, max: 90 },
  },
  fluidMlPerHour: { min: 400, max: 800 },
  maxBodyMassLossPct: 2,
  sodiumMgPerHour: { min: 300, max: 600 },
  carbLoadingGPerKg: { min: 10, max: 12 },
  carbLoadingMinMinutes: 90,
  preRaceMealCarbGPerKg: { min: 1, max: 4 },
  preRaceMealHoursBefore: { min: 2, max: 4 },
  allowedErgogenics: ['CAFFEINE', 'SODIUM_BICARBONATE', 'NITRATE'],
  caffeineMgPerKg: { min: 3, max: 6 },
  bicarbonateGPerKg: { min: 0.2, max: 0.3 },
  nitrateMmol: { min: 6, max: 8 },
  trialsRequired: 3,
  lastTrialDaysBeforeRace: 7,
};

const NITRATE_MG_PER_MMOL = 62;

function asRange(value: unknown): NumberRange | null {
  if (typeof value !== 'object' || value === null) return null;
  const { min, max } = value as Record<string, unknown>;
  return typeof min === 'number' && typeof max === 'number' && min <= max ? { min, max } : null;
}

const asNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export function raceFuelingRules(params: MethodologyParameters | undefined): RaceFuelingRules {
  const section = params?.raceFueling as Record<string, unknown> | undefined;
  if (!section) return DEFAULT_RACE_FUELING_RULES;
  const d = DEFAULT_RACE_FUELING_RULES;
  const table = (section.carbGPerHourByDuration ?? {}) as Record<string, Record<string, unknown>>;
  const band = (key: keyof RaceFuelingRules['carbGPerHourByDuration']) =>
    asRange(table[key]?.gPerHour) ?? d.carbGPerHourByDuration[key];
  const allowed = Array.isArray(section.allowedErgogenics)
    ? section.allowedErgogenics.filter((v): v is Ergogenic => ergogenicSchema.safeParse(v).success)
    : d.allowedErgogenics;
  return {
    carbGPerHourByDuration: {
      UNDER_45: band('UNDER_45'),
      MIN_45_75: band('MIN_45_75'),
      MIN_75_150: band('MIN_75_150'),
      OVER_150: band('OVER_150'),
    },
    fluidMlPerHour: asRange(section.fluidMlPerHour) ?? d.fluidMlPerHour,
    maxBodyMassLossPct: asNumber(section.maxBodyMassLossPct) ?? d.maxBodyMassLossPct,
    sodiumMgPerHour: asRange(section.sodiumMgPerHour) ?? d.sodiumMgPerHour,
    carbLoadingGPerKg: asRange(section.carbLoadingGPerKg) ?? d.carbLoadingGPerKg,
    carbLoadingMinMinutes: asNumber(section.carbLoadingMinMinutes) ?? d.carbLoadingMinMinutes,
    preRaceMealCarbGPerKg: asRange(section.preRaceMealCarbGPerKg) ?? d.preRaceMealCarbGPerKg,
    preRaceMealHoursBefore: asRange(section.preRaceMealHoursBefore) ?? d.preRaceMealHoursBefore,
    allowedErgogenics: allowed,
    caffeineMgPerKg: asRange(section.caffeineMgPerKg) ?? d.caffeineMgPerKg,
    bicarbonateGPerKg: asRange(section.bicarbonateGPerKg) ?? d.bicarbonateGPerKg,
    nitrateMmol: asRange(section.nitrateMmol) ?? d.nitrateMmol,
    trialsRequired: asNumber(section.trialsRequired) ?? d.trialsRequired,
    lastTrialDaysBeforeRace: asNumber(section.lastTrialDaysBeforeRace) ?? d.lastTrialDaysBeforeRace,
  };
}

export interface FuelingLimitsInput {
  rules: RaceFuelingRules;
  raceKind: RaceKind;
  expectedMinutes: number;
  bodyMassKg: number | null;
  climate: RaceClimate | null;
  daysUntilRace: number;
  sweatRateMlPerHour: number | null;
  clinical: boolean;
}

const roundTo = (value: number, step: number) => Math.round(value / step) * step;
const clampRange = (range: NumberRange, bounds: NumberRange): NumberRange => ({
  min: Math.min(Math.max(range.min, bounds.min), bounds.max),
  max: Math.max(Math.min(range.max, bounds.max), bounds.min),
});

function carbBand(rules: RaceFuelingRules, minutes: number): NumberRange {
  const t = rules.carbGPerHourByDuration;
  if (minutes < 45) return t.UNDER_45;
  if (minutes < 75) return t.MIN_45_75;
  if (minutes <= 150) return t.MIN_75_150;
  return t.OVER_150;
}

function ergogenicFits(kind: Ergogenic, minutes: number, raceKind: RaceKind): boolean {
  if (kind === 'CAFFEINE') return minutes >= 5;
  if (kind === 'SODIUM_BICARBONATE') return minutes <= 60 || raceKind === 'HYROX';
  return minutes <= 90;
}

export function trialsThatFit(rules: RaceFuelingRules, daysUntilRace: number): number {
  const window = daysUntilRace - rules.lastTrialDaysBeforeRace;
  return Math.max(
    0,
    Math.min(rules.trialsRequired, Math.floor(window / 7) + (window >= 1 ? 1 : 0)),
  );
}

export function fuelingLimits(input: FuelingLimitsInput): FuelingLimits {
  const { rules, expectedMinutes: minutes, bodyMassKg: mass } = input;
  const hot = input.climate === 'HOT' || input.climate === 'HOT_HUMID';
  const long = minutes > 150;

  let fluid: NumberRange =
    minutes < 60 ? { min: 0, max: rules.fluidMlPerHour.min } : { ...rules.fluidMlPerHour };
  if (input.sweatRateMlPerHour !== null && mass !== null && minutes >= 60) {
    const allowedLossPerHour = ((rules.maxBodyMassLossPct / 100) * mass * 1000) / (minutes / 60);
    fluid = clampRange(
      {
        min: roundTo(Math.max(0, input.sweatRateMlPerHour - allowedLossPerHour), 50),
        max: roundTo(input.sweatRateMlPerHour, 50),
      },
      rules.fluidMlPerHour,
    );
  } else if (hot && minutes >= 60) {
    fluid = { min: roundTo((fluid.min + fluid.max) / 2, 50), max: fluid.max };
  }

  const sodiumBase = rules.sodiumMgPerHour;
  const sodium: NumberRange =
    minutes < 60
      ? { min: 0, max: sodiumBase.min }
      : hot || long
        ? { min: roundTo((sodiumBase.min + sodiumBase.max) / 2, 50), max: sodiumBase.max }
        : { ...sodiumBase };

  const trials = trialsThatFit(rules, input.daysUntilRace);
  const conservative = trials === 0;
  const ergogenics: FuelingLimits['ergogenics'] = [];
  if (!conservative && !input.clinical && mass !== null) {
    for (const kind of rules.allowedErgogenics) {
      if (!ergogenicFits(kind, minutes, input.raceKind)) continue;
      if (kind === 'CAFFEINE') {
        ergogenics.push({
          kind,
          unit: 'mg',
          dose: {
            min: roundTo(rules.caffeineMgPerKg.min * mass, 25),
            max: roundTo(rules.caffeineMgPerKg.max * mass, 25),
          },
        });
      } else if (kind === 'SODIUM_BICARBONATE') {
        ergogenics.push({
          kind,
          unit: 'g',
          dose: {
            min: Math.round(rules.bicarbonateGPerKg.min * mass),
            max: Math.round(rules.bicarbonateGPerKg.max * mass),
          },
        });
      } else {
        ergogenics.push({
          kind,
          unit: 'mg',
          dose: {
            min: roundTo(rules.nitrateMmol.min * NITRATE_MG_PER_MMOL, 10),
            max: roundTo(rules.nitrateMmol.max * NITRATE_MG_PER_MMOL, 10),
          },
        });
      }
    }
  }

  return {
    expectedMinutes: Math.round(minutes),
    bodyMassKg: mass,
    carbGPerHour: carbBand(rules, minutes),
    fluidMlPerHour: fluid,
    sodiumMgPerHour: sodium,
    carbLoading:
      minutes >= rules.carbLoadingMinMinutes
        ? { gPerKgPerDay: rules.carbLoadingGPerKg, days: long ? 2 : 1 }
        : null,
    preRaceMeal: {
      carbGPerKg: rules.preRaceMealCarbGPerKg,
      hoursBefore: rules.preRaceMealHoursBefore,
    },
    ergogenics,
    trialsRequired: trials,
    lastTrialDaysBefore: rules.lastTrialDaysBeforeRace,
    conservative,
    sweatRateMlPerHour: input.sweatRateMlPerHour,
  };
}

export function expectedRaceMinutes(input: {
  raceKind: RaceKind;
  distanceMeters: number;
  recommendedTargetSeconds: number | null;
  projectedSlowSeconds: number | null;
}): number {
  if (input.recommendedTargetSeconds) return input.recommendedTargetSeconds / 60;
  if (input.projectedSlowSeconds) return input.projectedSlowSeconds / 60;
  const km = input.distanceMeters / 1000;
  if (input.raceKind === 'HYROX') return 90;
  return km * (input.raceKind === 'TRAIL_RUN' ? 10 : 7.5);
}
