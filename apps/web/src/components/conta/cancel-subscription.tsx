'use client';

import * as React from 'react';
import { AlertTriangle, X } from 'lucide-react';

import {
  CANCELLATION_REASONS,
  CANCELLATION_REASON_LABELS,
  type CancelSubscriptionBody,
  type CancellationReason,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';

import styles from './manage-subscription.module.css';

const DETAILS_MAX = 500;

export function cancellationBody(
  reason: CancellationReason | null,
  details: string,
  contactOk: boolean,
): CancelSubscriptionBody | undefined {
  const text = details.trim();
  if (!reason && !text && !contactOk) return undefined;
  return { feedback: { reason: reason ?? 'OTHER', details: text, contactOk } };
}

export function CancelSubscription({
  consequence,
  busy,
  onConfirm,
}: {
  consequence: string;
  busy: boolean;
  onConfirm: (body: CancelSubscriptionBody | undefined) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState<CancellationReason | null>(null);
  const [details, setDetails] = React.useState('');
  const [contactOk, setContactOk] = React.useState(false);
  const titleRef = React.useRef<HTMLHeadingElement>(null);

  React.useEffect(() => {
    if (open) titleRef.current?.focus();
  }, [open]);

  if (!open) {
    return (
      <Button
        className={styles.cancelAction}
        variant="outline"
        onClick={() => setOpen(true)}
        disabled={busy}
      >
        <X aria-hidden="true" />
        Cancelar assinatura
      </Button>
    );
  }

  return (
    <section className={styles.cancelPanel} aria-labelledby="cancel-title" data-cancel-open="">
      <div className={styles.cancelIntro}>
        <h3 id="cancel-title" ref={titleRef} tabIndex={-1}>
          Antes de ir, pode contar o motivo?
        </h3>
        <p>
          Responder é opcional e não muda nada no cancelamento. Serve para a gente melhorar o
          acompanhamento.
        </p>
      </div>

      <fieldset className={styles.reasons}>
        <legend className="sr-only">Motivo do cancelamento</legend>
        {CANCELLATION_REASONS.map((value) => (
          <label
            key={value}
            className={styles.reason}
            data-selected={reason === value || undefined}
          >
            <input
              type="radio"
              name="cancel-reason"
              value={value}
              checked={reason === value}
              onChange={() => setReason(value)}
            />
            <span>{CANCELLATION_REASON_LABELS[value]}</span>
          </label>
        ))}
      </fieldset>

      <label className={styles.details}>
        <span>Quer contar mais? (opcional)</span>
        <textarea
          value={details}
          maxLength={DETAILS_MAX}
          rows={3}
          onChange={(event) => setDetails(event.target.value)}
        />
        <small>
          {details.length} de {DETAILS_MAX} caracteres
        </small>
      </label>

      <label className={styles.contact}>
        <input
          type="checkbox"
          checked={contactOk}
          onChange={(event) => setContactOk(event.target.checked)}
        />
        <span>Pode me chamar no WhatsApp se tiver uma condição especial para eu voltar.</span>
      </label>

      <div className={styles.cancelNote} role="note">
        <span className={styles.alertIcon}>
          <AlertTriangle aria-hidden="true" />
        </span>
        <p>{consequence}</p>
      </div>

      <div className={styles.confirmActions}>
        <Button
          className={styles.dangerAction}
          variant="destructive"
          onClick={() => onConfirm(cancellationBody(reason, details, contactOk))}
          disabled={busy}
        >
          {busy ? 'Cancelando…' : 'Confirmar cancelamento'}
        </Button>
        <Button
          className={styles.backAction}
          variant="outline"
          onClick={() => setOpen(false)}
          disabled={busy}
        >
          Manter assinatura
        </Button>
      </div>
    </section>
  );
}
