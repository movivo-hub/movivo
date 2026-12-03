import type { HyroxStation } from '../training/endurance.schema';

export type StreakDayState = 'DONE' | 'REST' | 'MISSED' | 'PENDING' | 'FUTURE';

export interface StudentStreak {
  current: number;
  best: number;
  activeToday: boolean;
  days: { date: string; state: StreakDayState }[];
}

export interface StudentConsistency {
  adherencePct: number | null;
  sessions28d: number;
  minutes28d: number;
}

export interface StrengthProgress {
  exerciseId: string;
  name: string;
  sessions: number;
  points: { date: string; topLoadKg: number | null; reps: number | null; e1rmKg: number | null }[];
}

export interface RunningProgress {
  runs: number;
  totalKm: number;
  longestKm: number;
  bestPaceSecondsPerKm: number | null;
  points: {
    date: string;
    distanceKm: number;
    paceSecondsPerKm: number | null;
    avgHeartRate: number | null;
  }[];
  weeks: { weekStart: string; km: number }[];
}

export interface HyroxProgress {
  sessions: number;
  points: { date: string; totalSeconds: number | null }[];
  stations: {
    station: HyroxStation;
    firstSeconds: number;
    bestSeconds: number;
    lastSeconds: number;
  }[];
}

export interface PersonalRecord {
  label: string;
  value: string;
  date: string;
}

export type PredictionConfidence = 'HIGH' | 'MEDIUM' | 'LOW';

export interface RacePrediction {
  race: '5K' | '10K' | 'HALF' | 'MARATHON';
  km: number;
  seconds: number;
  paceSecondsPerKm: number;
  confidence: PredictionConfidence;
}

export interface HyroxPrediction {
  seconds: number;
  runSeconds: number;
  stationsSeconds: number;
  roxzoneSeconds: number;
  measuredStations: number;
  confidence: PredictionConfidence;
}

export interface StudentPredictions {
  basedOn: { date: string; distanceKm: number; seconds: number } | null;
  running: RacePrediction[];
  hyrox: HyroxPrediction | null;
}

export interface StudentProgress {
  streak: StudentStreak;
  consistency: StudentConsistency;
  strength: StrengthProgress[];
  running: RunningProgress | null;
  hyrox: HyroxProgress | null;
  records: PersonalRecord[];
  predictions: StudentPredictions;
}
