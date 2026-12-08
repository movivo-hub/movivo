import { z } from 'zod';

import { adSpendEntrySchema, controlCenterMetaSchema } from './control-center.schema';
import { subscriptionPlanIdSchema } from './subscription.schema';

export const influencerStatusSchema = z.enum([
  'PROSPECT',
  'NEGOTIATING',
  'ACTIVE',
  'PAUSED',
  'ENDED',
]);
export type InfluencerStatus = z.infer<typeof influencerStatusSchema>;
export const INFLUENCER_STATUS_LABELS: Record<InfluencerStatus, string> = {
  PROSPECT: 'Prospecção',
  NEGOTIATING: 'Em negociação',
  ACTIVE: 'Ativo',
  PAUSED: 'Pausado',
  ENDED: 'Encerrado',
};

export const socialNetworkSchema = z.enum(['INSTAGRAM', 'TIKTOK', 'YOUTUBE', 'X', 'OTHER']);
export type SocialNetwork = z.infer<typeof socialNetworkSchema>;
export const SOCIAL_NETWORK_LABELS: Record<SocialNetwork, string> = {
  INSTAGRAM: 'Instagram',
  TIKTOK: 'TikTok',
  YOUTUBE: 'YouTube',
  X: 'X (Twitter)',
  OTHER: 'Outra',
};

export const couponDiscountTypeSchema = z.enum(['PERCENT', 'FIXED']);
export type CouponDiscountType = z.infer<typeof couponDiscountTypeSchema>;
export const COUPON_DISCOUNT_TYPE_LABELS: Record<CouponDiscountType, string> = {
  PERCENT: 'Porcentagem',
  FIXED: 'Valor fixo (R$)',
};

export const couponAppliesToSchema = z.enum(['FULL_CONTRACT', 'FIRST_CHARGE']);
export type CouponAppliesTo = z.infer<typeof couponAppliesToSchema>;
export const COUPON_APPLIES_TO_LABELS: Record<CouponAppliesTo, string> = {
  FULL_CONTRACT: 'Todas as cobranças do plano',
  FIRST_CHARGE: 'Só a primeira cobrança',
};

export const influencerContractStatusSchema = z.enum([
  'DRAFT',
  'AWAITING_SIGNATURE',
  'ACTIVE',
  'ENDED',
  'CANCELED',
]);
export type InfluencerContractStatus = z.infer<typeof influencerContractStatusSchema>;
export const INFLUENCER_CONTRACT_STATUS_LABELS: Record<InfluencerContractStatus, string> = {
  DRAFT: 'Rascunho',
  AWAITING_SIGNATURE: 'Aguardando assinatura',
  ACTIVE: 'Vigente',
  ENDED: 'Encerrado',
  CANCELED: 'Cancelado',
};
export const COMMISSIONABLE_CONTRACT_STATUSES: readonly InfluencerContractStatus[] = [
  'ACTIVE',
  'ENDED',
];

export const deliverableKindSchema = z.enum([
  'FEED_POST',
  'REEL',
  'STORY',
  'VIDEO',
  'LIVE',
  'OTHER',
]);
export type DeliverableKind = z.infer<typeof deliverableKindSchema>;
export const DELIVERABLE_KIND_LABELS: Record<DeliverableKind, string> = {
  FEED_POST: 'Post no feed',
  REEL: 'Reels',
  STORY: 'Stories',
  VIDEO: 'Vídeo',
  LIVE: 'Live',
  OTHER: 'Outro',
};

export const deliverableStatusSchema = z.enum(['PENDING', 'DELIVERED', 'APPROVED']);
export type DeliverableStatus = z.infer<typeof deliverableStatusSchema>;
export const DELIVERABLE_STATUS_LABELS: Record<DeliverableStatus, string> = {
  PENDING: 'Pendente',
  DELIVERED: 'Entregue',
  APPROVED: 'Aprovado',
};

export const payoutStatusSchema = z.enum(['PENDING', 'PAID']);
export type PayoutStatus = z.infer<typeof payoutStatusSchema>;
export const PAYOUT_STATUS_LABELS: Record<PayoutStatus, string> = {
  PENDING: 'A pagar',
  PAID: 'Pago',
};

export const influencerEmailStatusSchema = z.enum(['SENT', 'FAILED']);
export type InfluencerEmailStatus = z.infer<typeof influencerEmailStatusSchema>;
export const INFLUENCER_EMAIL_STATUS_LABELS: Record<InfluencerEmailStatus, string> = {
  SENT: 'Enviado',
  FAILED: 'Falhou',
};

