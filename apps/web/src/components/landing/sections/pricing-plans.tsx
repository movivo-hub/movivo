'use client';

import { useId, useState } from 'react';

import type { SubscriptionPlanId } from '@movivo/shared';

import { cn } from '@/lib/utils';
import { LANDING_EVENTS, planSelectEvent, trackLandingEvent } from '@/lib/landing/analytics';
import { selectPlan } from '@/lib/landing/plan-selection';
import {
  LANDING_PLANS,
  TRIAL_DAYS,
  billingCadence,
  formatAmount,
  formatBRL,
} from '@/lib/landing/pricing';

import { TrialCta } from '../ui/pulse-button';

import styles from './pricing.module.css';

const FEATURED_LABEL = 'Recomendado';

export function PricingPlans() {
  const defaultPlan = LANDING_PLANS.find((plan) => plan.isDefault) ?? LANDING_PLANS[0];
  const [selectedId, setSelectedId] = useState<SubscriptionPlanId | undefined>(defaultPlan?.id);
  const selected = LANDING_PLANS.find((plan) => plan.id === selectedId) ?? defaultPlan;
  const groupName = useId();

  if (!selected) return null;

  function choose(plan: SubscriptionPlanId) {
    setSelectedId(plan);
    selectPlan(plan);
    trackLandingEvent(planSelectEvent(plan), { plan });
  }

  return (
    <article className={styles.card} aria-labelledby="offer-name">
      <h3 id="offer-name" className={styles.offerName}>
        Acompanhamento completo
      </h3>

      <fieldset className={styles.periods}>
        <legend className={styles.legend}>Escolha o período</legend>
        {LANDING_PLANS.map((plan) => (
          <label
            key={plan.id}
            className={cn(styles.period, plan.id === selected.id && styles.periodActive)}
          >
            <input
              type="radio"
              name={groupName}
              value={plan.id}
              checked={plan.id === selected.id}
              onChange={() => choose(plan.id)}
              className={styles.radio}
            />
            {plan.isDefault ? <span className={styles.badge}>{FEATURED_LABEL}</span> : null}
            <span className={styles.periodName}>{plan.label}</span>
            <span className={styles.periodOff}>
              {plan.discountPercent > 0 ? `${plan.discountPercent}% OFF` : 'Sem fidelidade'}
            </span>
          </label>
        ))}
      </fieldset>

      <div className={styles.priceDetail} aria-live="polite">
        <p className={styles.price}>
          <span className={styles.currency} aria-hidden="true">
            R$
          </span>
          <strong key={selected.id} className={styles.amount} aria-hidden="true">
            {formatAmount(selected.monthlyEquivalentCents)}
          </strong>
          <span className={styles.per} aria-hidden="true">
            /mês
          </span>
          <span className="sr-only">{`${formatBRL(selected.monthlyEquivalentCents)} por mês`}</span>
        </p>
        <p className={styles.total}>
          {selected.months === 1
            ? 'Cobrança mês a mês, cancele quando quiser'
            : `${formatBRL(selected.totalCents)} ${billingCadence(selected.months)}`}
          {selected.savingsCents > 0 ? (
            <span className={styles.savings}>
              {' '}
              · economia de {formatBRL(selected.savingsCents)}
            </span>
          ) : null}
        </p>
      </div>

      <TrialCta
        event={LANDING_EVENTS.pricingStartTrial}
        plan={selected.id}
        width="full"
        className={styles.cta}
        onTrack={() => selectPlan(selected.id)}
      >
        Começar meus {TRIAL_DAYS} dias grátis
      </TrialCta>

      <p className={styles.reassure}>
        Hoje você não paga nada. Sem cartão e sem cobrança automática.
      </p>
    </article>
  );
}
