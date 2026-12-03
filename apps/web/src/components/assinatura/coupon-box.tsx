'use client';

import * as React from 'react';
import type { CheckoutSummary } from '@movivo/shared';

import { applyCheckoutCoupon, formatBRL, removeCheckoutCoupon } from '@/lib/subscription-api';

import styles from './plan-selector.module.css';

export function CouponBox({
  token,
  summary,
  disabled,
  planChangedOnScreen,
  onChange,
}: {
  token: string;
  summary: CheckoutSummary;
  disabled: boolean;
  planChangedOnScreen: boolean;
  onChange: (summary: CheckoutSummary) => void;
}) {
  const [open, setOpen] = React.useState(false);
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
          {planChangedOnScreen ? (
            <span>O desconto é recalculado para o plano escolhido ao continuar.</span>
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

  if (!open) {
    return (
      <button
        type="button"
        className={styles.couponLink}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        Tem um cupom de desconto?
      </button>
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
          placeholder="Ex.: MARIA15"
          disabled={disabled || pending}
          onChange={(event) => setCode(event.target.value.toUpperCase().replace(/\s/g, ''))}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (code) void run(() => applyCheckoutCoupon(token, code));
            }
          }}
        />
        <button
          type="button"
          disabled={disabled || pending || !code}
          onClick={() => void run(() => applyCheckoutCoupon(token, code))}
        >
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
