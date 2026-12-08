import { z } from 'zod';

import { subscriptionStatusSchema } from './common.schema';

export const SUBSCRIPTION_PLAN_IDS = ['MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'] as const;
export const subscriptionPlanIdSchema = z.enum(SUBSCRIPTION_PLAN_IDS);
export type SubscriptionPlanId = (typeof SUBSCRIPTION_PLAN_IDS)[number];

export const paymentMethodSchema = z.enum(['CARD', 'PIX', 'PIX_AUTOMATIC']);
export type PaymentMethodId = z.infer<typeof paymentMethodSchema>;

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

const digits = (minimum: number, maximum = minimum) =>
  z
    .string()
    .transform((value) => value.replace(/\D/g, ''))
    .pipe(z.string().min(minimum).max(maximum));

export const checkoutPayerSchema = z.object({
  name: z.string().trim().min(2).max(255),
  email: z.email().max(255),
  cpfCnpj: digits(11, 14),
  postalCode: digits(8),
  addressNumber: z.string().trim().min(1).max(20),
  addressComplement: z.string().trim().max(255).optional(),
  phone: digits(10, 13),
});
export type CheckoutPayer = z.infer<typeof checkoutPayerSchema>;

const payerPaymentFields = {
  payer: checkoutPayerSchema,
  plan: subscriptionPlanIdSchema.optional(),
} as const;

export const createCheckoutSchema = z.discriminatedUnion('method', [
  z.object({
    method: z.literal('CARD'),
    ...payerPaymentFields,
    installments: z.number().int().min(1).max(12),
    acceptTerms: z.literal(true),
    regenerate: z.boolean().optional(),
  }),
  z.object({
    method: z.literal('PIX'),
    ...payerPaymentFields,
    acceptTerms: z.literal(true),
    regenerate: z.boolean().optional(),
  }),
  z.object({
    method: z.literal('PIX_AUTOMATIC'),
    ...payerPaymentFields,
    acceptTerms: z.literal(true),
    regenerate: z.boolean().optional(),
  }),
]);
export type CreateCheckoutBody = z.infer<typeof createCheckoutSchema>;

export const selectCheckoutPlanSchema = z.object({ plan: subscriptionPlanIdSchema });
export type SelectCheckoutPlanBody = z.infer<typeof selectCheckoutPlanSchema>;

export const appliedCouponSchema = z.object({
  code: z.string(),
  appliesTo: z.enum(['FULL_CONTRACT', 'FIRST_CHARGE']),
  description: z.string(),
  listChargeCents: z.number().int(),
  discountCents: z.number().int().nonnegative(),
});
export type AppliedCoupon = z.infer<typeof appliedCouponSchema>;

export const checkoutSummarySchema = z.object({
  plan: subscriptionPlanIdSchema,
  label: z.string(),
  monthlyCents: z.number().int().positive(),
  totalCents: z.number().int().positive(),
  months: z.number().int().positive(),
  maxInstallments: z.number().int().positive(),
  status: subscriptionStatusSchema,
  expiresAt: z.iso.datetime(),
  methods: z.array(paymentMethodSchema),
  hostedCard: z.boolean().optional(),
  checkoutUrl: z.url().optional(),
  repurchaseAt: z.iso.datetime().nullable().optional(),
  coupon: appliedCouponSchema.nullable().optional(),
});
export type CheckoutSummary = z.infer<typeof checkoutSummarySchema>;

export const checkoutPaymentResultSchema = z.object({
  status: z.enum(['PENDING', 'CONFIRMED', 'REFUSED', 'EXPIRED']),
  method: paymentMethodSchema,
  qrCode: z
    .object({
      encodedImage: z.string(),
      payload: z.string(),
      expirationDate: z.string(),
    })
    .optional(),
  nextBillingAt: z.string().optional(),
  checkoutUrl: z.url().optional(),
  message: z.string().optional(),
});
export type CheckoutPaymentResult = z.infer<typeof checkoutPaymentResultSchema>;

export const subscriptionViewSchema = z.object({
  plan: subscriptionPlanIdSchema,
  status: subscriptionStatusSchema,
  access: z.enum(['FULL', 'RESTRICTED']),
  currentPeriodEnd: z.iso.datetime().nullable(),
  paymentMethod: paymentMethodSchema.nullable(),
  refundEligibleUntil: z.iso.datetime().nullable(),
  canRepurchaseAt: z.iso.datetime().nullable(),
});
export type SubscriptionView = z.infer<typeof subscriptionViewSchema>;

export const refundResultSchema = z.object({
  status: z.enum(['REFUNDED', 'PENDING_MANUAL']),
});
export type RefundResult = z.infer<typeof refundResultSchema>;

export const checkoutLinkResultSchema = z.object({ url: z.url() });
export type CheckoutLinkResult = z.infer<typeof checkoutLinkResultSchema>;

export const accessLinkRequestSchema = z.strictObject({
  phone: z
    .string()
    .trim()
    .max(32)
    .transform((value) => value.replace(/\D/g, ''))
    .pipe(z.string().min(10).max(13)),
});
export type AccessLinkRequest = z.infer<typeof accessLinkRequestSchema>;
