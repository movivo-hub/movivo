import { z } from 'zod';

export const sessionModalitySchema = z.enum(['STRENGTH', 'RUNNING', 'HYROX', 'EXTERNAL_SPORT']);
export type SessionModality = z.infer<typeof sessionModalitySchema>;

export const SESSION_MODALITY_LABELS: Readonly<Record<SessionModality, string>> = {
  STRENGTH: 'Musculação',
  RUNNING: 'Corrida',
  HYROX: 'HYROX',
  EXTERNAL_SPORT: 'Outro esporte',
};

export const coachedModalitySchema = sessionModalitySchema.exclude(['EXTERNAL_SPORT']);
export type CoachedModality = z.infer<typeof coachedModalitySchema>;

export const externalSportSchema = z.enum([
  'SWIMMING',
  'CYCLING',
  'MARTIAL_ARTS',
  'FOOTBALL',
  'TENNIS',
  'BEACH_SPORTS',
  'CROSS_TRAINING',
  'YOGA_PILATES',
  'DANCE',
  'OTHER',
]);
export type ExternalSport = z.infer<typeof externalSportSchema>;

export const EXTERNAL_SPORT_LABELS: Readonly<Record<ExternalSport, string>> = {
  SWIMMING: 'Natação',
  CYCLING: 'Ciclismo',
  MARTIAL_ARTS: 'Luta / artes marciais',
  FOOTBALL: 'Futebol',
  TENNIS: 'Tênis / raquete',
  BEACH_SPORTS: 'Esportes de areia',
  CROSS_TRAINING: 'Cross training',
  YOGA_PILATES: 'Yoga / pilates',
  DANCE: 'Dança',
  OTHER: 'Outro',
};

export const experienceLevelSchema = z.enum(['NONE', 'BEGINNER', 'INTERMEDIATE', 'ADVANCED']);
export type ExperienceLevel = z.infer<typeof experienceLevelSchema>;

export const rpeSchema = z.number().min(0).max(10);

export const intensityZoneSchema = z.enum(['Z1', 'Z2', 'Z3', 'Z4', 'Z5']);
export type IntensityZone = z.infer<typeof intensityZoneSchema>;

export function rangeSchema(min: number, max: number) {
  return z
    .object({ min: z.number().min(min).max(max), max: z.number().min(min).max(max) })
    .refine((r) => r.min <= r.max, { message: 'O mínimo não pode ser maior que o máximo.' });
}

export const enduranceTargetSchema = z.discriminatedUnion('by', [
  z.object({ by: z.literal('ZONE'), zone: intensityZoneSchema }),
  z.object({ by: z.literal('PACE'), secondsPerKm: rangeSchema(150, 900) }),
  z.object({ by: z.literal('HEART_RATE'), bpm: rangeSchema(60, 220) }),
  z.object({ by: z.literal('RPE'), rpe: rangeSchema(0, 10) }),
]);
export type EnduranceTarget = z.infer<typeof enduranceTargetSchema>;

export const paceReferenceSchema = z.object({
  secondsPerKm: rangeSchema(150, 900),
  treadmill: z.boolean(),
});
export type PaceReference = z.infer<typeof paceReferenceSchema>;

export function paceClock(secondsPerKm: number): string {
  const total = Math.round(secondsPerKm);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function pacePerKm(secondsPerKm: number): string {
  return `${paceClock(secondsPerKm)}/km`;
}

export function paceRangeLabel(range: { min: number; max: number }): string {
  return range.min === range.max
    ? pacePerKm(range.min)
    : `${paceClock(range.min)}–${pacePerKm(range.max)}`;
}

export function treadmillSpeedKmh(secondsPerKm: number): number {
  return Math.round(36_000 / secondsPerKm) / 10;
}

export function treadmillSpeedLabel(range: { min: number; max: number }): string {
  const format = (kmh: number) =>
    kmh.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const slow = treadmillSpeedKmh(range.max);
  const fast = treadmillSpeedKmh(range.min);
  return slow === fast ? `${format(fast)} km/h` : `${format(slow)}–${format(fast)} km/h`;
}

export function paceReferenceParts(reference: PaceReference): { pace: string; treadmill: string } {
  return {
    pace: paceRangeLabel(reference.secondsPerKm),
    treadmill: treadmillSpeedLabel(reference.secondsPerKm),
  };
}

export function paceReferenceLabel(reference: PaceReference): string {
  const { pace, treadmill } = paceReferenceParts(reference);
  return `${pace} · esteira ${treadmill}`;
}

export const OTHER_SPORT_NAME_MAX = 80;

export function externalSportName(sport: ExternalSport, label?: string | null): string {
  if (sport === 'OTHER') {
    const name = label?.trim();
    if (name && name.toLowerCase() !== EXTERNAL_SPORT_LABELS.OTHER.toLowerCase()) return name;
  }
  return EXTERNAL_SPORT_LABELS[sport];
}

export function isUnnamedOtherSport(sport: ExternalSport, label?: string | null): boolean {
  return sport === 'OTHER' && externalSportName(sport, label) === EXTERNAL_SPORT_LABELS.OTHER;
}
