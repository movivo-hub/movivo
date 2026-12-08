'use client';

import * as React from 'react';
import type { CheckoutSummary, SubscriptionPlanId } from '@movivo/shared';

import { applyCheckoutCoupon, formatBRL, removeCheckoutCoupon } from '@/lib/subscription-api';

import styles from './plan-selector.module.css';

export function CouponBox({
  token,
  summary,
  plan,
  disabled,
  onChange,
}: {
  token: string;
  summary: CheckoutSummary;
  plan: SubscriptionPlanId;
  disabled: boolean;
  onChange: (summary: CheckoutSummary) => void;
}) {
  const [code, setCode] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');
  const coupon = summary.coupon ?? null;

  const run = async (action: () => Promise<CheckoutSummary>) => {
    setPending(true);
    setError('');
    try {
      onChange(await action());
      setCode('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível aplicar o cupom.');
    } finally {
      setPending(false);
    }
  };

  const apply = () => {
    if (code) void run(() => applyCheckoutCoupon(token, code, plan));
  };

  if (coupon) {
    const charged = coupon.listChargeCents - coupon.discountCents;
    return (
      <div className={styles.couponApplied} role="status">
        <div>
          <strong>Cupom {coupon.code} aplicado</strong>
          <span>{coupon.description}</span>
          {coupon.discountCents > 0 ? (
            <span>
              De <s>{formatBRL(coupon.listChargeCents)}</s> por {formatBRL(charged)}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          className={styles.couponLink}
          disabled={disabled || pending}
          onClick={() => void run(() => removeCheckoutCoupon(token))}
        >
          Remover
        </button>
      </div>
    );
  }

  return (
    <div className={styles.coupon}>
      <label htmlFor="cupom">Cupom de desconto</label>
      <div className={styles.couponRow}>
        <input
          id="cupom"
          value={code}
          autoComplete="off"
          maxLength={24}
          placeholder="Ex.: MOVIVO5"
          disabled={disabled || pending}
          onChange={(event) => setCode(event.target.value.toUpperCase().replace(/\s/g, ''))}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              apply();
            }
          }}
        />
        <button type="button" disabled={disabled || pending || !code} onClick={apply}>
          {pending ? 'Aplicando…' : 'Aplicar'}
        </button>
      </div>
      {error ? (
        <p role="alert" className={styles.couponError}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
