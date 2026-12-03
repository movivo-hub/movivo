import { z } from 'zod';

import { uuidSchema } from '../common.schema';
import { constraintSchema, preferenceSchema } from '../student/student-state.schema';
import { daySlotSchema } from '../training/plan.schema';
import { coachedModalitySchema } from '../training/modality.schema';
import { mealSlotSchema } from '../nutrition/nutrition.schema';

export const coachingDomainSchema = z.enum([
  'TRAINING',
  'NUTRITION',
  'GOALS',
  'SCHEDULE',
  'STATE',
  'COMMUNICATION',
]);
export type CoachingDomain = z.infer<typeof coachingDomainSchema>;

const isoDate = z.iso.date();

export const substitutionReasonSchema = z.enum([
  'PREFERENCE',
  'EQUIPMENT',
  'DIFFICULTY',
  'DISCOMFORT',
  'OTHER',
]);
export type SubstitutionReason = z.infer<typeof substitutionReasonSchema>;

export const coachingActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('RESCHEDULE_WEEK'),
    weekStart: isoDate,
    assignments: z
      .array(
        z.object({
          planSessionKey: z.string().min(1).max(24),
          date: isoDate,
          slot: daySlotSchema,
        }),
      )
      .max(14),
    dropped: z.array(z.string().min(1).max(24)).max(14),
  }),
  z.object({
    type: z.literal('ADD_SESSION'),
    weekStart: isoDate,
    planSessionKey: z.string().min(1).max(24),
    date: isoDate,
    slot: daySlotSchema,
  }),
  z.object({
    type: z.literal('SUBSTITUTE_EXERCISE'),
    planSessionKey: z.string().min(1).max(24),
    fromExerciseId: z.string().min(1).max(80),
    toExerciseId: z.string().min(1).max(80),
    reason: substitutionReasonSchema,
    scope: z.enum(['NEXT_SESSION', 'PLAN']),
  }),
  z.object({
    type: z.literal('SHORTEN_SESSION'),
    scheduledSessionId: uuidSchema,
    targetMinutes: z.number().int().min(10).max(240),
  }),
  z.object({
    type: z.literal('ADJUST_WEEKLY_VOLUME'),
    modality: coachedModalitySchema,
    percentChange: z.number().min(-60).max(30),
    weeks: z.number().int().min(1).max(4),
  }),
  z.object({ type: z.literal('PUBLISH_TRAINING_PLAN'), planId: uuidSchema }),
  z.object({ type: z.literal('PUBLISH_NUTRITION_PLAN'), planId: uuidSchema }),
  z.object({ type: z.literal('PUBLISH_RACE_FUELING'), protocolId: uuidSchema }),
  z.object({
    type: z.literal('ADJUST_ENERGY_TARGET'),
    deltaKcal: z.number().int().min(-600).max(600),
  }),
  z.object({
    type: z.literal('ADJUST_MEAL_GUIDANCE'),
    slot: mealSlotSchema,
    guidance: z.string().trim().min(1).max(300),
    examples: z.array(z.string().trim().min(1).max(200)).min(1).max(5),
  }),
  z.object({ type: z.literal('DEFINE_STRATEGY'), goalId: uuidSchema }),
  z.object({ type: z.literal('RECORD_PREFERENCE'), preference: preferenceSchema }),
  z.object({ type: z.literal('RECORD_CONSTRAINT'), constraint: constraintSchema }),
  z.object({
    type: z.literal('SEND_MESSAGE'),
    purpose: z.enum(['ROUTINE', 'OPPORTUNITY', 'INVESTIGATION', 'SAFETY']),
    text: z.string().trim().min(1).max(2_000),
  }),
  z.object({
    type: z.literal('ASK_STUDENT'),
    question: z.string().trim().min(1).max(500),
    options: z.array(z.string().trim().min(1).max(60)).max(4).optional(),
  }),
]);
export type CoachingAction = z.infer<typeof coachingActionSchema>;
export type CoachingActionType = CoachingAction['type'];

export const coachingActionTypeSchema = z.enum([
  'RESCHEDULE_WEEK',
  'ADD_SESSION',
  'SUBSTITUTE_EXERCISE',
  'SHORTEN_SESSION',
  'ADJUST_WEEKLY_VOLUME',
  'PUBLISH_TRAINING_PLAN',
  'PUBLISH_NUTRITION_PLAN',
  'PUBLISH_RACE_FUELING',
  'ADJUST_ENERGY_TARGET',
  'ADJUST_MEAL_GUIDANCE',
  'DEFINE_STRATEGY',
  'RECORD_PREFERENCE',
  'RECORD_CONSTRAINT',
  'SEND_MESSAGE',
  'ASK_STUDENT',
]);