export const attributionViaSchema = z.enum(['COUPON', 'LINK']);
export type AttributionVia = z.infer<typeof attributionViaSchema>;
export const ATTRIBUTION_VIA_LABELS: Record<AttributionVia, string> = {
  COUPON: 'Cupom',
  LINK: 'Link de afiliado',
};

export const REFERRAL_CODE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
export const COUPON_CODE_PATTERN = /^[A-Z0-9]{4,24}$/;
export const MIN_CHARGE_CENTS = 500;

const isoDate = z.iso.date({ error: 'Informe uma data válida.' });
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use no máximo ${max} caracteres.`)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();

export const percentToBasisPoints = (percent: number): number => Math.round(percent * 100);
export const basisPointsToPercent = (bps: number): number => bps / 100;

const percentInput = z
  .number({ error: 'Informe a porcentagem.' })
  .min(0, 'A porcentagem não pode ser negativa.')
  .max(100, 'A porcentagem vai de 0 a 100.');

export const socialProfileSchema = z.object({
  network: socialNetworkSchema,
  handle: z.string().trim().min(1, 'Informe o perfil.').max(80),
  followers: z.number().int().nonnegative().max(1_000_000_000).nullable().optional(),
});
export type SocialProfile = z.infer<typeof socialProfileSchema>;

export const influencerInputSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome.').max(120),
  email: z
    .email({ error: 'E-mail inválido.' })
    .max(200)
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  phone: optionalText(30),
  status: influencerStatusSchema,
  referralCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(REFERRAL_CODE_PATTERN, 'Use de 3 a 40 letras minúsculas, números ou hífen.'),
  defaultCommissionPercent: percentInput,
  socialProfiles: z.array(socialProfileSchema).max(6).default([]),
  niche: optionalText(120),
  city: optionalText(120),
  pixKey: optionalText(140),
  taxId: optionalText(20),
  notes: optionalText(4000),
});
export type InfluencerInput = z.input<typeof influencerInputSchema>;

export const couponInputSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(COUPON_CODE_PATTERN, 'Use de 4 a 24 letras ou números, sem espaço.'),
    discountType: couponDiscountTypeSchema,
    discountValue: z.number().positive('O desconto precisa ser maior que zero.'),
    appliesTo: couponAppliesToSchema,
    plans: z.array(subscriptionPlanIdSchema).min(1).nullable().default(null),
    startsOn: isoDate.nullable().default(null),
    endsOn: isoDate.nullable().default(null),
    maxRedemptions: z.number().int().positive().nullable().default(null),
    active: z.boolean().default(true),
    label: optionalText(120),
    influencerId: z.uuid().nullable().optional(),
  })
  .refine((value) => value.discountType !== 'PERCENT' || value.discountValue <= 90, {
    message: 'Desconto em porcentagem vai até 90%.',
    path: ['discountValue'],
  })
  .refine((value) => !value.startsOn || !value.endsOn || value.startsOn <= value.endsOn, {
    message: 'O fim precisa ser depois do início.',
    path: ['endsOn'],
  });
export type CouponInput = z.input<typeof couponInputSchema>;

export const deliverableSchema = z.object({
  id: z.uuid(),
  kind: deliverableKindSchema,
  description: z.string().trim().min(1, 'Descreva a entrega.').max(300),
  dueOn: isoDate.nullable(),
  status: deliverableStatusSchema,
  url: z.url({ error: 'Link inválido.' }).max(500).nullable().optional(),
});
export type Deliverable = z.infer<typeof deliverableSchema>;

export const contractInputSchema = z
  .object({
    title: z.string().trim().min(2, 'Dê um nome ao contrato.').max(160),
    status: influencerContractStatusSchema,
    startsOn: isoDate,
    endsOn: isoDate.nullable().default(null),
    commissionPercent: percentInput.nullable().default(null),
    fixedFeeCents: z.number().int().nonnegative().max(100_000_000).default(0),
    paymentTerms: optionalText(1000),
    documentUrl: z.url({ error: 'Link inválido.' }).max(500).nullable().optional(),
    deliverables: z.array(deliverableSchema).max(60).default([]),
    notes: optionalText(4000),
  })
  .refine((value) => !value.endsOn || value.startsOn <= value.endsOn, {
    message: 'O fim precisa ser depois do início.',
    path: ['endsOn'],
  });
export type ContractInput = z.input<typeof contractInputSchema>;

export const payoutInputSchema = z
  .object({
    periodStart: isoDate,
    periodEnd: isoDate,
    amountCents: z.number().int().positive('Informe o valor.').max(100_000_000),
    notes: optionalText(500),
  })
  .refine((value) => value.periodStart <= value.periodEnd, {
    message: 'O fim precisa ser depois do início.',
    path: ['periodEnd'],
  });
export type PayoutInput = z.input<typeof payoutInputSchema>;

export const markPayoutPaidSchema = z.object({ paidOn: isoDate, reference: optionalText(200) });
export type MarkPayoutPaidInput = z.input<typeof markPayoutPaidSchema>;

export const influencerEmailInputSchema = z.object({
  subject: z.string().trim().min(2, 'Informe o assunto.').max(200),
  body: z.string().trim().min(2, 'Escreva a mensagem.').max(20_000),
});
export type InfluencerEmailInput = z.infer<typeof influencerEmailInputSchema>;

export const applyCouponSchema = z.object({
  code: z.string().trim().toUpperCase().min(1, 'Digite o cupom.').max(40),
  plan: subscriptionPlanIdSchema.optional(),
});

export const influencerMetricsSchema = z.object({
  linkSignups: z.number().int().nonnegative(),
  couponRedemptions: z.number().int().nonnegative(),
  paidCustomers: z.number().int().nonnegative(),
  activeCustomers: z.number().int().nonnegative(),
  monthlyRecurringCents: z.number().int().nonnegative(),
  revenueCents: z.number().int(),
  revenueByVia: z.object({ COUPON: z.number().int(), LINK: z.number().int() }),
  commissionableRevenueCents: z.number().int(),
  commissionEarnedCents: z.number().int(),
  commissionPaidCents: z.number().int().nonnegative(),
  commissionBalanceCents: z.number().int(),
  fixedFeesCents: z.number().int().nonnegative(),
  costPerCustomerCents: z.number().int().nullable(),
  returnOnCost: z.number().nullable(),
});
export type InfluencerMetrics = z.infer<typeof influencerMetricsSchema>;

export const influencerCouponSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  label: z.string().nullable().default(null),
  discountType: couponDiscountTypeSchema,
  discountValue: z.number(),
  appliesTo: couponAppliesToSchema,
  plans: z.array(subscriptionPlanIdSchema).nullable(),
  startsOn: z.string().nullable(),
  endsOn: z.string().nullable(),
  maxRedemptions: z.number().int().nullable(),
  active: z.boolean(),
  redemptions: z.number().int().nonnegative(),
  revenueCents: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type InfluencerCoupon = z.infer<typeof influencerCouponSchema>;

export const influencerContractSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: influencerContractStatusSchema,
  startsOn: z.string(),
  endsOn: z.string().nullable(),
  commissionPercent: z.number().nullable(),
  fixedFeeCents: z.number().int(),
  paymentTerms: z.string().nullable(),
  documentUrl: z.string().nullable(),
  deliverables: z.array(deliverableSchema),
  notes: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type InfluencerContract = z.infer<typeof influencerContractSchema>;

export const influencerPayoutSchema = z.object({
  id: z.uuid(),
  periodStart: z.string(),
  periodEnd: z.string(),
  amountCents: z.number().int(),
  status: payoutStatusSchema,
  paidOn: z.string().nullable(),
  reference: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type InfluencerPayout = z.infer<typeof influencerPayoutSchema>;

export const influencerEmailSchema = z.object({
  id: z.uuid(),
  subject: z.string(),
  body: z.string(),
  status: influencerEmailStatusSchema,
  error: z.string().nullable(),
  sentByName: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type InfluencerEmail = z.infer<typeof influencerEmailSchema>;

export const monthlyRevenuePointSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  revenueCents: z.number().int(),
  commissionCents: z.number().int(),
});

export const influencerSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  status: influencerStatusSchema,
  referralCode: z.string(),
  defaultCommissionPercent: z.number(),
  socialProfiles: z.array(socialProfileSchema),
  niche: z.string().nullable(),
  city: z.string().nullable(),
  activeCoupons: z.array(z.string()),
  currentContract: z
    .object({ id: z.uuid(), title: z.string(), endsOn: z.string().nullable() })
    .nullable(),
  lateDeliverables: z.number().int().nonnegative(),
  metrics: influencerMetricsSchema,
  createdAt: z.iso.datetime(),
});
export type InfluencerSummary = z.infer<typeof influencerSummarySchema>;

export const influencerDetailSchema = influencerSummarySchema.extend({
  pixKey: z.string().nullable(),
  taxId: z.string().nullable(),
  notes: z.string().nullable(),
  coupons: z.array(influencerCouponSchema),
  contracts: z.array(influencerContractSchema),
  payouts: z.array(influencerPayoutSchema),
  emails: z.array(influencerEmailSchema),
  monthly: z.array(monthlyRevenuePointSchema),
});
export type InfluencerDetail = z.infer<typeof influencerDetailSchema>;

export const influencersResponseSchema = z.object({
  data: z.object({
    influencers: z.array(influencerSummarySchema),
    totals: z.object({
      revenueCents: z.number().int(),
      commissionEarnedCents: z.number().int(),
      commissionBalanceCents: z.number().int(),
      paidCustomers: z.number().int().nonnegative(),
      activeInfluencers: z.number().int().nonnegative(),
    }),
    emailConfigured: z.boolean(),
    siteUrl: z.string(),
  }),
  meta: controlCenterMetaSchema,
});
export type InfluencersResponse = z.infer<typeof influencersResponseSchema>;

export const influencerDetailResponseSchema = z.object({
  data: z.object({
    influencer: influencerDetailSchema,
    emailConfigured: z.boolean(),
    siteUrl: z.string(),
  }),
  meta: controlCenterMetaSchema,
});
export type InfluencerDetailResponse = z.infer<typeof influencerDetailResponseSchema>;

export const INFLUENCER_EMAIL_TEMPLATES = [
  {
    id: 'proposal',
    label: 'Proposta de parceria',
    subject: 'Parceria MOVIVO + {{nome}}',
    body: 'Oi, {{nome}}! Tudo bem?\n\nSou da MOVIVO, consultoria de treino e nutrição com acompanhamento pelo WhatsApp. Acompanhamos seu conteúdo e acreditamos que faz muito sentido para o nosso público.\n\nQueremos propor uma parceria: você teria um link e um cupom exclusivos para a sua audiência e receberia {{comissao}} de comissão sobre cada pagamento dos alunos que chegarem por você.\n\nPodemos conversar esta semana?\n\nUm abraço,\nEquipe MOVIVO',
  },
  {
    id: 'welcome',
    label: 'Boas-vindas com link e cupom',
    subject: 'Seu link e cupom MOVIVO estão prontos',
    body: 'Oi, {{nome}}! Bem-vindo(a) ao time de parceiros da MOVIVO.\n\nSeu link exclusivo: {{link}}\nSeu cupom: {{cupom}}\n\nTudo que chegar por esse link ou cupom fica registrado no seu nome, e sua comissão é de {{comissao}} sobre os pagamentos dos alunos indicados.\n\nQualquer dúvida, é só responder este e-mail.\n\nEquipe MOVIVO',
  },
  {
    id: 'deliverable_reminder',
    label: 'Lembrete de entrega',
    subject: 'Lembrete: próximas entregas da parceria MOVIVO',
    body: 'Oi, {{nome}}!\n\nPassando para lembrar das próximas entregas combinadas no nosso contrato. Se precisar de material, roteiro ou ajuste de data, é só responder.\n\nLembrando: seu link é {{link}} e seu cupom é {{cupom}}.\n\nObrigado!\nEquipe MOVIVO',
  },
  {
    id: 'results',
    label: 'Relatório de resultados',
    subject: 'Seus resultados com a MOVIVO',
    body: 'Oi, {{nome}}!\n\nQueremos compartilhar como a parceria está indo e agradecer pelo trabalho. Seguem os números do período:\n\n- \n\nSeguimos juntos!\nEquipe MOVIVO',
  },
] as const;
export type InfluencerEmailTemplateId = (typeof INFLUENCER_EMAIL_TEMPLATES)[number]['id'];

export const adSpendLedgerResponseSchema = z.object({
  data: z.object({ adSpend: z.array(adSpendEntrySchema) }),
});
export const adSpendWriteResponseSchema = z.object({ data: z.object({ adSpend: z.unknown() }) });
export const influencerArchiveResponseSchema = z.object({
  data: z.object({ archived: z.boolean() }),
});

export const couponListItemSchema = influencerCouponSchema.extend({
  influencerId: z.uuid().nullable(),
  influencerName: z.string().nullable(),
  influencerArchived: z.boolean().default(false),
  discountGivenCents: z.number().int().nonnegative(),
});
export type CouponListItem = z.infer<typeof couponListItemSchema>;

export const couponsResponseSchema = z.object({
  data: z.object({
    coupons: z.array(couponListItemSchema),
    totals: z.object({
      active: z.number().int().nonnegative(),
      redemptions: z.number().int().nonnegative(),
      revenueCents: z.number().int(),
      discountGivenCents: z.number().int().nonnegative(),
    }),
    influencers: z.array(z.object({ id: z.uuid(), name: z.string() })),
    siteUrl: z.string(),
  }),
  meta: controlCenterMetaSchema,
});
export type CouponsResponse = z.infer<typeof couponsResponseSchema>;
