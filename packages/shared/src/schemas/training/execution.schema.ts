import { z } from 'zod';

import { hyroxStationSchema } from './endurance.schema';
import { rpeSchema, sessionModalitySchema } from './modality.schema';

export const executionSourceSchema = z.enum([
  'LINK',
  'WHATSAPP_TEXT',
  'WHATSAPP_SCREENSHOT',
  'FIT_FILE',
  'GPX_FILE',
  'STAFF',
  'STRAVA',
]);
export type ExecutionSource = z.infer<typeof executionSourceSchema>;

export const executionStatusSchema = z.enum(['IN_PROGRESS', 'COMPLETED', 'PARTIAL', 'ABANDONED']);
export type ExecutionStatus = z.infer<typeof executionStatusSchema>;

export const executionSetSchema = z.object({
  exerciseId: z.string().trim().min(1).max(80),
  setNumber: z.number().int().min(-12).max(20),
  reps: z.number().int().min(0).max(300).nullable(),
  loadKg: z.number().min(0).max(1_000).nullable(),
  durationSeconds: z.number().int().min(0).max(14_400).nullable(),
  rir: z.number().int().min(0).max(10).nullable(),
  completed: z.boolean(),
});
export type ExecutionSet = z.infer<typeof executionSetSchema>;

export const lapSchema = z.object({
  distanceMeters: z.number().min(0).max(100_000),
  durationSeconds: z.number().min(0).max(86_400),
  avgHeartRate: z.number().int().min(30).max(240).optional(),
});
export type Lap = z.infer<typeof lapSchema>;

export const stationResultSchema = z.object({
  station: hyroxStationSchema,
  durationSeconds: z.number().min(0).max(7_200),
  loadKg: z.number().min(0).max(400).optional(),
});
export type StationResult = z.infer<typeof stationResultSchema>;

export const enduranceMetricsSchema = z.object({
  distanceMeters: z.number().min(0).max(300_000).optional(),
  movingSeconds: z.number().min(0).max(86_400).optional(),
  elapsedSeconds: z.number().min(0).max(86_400).optional(),
  avgPaceSecondsPerKm: z.number().min(100).max(1_800).optional(),
  avgHeartRate: z.number().int().min(30).max(240).optional(),
  maxHeartRate: z.number().int().min(30).max(240).optional(),
  elevationGainMeters: z.number().min(0).max(10_000).optional(),
  cadenceSpm: z.number().int().min(60).max(260).optional(),
  laps: z.array(lapSchema).max(200).optional(),
  stations: z.array(stationResultSchema).max(16).optional(),
});
export type EnduranceMetrics = z.infer<typeof enduranceMetricsSchema>;

export const painReportSchema = z.object({
  region: z.string().trim().min(1).max(40),
  intensity: z.number().int().min(0).max(10),
  during: z.enum(['DURING', 'AFTER', 'NEXT_DAY']),
  character: z.enum(['MUSCLE', 'JOINT', 'SHARP', 'BURNING', 'OTHER']).optional(),
  limitsMovement: z.boolean().optional(),
});
export type PainReport = z.infer<typeof painReportSchema>;

export const executionSummarySchema = z.object({
  modality: sessionModalitySchema,
  status: executionStatusSchema,
  rpe: rpeSchema.nullable(),
  durationMinutes: z.number().int().min(1).max(600).nullable(),
  painReports: z.array(painReportSchema).max(6),
  enjoyment: z.number().int().min(1).max(5).nullable(),
});
export type ExecutionSummary = z.infer<typeof executionSummarySchema>;

export function sessionLoad(rpe: number, minutes: number): number {
  return Math.round(rpe * minutes);
}

export const saveSetsRequestSchema = z.object({
  sets: z.array(executionSetSchema).min(1).max(120),
});
export type SaveSetsRequest = z.infer<typeof saveSetsRequestSchema>;

export const dailyCheckInSchema = z.object({
  energy: z.number().int().min(1).max(5).nullable().optional(),
  sleep: z.number().int().min(1).max(5).nullable().optional(),
  soreness: z.number().int().min(1).max(5).nullable().optional(),
  mood: z.number().int().min(1).max(5).nullable().optional(),
  stress: z.number().int().min(1).max(5).nullable().optional(),
  sleepMinutes: z.number().int().min(60).max(960).nullable().optional(),
  nutrition: z.enum(['ON_TRACK', 'PARTIAL', 'OFF']).nullable().optional(),
});
export type DailyCheckIn = z.infer<typeof dailyCheckInSchema>;

export const finishExecutionRequestSchema = z.object({
  status: executionStatusSchema.exclude(['IN_PROGRESS']),
  rpe: rpeSchema.nullable(),
  feedback: z.string().trim().max(1_000).optional(),
  durationMinutes: z.number().int().min(1).max(600).nullable(),
  painReports: z.array(painReportSchema).max(6),
  enjoyment: z.number().int().min(1).max(5).nullable(),
  checkIn: dailyCheckInSchema.optional(),
});
export type FinishExecutionRequest = z.infer<typeof finishExecutionRequestSchema>;

export const logExternalRequestSchema = z.object({
  modality: sessionModalitySchema,
  performedOn: z.iso.date(),
  rpe: rpeSchema,
  durationMinutes: z.number().int().min(1).max(600),
  painReports: z.array(painReportSchema).max(6).default([]),
  metrics: enduranceMetricsSchema.optional(),
  scheduledSessionId: z.uuid().optional(),
});
export type LogExternalRequest = z.infer<typeof logExternalRequestSchema>;

export const saveMetricsRequestSchema = z.object({
  metrics: enduranceMetricsSchema,
  confirmed: z.boolean(),
});
export type SaveMetricsRequest = z.infer<typeof saveMetricsRequestSchema>;

export const executionViewSchema = z.object({
  id: z.uuid(),
  status: executionStatusSchema,
  source: executionSourceSchema,
  sets: z.array(executionSetSchema),
  metrics: enduranceMetricsSchema.nullable(),
  metricsConfirmed: z.boolean(),
  rpe: z.number().nullable(),
  durationMinutes: z.number().int().nullable(),
  enjoyment: z.number().int().nullable(),
  startedAt: z.string().nullable().optional(),
  feedback: z.string().nullable().optional(),
});
export type ExecutionView = z.infer<typeof executionViewSchema>;