export const ACTION_DOMAIN: Readonly<Record<CoachingActionType, CoachingDomain>> = {
  RESCHEDULE_WEEK: 'SCHEDULE',
  ADD_SESSION: 'TRAINING',
  SUBSTITUTE_EXERCISE: 'TRAINING',
  SHORTEN_SESSION: 'TRAINING',
  ADJUST_WEEKLY_VOLUME: 'TRAINING',
  PUBLISH_TRAINING_PLAN: 'TRAINING',
  PUBLISH_NUTRITION_PLAN: 'NUTRITION',
  PUBLISH_RACE_FUELING: 'NUTRITION',
  ADJUST_ENERGY_TARGET: 'NUTRITION',
  ADJUST_MEAL_GUIDANCE: 'NUTRITION',
  DEFINE_STRATEGY: 'GOALS',
  RECORD_PREFERENCE: 'STATE',
  RECORD_CONSTRAINT: 'STATE',
  SEND_MESSAGE: 'COMMUNICATION',
  ASK_STUDENT: 'COMMUNICATION',
};

export const uncertaintySchema = z.enum(['LOW', 'MEDIUM', 'HIGH']);
export type Uncertainty = z.infer<typeof uncertaintySchema>;

export const coachingProposalSchema = z.object({
  action: coachingActionSchema,
  rationale: z.array(z.string().trim().min(1).max(300)).min(1).max(6),
  evidence: z.array(z.string().trim().min(1).max(200)).max(10),
  assumptions: z.array(z.string().trim().min(1).max(200)).max(5),
  uncertainty: uncertaintySchema,
  expectedOutcome: z.string().trim().min(1).max(300),
});
export type CoachingProposal = z.infer<typeof coachingProposalSchema>;

export const proposalStatusSchema = z.enum([
  'PENDING',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'SUPERSEDED',
]);
export type ProposalStatus = z.infer<typeof proposalStatusSchema>;

export const autonomyLevelSchema = z.enum(['AUTO', 'AUTO_WITH_LIMITS', 'ASK', 'ESCALATE']);
export type AutonomyLevel = z.infer<typeof autonomyLevelSchema>;

export const decisionVerdictSchema = z.enum(['EXECUTE', 'ASK', 'ESCALATE', 'BLOCK']);
export type DecisionVerdict = z.infer<typeof decisionVerdictSchema>;

export const decisionActorSchema = z.enum(['POLICY_ENGINE', 'STAFF']);

export const executionStatusOfDecisionSchema = z.enum(['SUCCEEDED', 'FAILED', 'SKIPPED']);

export const safetySignalKindSchema = z.enum([
  'PARQ_POSITIVE',
  'CHEST_PAIN',
  'FAINTING_OR_DIZZINESS',
  'SHORTNESS_OF_BREATH',
  'SEVERE_PAIN',
  'PERSISTENT_PAIN',
  'NEW_INJURY',
  'MEDICATION_CHANGE',
  'PREGNANCY',
  'RECENT_SURGERY',
  'EATING_DISORDER_SIGNS',
  'RAPID_WEIGHT_CHANGE',
  'MENTAL_DISTRESS',
  'ALLERGIC_REACTION',
  'HIGH_BLOOD_PRESSURE',
  'OTHER',
]);
export type SafetySignalKind = z.infer<typeof safetySignalKindSchema>;

export const safetySeveritySchema = z.enum(['ATTENTION', 'URGENT', 'EMERGENCY']);
export type SafetySeverity = z.infer<typeof safetySeveritySchema>;

export const NON_BLOCKING_SIGNAL_KINDS: readonly SafetySignalKind[] = [
  'SEVERE_PAIN',
  'PERSISTENT_PAIN',
  'NEW_INJURY',
];

export const safetyScopeSchema = z.enum(['TRAINING', 'NUTRITION', 'ALL']);
export type SafetyScope = z.infer<typeof safetyScopeSchema>;

export const safetySignalSchema = z.object({
  kind: safetySignalKindSchema,
  severity: safetySeveritySchema,
  scope: safetyScopeSchema,
  evidence: z.string().trim().min(1).max(400),
});
export type SafetySignal = z.infer<typeof safetySignalSchema>;

export const exceptionKindSchema = z.enum([
  'SAFETY',
  'NO_APPLICABLE_POLICY',
  'PROTOCOL_REVIEW',
  'STUDENT_REVIEW_REQUEST',
  'DECISION_FAILURE',
  'CONVERSATION_TAKEOVER',
  'MEDICAL_EXAM',
]);
export type ExceptionKind = z.infer<typeof exceptionKindSchema>;

export const exceptionPrioritySchema = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
export type ExceptionPriority = z.infer<typeof exceptionPrioritySchema>;

export const reviewUrgencySchema = z.enum(['MANDATORY', 'OPTIONAL']);
export type ReviewUrgency = z.infer<typeof reviewUrgencySchema>;

export const exceptionStatusSchema = z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED']);
export type ExceptionStatus = z.infer<typeof exceptionStatusSchema>;
