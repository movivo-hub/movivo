import {
  SUBSCRIPTION_PLANS,
  type SubscriptionPlanId,
  type SubscriptionStatus,
} from '@movivo/shared';

import type { GatewayEvent } from './payment/payment-gateway.types';

export type SubscriptionPlan = SubscriptionPlanId;

export interface PlanSpec {
  priceCents: number;
  monthlyCents: number;
  months: number;
  periodDays: number;
}

export const PLAN_CATALOG: Record<SubscriptionPlan, PlanSpec> = Object.fromEntries(
  SUBSCRIPTION_PLANS.map((p) => [
    p.id,
    {
      priceCents: p.priceCents,
      monthlyCents: p.monthlyCents,
      months: p.months,
      periodDays: p.periodDays,
    },
  ]),
) as Record<SubscriptionPlan, PlanSpec>;

export const TRIAL_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export const SUBSCRIPTION_TERMS_VERSION = 'sub-terms-2026-08-v1';

const ALLOWED_TRANSITIONS: Record<SubscriptionStatus, readonly SubscriptionStatus[]> = {
  TRIALING: ['PENDING_PAYMENT', 'ACTIVE', 'EXPIRED', 'CANCELED'],
  PENDING_PAYMENT: ['ACTIVE', 'PAST_DUE', 'EXPIRED', 'CANCELED'],
  ACTIVE: ['PAST_DUE', 'PAUSED', 'CANCELED', 'EXPIRED'],
  PAST_DUE: ['PENDING_PAYMENT', 'ACTIVE', 'CANCELED', 'EXPIRED'],
  PAUSED: ['ACTIVE', 'CANCELED'],
  EXPIRED: ['PENDING_PAYMENT', 'ACTIVE'],
  CANCELED: ['PENDING_PAYMENT'],
};

export function canTransition(from: SubscriptionStatus, to: SubscriptionStatus): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export type AccessLevel = 'FULL' | 'RESTRICTED';

export interface AccessInput {
  status: SubscriptionStatus;
  trialEndsAt: Date | null;
  updatedAt: Date;
  currentPeriodEnd?: Date | null;
}

export function resolveAccess(
  sub: AccessInput | null,
  graceDays: number,
  now: Date = new Date(),
): AccessLevel {
  if (!sub) return 'RESTRICTED';
  const nowMs = now.getTime();
  switch (sub.status) {
    case 'ACTIVE':
      return 'FULL';
    case 'TRIALING':
      return sub.trialEndsAt && sub.trialEndsAt.getTime() > nowMs ? 'FULL' : 'RESTRICTED';
    case 'PAST_DUE':
      return nowMs - sub.updatedAt.getTime() <= graceDays * 24 * 60 * 60 * 1000
        ? 'FULL'
        : 'RESTRICTED';
    case 'CANCELED':
      return sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() > nowMs ? 'FULL' : 'RESTRICTED';
    default:
      return 'RESTRICTED';
  }
}

export interface ContractInput {
  plan: SubscriptionPlan;
  paymentMethod: string | null;
  externalSubscriptionId: string | null;
  externalPaymentId: string | null;
  externalInstallmentId: string | null;
  externalAuthorizationId: string | null;
  externalCheckoutSessionId: string | null;
}

export function isRecurringContract(sub: Pick<ContractInput, 'plan' | 'paymentMethod'>): boolean {
  return (
    sub.paymentMethod === 'PIX_AUTOMATIC' ||
    (sub.paymentMethod === 'CARD' && sub.plan === 'MONTHLY')
  );
}

export function contractIdsOf(sub: ContractInput): string[] {
  return [
    sub.externalSubscriptionId,
    sub.externalPaymentId,
    sub.externalInstallmentId,
    sub.externalAuthorizationId,
    sub.externalCheckoutSessionId,
  ].filter((id): id is string => Boolean(id));
}

export function referencesContract(
  event: Pick<
    GatewayEvent,
    | 'externalSubscriptionId'
    | 'externalPaymentId'
    | 'externalInstallmentId'
    | 'externalAuthorizationId'
    | 'externalCheckoutSessionId'
  >,
  sub: ContractInput,
): boolean {
  const current = new Set(contractIdsOf(sub));
  return [
    event.externalSubscriptionId,
    event.externalPaymentId,
    event.externalInstallmentId,
    event.externalAuthorizationId,
    event.externalCheckoutSessionId,
  ].some((id) => Boolean(id) && current.has(id as string));
}

export function paidThroughFor(
  sub: Pick<ContractInput, 'plan' | 'paymentMethod'>,
  dueDate: string | undefined,
  now: Date = new Date(),
): Date {
  if (isRecurringContract(sub)) {
    const parsed = dueDate ? new Date(dueDate) : now;
    const start = Number.isNaN(parsed.getTime()) ? now : parsed;
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1);
    return end;
  }
  return new Date(now.getTime() + PLAN_CATALOG[sub.plan].periodDays * DAY_MS);
}

export const REFUND_WINDOW_DAYS = 7;

export interface RefundInput extends Pick<
  ContractInput,
  'externalPaymentId' | 'externalInstallmentId'
> {
  status: SubscriptionStatus;
  activatedAt: Date | null;
  currentPeriodEnd: Date | null;
}

export function refundEligibleUntil(sub: RefundInput, now: Date = new Date()): Date | null {
  if (sub.status !== 'ACTIVE' && sub.status !== 'CANCELED') return null;
  if (
    !sub.activatedAt ||
    !sub.currentPeriodEnd ||
    sub.currentPeriodEnd.getTime() <= now.getTime()
  ) {
    return null;
  }
  if (!sub.externalPaymentId && !sub.externalInstallmentId) return null;
  const until = new Date(sub.activatedAt.getTime() + REFUND_WINDOW_DAYS * DAY_MS);
  return until.getTime() > now.getTime() ? until : null;
}

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: SubscriptionStatus,
    readonly to: SubscriptionStatus,
  ) {
    super(`transição de assinatura inválida: ${from} → ${to}`);
    this.name = 'InvalidTransitionError';
  }
}
