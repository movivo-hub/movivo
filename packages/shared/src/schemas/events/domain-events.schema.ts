import { z } from 'zod';

export const domainEventTypeSchema = z.enum([
  'OnboardingCompleted',
  'StrategyDefined',
  'PlanVersionPublished',
  'NutritionPlanPublished',
  'SessionScheduled',
  'SessionRescheduled',
  'SessionExecuted',
  'SessionMissed',
  'FoodLogged',
  'CheckInSubmitted',
  'BodyAssessmentRecorded',
  'ConstraintChanged',
  'RoutineChangeRequested',
  'RaceRegistered',
  'PreferenceObserved',
  'InboundMessageReceived',
  'ProposalCreated',
  'DecisionMade',
  'DecisionExecuted',
  'SafetySignalRaised',
  'ExceptionOpened',
  'ExceptionResolved',
  'MethodologyPublished',
  'SubscriptionActivated',
  'SubscriptionPaymentFailed',
  'SubscriptionCanceled',
]);
export type DomainEventType = z.infer<typeof domainEventTypeSchema>;

export const EVENT_TEXT_MAX_CHARS = 1_000;

export const domainEventPayloadSchema = z.record(
  z.string(),
  z.union([z.string().max(EVENT_TEXT_MAX_CHARS), z.number(), z.boolean(), z.null()]),
);
export type DomainEventPayload = z.infer<typeof domainEventPayloadSchema>;
