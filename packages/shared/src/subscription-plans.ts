export const SUBSCRIPTION_PLAN_IDS = ['MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'] as const;
export type SubscriptionPlanId = (typeof SUBSCRIPTION_PLAN_IDS)[number];

export interface SubscriptionPlanOption {
  id: SubscriptionPlanId;
  label: string;
  priceCents: number;
  monthlyCents: number;
  periodDays: number;
  months: number;
  discountPercent: number;
  recommended: boolean;
}

export const SUBSCRIPTION_PRICING = {
  baseMonthlyCents: 9990,
  plans: [
    { id: 'MONTHLY', label: 'Mensal', months: 1, discountPercent: 0, periodDays: 30 },
    { id: 'QUARTERLY', label: 'Trimestral', months: 3, discountPercent: 5, periodDays: 90 },
    { id: 'SEMIANNUAL', label: 'Semestral', months: 6, discountPercent: 10, periodDays: 180 },
    { id: 'ANNUAL', label: 'Anual', months: 12, discountPercent: 15, periodDays: 365 },
  ],
  recommendedPlan: 'SEMIANNUAL',
} as const satisfies {
  baseMonthlyCents: number;
  plans: readonly Omit<SubscriptionPlanOption, 'priceCents' | 'monthlyCents' | 'recommended'>[];
  recommendedPlan: SubscriptionPlanId;
};

const PRICE_STEP_CENTS = 5;

export function discountedMonthlyCents(
  discountPercent: number,
  baseMonthlyCents: number = SUBSCRIPTION_PRICING.baseMonthlyCents,
): number {
  const exact = (baseMonthlyCents * (100 - discountPercent)) / 100;
  return Math.ceil(exact / PRICE_STEP_CENTS - 1e-9) * PRICE_STEP_CENTS;
}

export function planPriceCents(months: number, monthlyCents: number): number {
  return months * monthlyCents;
}

export const SUBSCRIPTION_PLANS: readonly SubscriptionPlanOption[] = SUBSCRIPTION_PRICING.plans.map(
  (plan) => {
    const monthlyCents =
      plan.discountPercent === 0
        ? SUBSCRIPTION_PRICING.baseMonthlyCents
        : discountedMonthlyCents(plan.discountPercent);
    return {
      ...plan,
      monthlyCents,
      priceCents: planPriceCents(plan.months, monthlyCents),
      recommended: plan.id === SUBSCRIPTION_PRICING.recommendedPlan,
    };
  },
);
