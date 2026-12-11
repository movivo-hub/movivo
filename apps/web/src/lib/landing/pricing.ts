import {
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_PRICING,
  type SubscriptionPlanId,
  type SubscriptionPlanOption,
} from '@movivo/shared/subscription-plans';

export interface LandingPlan {
  id: SubscriptionPlanId;
  label: string;
  months: number;
  discountPercent: number;
  totalCents: number;
  monthlyEquivalentCents: number;
  fullPriceCents: number;
  savingsCents: number;
  isBestValue: boolean;
  isDefault: boolean;
}

export const OFFER_INCLUDES = [
  { title: 'Treino do dia no WhatsApp', detail: 'Com registro de séries, cargas e ritmo.' },
  { title: 'Plano de treino individual', detail: 'Musculação, corrida, HYROX ou híbrido.' },
  { title: 'Plano alimentar integrado', detail: 'Calculado para o seu objetivo e o seu treino.' },
  { title: 'Ajustes quando a rotina muda', detail: 'No treino e na alimentação.' },
  {
    title: 'Registro de refeições por foto, áudio ou texto',
    detail: 'Com calorias e macros.',
  },
  { title: 'Dúvidas a qualquer hora', detail: 'Pelo WhatsApp, inclusive no fim de semana.' },
  { title: 'Check-ins diários e semanais', detail: 'Disposição, sono, peso e rotina.' },
  { title: 'Relatório mensal e reavaliação', detail: 'Evolução em PDF e novo ciclo.' },
  {
    title: 'Metodologia baseada em ciência e supervisão profissional',
    detail: 'Regras definidas por profissionais registrados.',
  },
  { title: 'Acesso ao MOVIVO CLUB', detail: 'A comunidade de alunos no WhatsApp.' },
] as const;

export const TRIAL_DAYS = 7;

const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatBRL(cents: number): string {
  return brl.format(cents / 100);
}

export function formatAmount(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function buildLandingPlans(
  plans: readonly SubscriptionPlanOption[] = SUBSCRIPTION_PLANS,
  baseMonthlyCents: number = SUBSCRIPTION_PRICING.baseMonthlyCents,
): LandingPlan[] {
  const bestDiscount = Math.max(...plans.map((plan) => plan.discountPercent));
  return plans.map((plan) => {
    const fullPriceCents = baseMonthlyCents * plan.months;
    return {
      id: plan.id,
      label: plan.label,
      months: plan.months,
      discountPercent: plan.discountPercent,
      totalCents: plan.priceCents,
      monthlyEquivalentCents: Math.round(plan.priceCents / plan.months),
      fullPriceCents,
      savingsCents: Math.max(0, fullPriceCents - plan.priceCents),
      isBestValue: bestDiscount > 0 && plan.discountPercent === bestDiscount,
      isDefault: plan.recommended,
    };
  });
}

export const LANDING_PLANS: readonly LandingPlan[] = buildLandingPlans();

export function lowestMonthlyCents(plans: readonly LandingPlan[] = LANDING_PLANS): number {
  return Math.min(...plans.map((plan) => plan.monthlyEquivalentCents));
}

export function lowestDailyCents(plans: readonly LandingPlan[] = LANDING_PLANS): number {
  return Math.ceil((lowestMonthlyCents(plans) * 12) / 365);
}

export function billingCadence(months: number): string {
  if (months === 1) return 'por mês';
  if (months === 12) return 'por ano';
  return `a cada ${months} meses`;
}

export function anamnesisHref(plan: SubscriptionPlanId): string {
  return `/anamnese?plano=${plan}`;
}
