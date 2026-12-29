import { z } from 'zod';

import { weekdaySchema } from '../anamnesis.schema';
import { uuidSchema } from '../common.schema';
import { hyroxSessionContentSchema, runningSessionContentSchema } from './endurance.schema';
import {
  coachedModalitySchema,
  externalSportSchema,
  rpeSchema,
  sessionModalitySchema,
} from './modality.schema';
import { strengthSessionContentSchema } from './strength.schema';

export const externalSportSessionContentSchema = z.object({
  modality: z.literal('EXTERNAL_SPORT'),
  sport: externalSportSchema,
  label: z.string().trim().min(1).max(80),
  plannedMinutes: z.number().int().min(10).max(600),
  plannedRpe: rpeSchema,
});
export type ExternalSportSessionContent = z.infer<typeof externalSportSessionContentSchema>;

export const sessionContentSchema = z.discriminatedUnion('modality', [
  strengthSessionContentSchema,
  runningSessionContentSchema,
  hyroxSessionContentSchema,
  externalSportSessionContentSchema,
]);
export type SessionContent = z.infer<typeof sessionContentSchema>;

export const sessionPrioritySchema = z.enum(['KEY', 'IMPORTANT', 'COMPLEMENTARY']);
export type SessionPriority = z.infer<typeof sessionPrioritySchema>;

export const SESSION_PRIORITY_LABELS: Readonly<Record<SessionPriority, string>> = {
  KEY: 'Sessão-chave',
  IMPORTANT: 'Importante',
  COMPLEMENTARY: 'Complementar',
};

export const planSessionKeySchema = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9_]{0,23}$/, 'Use letras maiúsculas, números e _.');

export const planSessionSchema = z
  .object({
    key: planSessionKeySchema,
    title: z.string().trim().min(1).max(80),
    purpose: z.string().trim().min(1).max(300),
    priority: sessionPrioritySchema,
    weeklyFrequency: z.number().int().min(1).max(7),
    estimatedMinutes: z.number().int().min(5).max(300),
    estimatedRpe: rpeSchema,
    content: sessionContentSchema,
    weekdays: z.array(weekdaySchema).max(7).optional(),
  })
  .refine((s) => s.content.modality !== 'EXTERNAL_SPORT' || s.priority !== 'KEY', {
    message: 'Esporte externo não é sessão-chave do plano MOVIVO.',
    path: ['priority'],
  })
  .refine((s) => !s.weekdays || s.weekdays.length <= s.weeklyFrequency, {
    message: 'Há mais dias marcados do que vezes por semana.',
    path: ['weekdays'],
  })
  .refine((s) => !s.weekdays || new Set(s.weekdays).size === s.weekdays.length, {
    message: 'A mesma sessão não pode cair duas vezes no mesmo dia.',
    path: ['weekdays'],
  });
export type PlanSession = z.infer<typeof planSessionSchema>;

export const mesocycleSchema = z.enum(['ADAPTATION', 'HYPERTROPHY', 'STRENGTH', 'DELOAD']);
export type Mesocycle = z.infer<typeof mesocycleSchema>;

export const MESOCYCLE_LABELS: Readonly<Record<Mesocycle, string>> = {
  ADAPTATION: 'Adaptação',
  HYPERTROPHY: 'Hipertrofia',
  STRENGTH: 'Força',
  DELOAD: 'Recuperação (deload)',
};

export const planPhaseSchema = z.object({
  name: z.string().trim().min(1).max(60),
  focus: z.string().trim().min(1).max(200),
  weeks: z.number().int().min(1).max(16),
  endsWithDeload: z.boolean(),
  mesocycle: mesocycleSchema.optional(),
});
export type PlanPhase = z.infer<typeof planPhaseSchema>;

export const modalityPrioritySchema = z.object({
  modality: coachedModalitySchema,
  priority: z.number().int().min(1).max(3),
});

export const sessionCombinationSchema = z
  .object({
    keys: z.tuple([planSessionKeySchema, planSessionKeySchema]),
    weeklyFrequency: z.number().int().min(1).max(7),
  })
  .refine((c) => c.keys[0] !== c.keys[1], {
    message: 'Uma sessão não se combina com ela mesma.',
    path: ['keys'],
  });
export type SessionCombination = z.infer<typeof sessionCombinationSchema>;

export const trainingPlanStructureSchema = z
  .object({
    summary: z.string().trim().min(1).max(600),
    modalityPriorities: z.array(modalityPrioritySchema).min(1).max(3),
    phases: z.array(planPhaseSchema).min(1).max(8),
    sessions: z.array(planSessionSchema).min(1).max(14),
    combinations: z.array(sessionCombinationSchema).max(7).optional(),
  })
  .superRefine((plan, ctx) => {
    const keys = new Set<string>();
    plan.sessions.forEach((session, index) => {
      if (keys.has(session.key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['sessions', index, 'key'],
          message: 'Chave de sessão repetida.',
        });
      }
      keys.add(session.key);
    });
    const prioritized = new Set(plan.modalityPriorities.map((p) => p.modality));
    plan.sessions.forEach((session, index) => {
      const modality = session.content.modality;
      if (modality !== 'EXTERNAL_SPORT' && !prioritized.has(modality)) {
        ctx.addIssue({
          code: 'custom',
          path: ['sessions', index, 'content', 'modality'],
          message: 'Sessão de modalidade sem prioridade definida no plano.',
        });
      }
    });
  });
export type TrainingPlanStructure = z.infer<typeof trainingPlanStructureSchema>;

export const planStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'SUPERSEDED']);
export type PlanStatus = z.infer<typeof planStatusSchema>;

export const daySlotSchema = z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'ANY']);
export type DaySlot = z.infer<typeof daySlotSchema>;

export const scheduledSessionStatusSchema = z.enum([
  'PLANNED',
  'DONE',
  'PARTIAL',
  'MISSED',
  'SKIPPED',
  'MOVED',
]);
export type ScheduledSessionStatus = z.infer<typeof scheduledSessionStatusSchema>;

export const scheduleChangeSourceSchema = z.enum(['PLANNER', 'STUDENT', 'COACHING', 'STAFF']);
export type ScheduleChangeSource = z.infer<typeof scheduleChangeSourceSchema>;

export const scheduledSessionSchema = z.object({
  id: uuidSchema,
  planSessionKey: z.string(),
  modality: sessionModalitySchema,
  scheduledOn: z.iso.date(),
  slot: daySlotSchema,
  status: scheduledSessionStatusSchema,
});
export type ScheduledSession = z.infer<typeof scheduledSessionSchema>;

export const sessionAdjustmentSchema = z.object({
  shorten: z
    .object({
      targetMinutes: z.number().int().min(10).max(240),
      factor: z.number().min(0.2).max(1),
    })
    .optional(),
  recovery: z.object({ minRir: z.number().int().min(0).max(5) }).optional(),
  progress: z.object({ factor: z.number().min(1).max(1.5) }).optional(),
  substitutions: z
    .array(
      z.object({
        fromExerciseId: z.string().min(1).max(80),
        toExerciseId: z.string().min(1).max(80),
        toName: z.string().min(1).max(120),
      }),
    )
    .max(10)
    .optional(),
});
export type SessionAdjustment = z.infer<typeof sessionAdjustmentSchema>;
