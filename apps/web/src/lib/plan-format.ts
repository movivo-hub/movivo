import {
  paceClock,
  treadmillSpeedLabel,
  withoutEmDash,
  type EnduranceTarget,
  type PaceReference,
  type PlanRead,
  type PlanSession,
  type RunningSegment,
  type StrengthExercise,
  type StrengthTechnique,
  type Weekday,
} from '@movivo/shared';

export type TrainingPlan = NonNullable<PlanRead['training']>;
export type NutritionStructure = NonNullable<PlanRead['nutrition']>['structure'];

export const text = (value: string): string => withoutEmDash(value).trim();

export const ENERGY_LABELS: Readonly<Record<string, string>> = {
  DEFICIT: 'Déficit moderado de calorias',
  MAINTENANCE: 'Manutenção de calorias',
  SURPLUS: 'Superávit moderado de calorias',
  RECOMPOSITION: 'Recomposição corporal',
  PERFORMANCE_FUELING: 'Calorias para o desempenho',
};

export const SEGMENT_LABELS: Readonly<Record<RunningSegment['type'], string>> = {
  WARMUP: 'Aquecimento',
  STEADY: 'Contínuo',
  WORK: 'Estímulo',
  RECOVERY: 'Recuperação',
  STRIDES: 'Educativos/acelerações',
  COOLDOWN: 'Desaquecimento',
};

export const TECHNIQUE_LABELS: Readonly<Record<StrengthTechnique, string>> = {
  DROP_SET: 'drop-set',
  REST_PAUSE: 'rest-pause',
  CLUSTER_SET: 'cluster',
  SUPERSET: 'superset',
  ISOMETRIC_HOLD: 'isometria',
  CONTROLLED_TEMPO: 'cadência controlada',
  PYRAMID: 'pirâmide',
};

export const TECHNIQUE_GLOSSARY: Readonly<Record<StrengthTechnique, string>> = {
  DROP_SET: 'Ao chegar perto da falha, reduz a carga e continua a série sem descansar.',
  REST_PAUSE: 'Pausa curta (10 a 20 s) perto da falha e continua a série com a mesma carga.',
  CLUSTER_SET: 'A série é dividida em blocos menores com pausas curtas entre eles.',
  SUPERSET: 'Dois exercícios feitos em sequência, sem descanso entre eles.',
  ISOMETRIC_HOLD: 'Contração mantida numa posição fixa, sem movimento da articulação.',
  CONTROLLED_TEMPO: 'Execução com tempo controlado na descida e/ou na subida do movimento.',
  PYRAMID: 'A carga sobe (ou desce) a cada série, com as repetições variando na direção oposta.',
};

export const LOAD_LABELS: Readonly<Record<StrengthExercise['loadStrategy'], string>> = {
  BODYWEIGHT: 'Peso corporal',
  FIXED_LOAD: 'Carga fixa',
  DOUBLE_PROGRESSION: 'Dupla progressão',
  RIR: 'Por reserva (RIR)',
};

export const LOAD_GLOSSARY: Readonly<Record<StrengthExercise['loadStrategy'], string>> = {
  BODYWEIGHT: 'o próprio peso do corpo é a carga.',
  FIXED_LOAD: 'use a carga indicada pelo profissional.',
  DOUBLE_PROGRESSION:
    'quando completar o topo da faixa de repetições em todas as séries, suba a carga.',
  RIR: 'escolha a carga que deixe as repetições em reserva indicadas ao fim da série.',
};

export const WEEK: readonly Weekday[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

export const WEEKDAY_NAMES: Readonly<Record<Weekday, string>> = {
  MON: 'Segunda',
  TUE: 'Terça',
  WED: 'Quarta',
  THU: 'Quinta',
  FRI: 'Sexta',
  SAT: 'Sábado',
  SUN: 'Domingo',
};

export function restLabel(seconds: number): string {
  if (seconds <= 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

export function amount(entry: {
  durationSeconds?: number;
  reps?: { min: number; max: number };
}): string {
  if (entry.durationSeconds !== undefined) return restLabel(entry.durationSeconds);
  if (!entry.reps) return '';
  const { min, max } = entry.reps;
  return min === max ? `${min} reps` : `${min}–${max} reps`;
}

export function volume(distanceMeters?: number, durationSeconds?: number): string {
  if (distanceMeters !== undefined) {
    return distanceMeters >= 1000
      ? `${(distanceMeters / 1000).toLocaleString('pt-BR')} km`
      : `${distanceMeters} m`;
  }
  const seconds = durationSeconds ?? 0;
  return seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
}

export function targetLabel(target: EnduranceTarget): string {
  switch (target.by) {
    case 'ZONE':
      return `zona ${target.zone.slice(1)}`;
    case 'PACE':
      return `ritmo ${paceClock(target.secondsPerKm.min)}–${paceClock(target.secondsPerKm.max)}/km`;
    case 'HEART_RATE':
      return `FC ${target.bpm.min}–${target.bpm.max} bpm`;
    case 'RPE':
      return `esforço ${target.rpe.min}–${target.rpe.max}/10`;
  }
}

export function referenceLabels(
  reference: PaceReference | undefined,
  target?: EnduranceTarget,
): { pace: string; speed: string } {
  if (!reference) return { pace: '–', speed: '–' };
  const range = reference.secondsPerKm;
  const pace =
    range.min === range.max
      ? paceClock(range.min)
      : `${paceClock(range.min)}–${paceClock(range.max)}`;
  return {
    pace: target?.by === 'PACE' ? '–' : `~${pace}`,
    speed: `~${treadmillSpeedLabel(range).replace(' km/h', '')}`,
  };
}

export function brDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

export function addWeeks(iso: string, weeks: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + weeks * 7 - 1);
  return date.toISOString().slice(0, 10);
}

export const planWeeks = (training: TrainingPlan): number =>
  training.structure.phases.reduce((sum, phase) => sum + phase.weeks, 0);

export const kcal = (value: number): string => value.toLocaleString('pt-BR');

export const liters = (ml: number): string => `${(ml / 1000).toLocaleString('pt-BR')} L`;

export function sessionWeekdays(training: TrainingPlan, session: PlanSession): Weekday[] {
  const days = new Set<Weekday>(session.weekdays ?? []);
  if (days.size === 0) {
    training.baseWeek
      .filter((entry) => entry.planSessionKey === session.key)
      .forEach((entry) => days.add(entry.weekday));
  }
  return WEEK.filter((day) => days.has(day));
}

export interface DayGroup {
  day: Weekday | null;
  sessions: PlanSession[];
}

export function weekGroups(training: TrainingPlan): DayGroup[] {
  const byDay = new Map<Weekday | null, PlanSession[]>();
  for (const session of training.structure.sessions) {
    const days = sessionWeekdays(training, session);
    const targets = days.length === 0 ? [null] : days;
    for (const day of targets) byDay.set(day, [...(byDay.get(day) ?? []), session]);
  }
  return [...WEEK, null]
    .filter((day) => byDay.has(day))
    .map((day) => ({ day, sessions: byDay.get(day) ?? [] }));
}

export const dayName = (day: Weekday | null): string =>
  day ? WEEKDAY_NAMES[day] : 'Dia a definir';
