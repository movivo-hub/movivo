import { type BiologicalSex, ParqState, SubscriptionStatus } from '@movivo/shared';
import { pgEnum } from 'drizzle-orm/pg-core';

function valuesOf<T extends Record<string, string>>(source: T): [T[keyof T], ...T[keyof T][]] {
  const values = Object.values(source) as T[keyof T][];
  const [first, ...rest] = values;
  if (first === undefined) throw new Error('enum compartilhado sem valores');
  return [first, ...rest];
}

const BIOLOGICAL_SEX = {
  MALE: 'MALE',
  FEMALE: 'FEMALE',
} as const satisfies Record<BiologicalSex, BiologicalSex>;

export const biologicalSexEnum = pgEnum('biological_sex', valuesOf(BIOLOGICAL_SEX));

export const userStatusEnum = pgEnum('user_status', [
  'ONBOARDING',
  'TRIAL',
  'ACTIVE',
  'CHURNED',
  'PAUSED',
]);

export const userRoleEnum = pgEnum('user_role', [
  'USER',
  'PROFESSIONAL',
  'ADMIN',
  'MARKETING',
  'FINANCE',
  'SUPPORT',
  'ENGINEERING',
  'DPO',
]);

export const staffRoleEnum = pgEnum('staff_role', [
  'PROFESSIONAL',
  'ADMIN',
  'MARKETING',
  'FINANCE',
  'SUPPORT',
  'ENGINEERING',
  'DPO',
]);

export const staffStatusEnum = pgEnum('staff_status', [
  'ACTIVE',
  'INACTIVE',
  'SUSPENDED',
  'INVITED',
]);

export const anamnesisStatusEnum = pgEnum('anamnesis_status', [
  'IN_PROGRESS',
  'SUBMITTED',
  'EXPIRED',
  'PROCESSED',
]);

export const parqStateEnum = pgEnum('parq_state', valuesOf(ParqState));

export const consentTypeEnum = pgEnum('consent_type', [
  'DATA_PROCESSING',
  'HEALTH_DATA',
  'MARKETING',
  'TERMS_OF_SERVICE',
  'AI_DISCLOSURE',
  'BODY_PHOTOS',
  'MENSTRUAL_CYCLE',
]);

export const messageDirectionEnum = pgEnum('message_direction', ['INBOUND', 'OUTBOUND']);

export const messageTypeEnum = pgEnum('message_type', [
  'TEXT',
  'IMAGE',
  'AUDIO',
  'TEMPLATE',
  'SYSTEM',
]);

export const subscriptionPlanEnum = pgEnum('subscription_plan', [
  'MONTHLY',
  'QUARTERLY',
  'ANNUAL',
  'SEMIANNUAL',
]);

export const subscriptionStatusEnum = pgEnum('subscription_status', valuesOf(SubscriptionStatus));

export const paymentProviderEnum = pgEnum('payment_provider', ['STRIPE', 'ASAAS']);

export const userLifecycleStatusEnum = pgEnum('user_lifecycle_status', [
  'TRIAL_STARTED',
  'CONVERTED',
  'RENEWED',
  'PAUSED',
  'RESUMED',
  'CANCELED',
]);

export const statusTransitionActorEnum = pgEnum('status_transition_actor', [
  'SYSTEM',
  'USER',
  'PROFESSIONAL',
  'BACKFILL',
]);
