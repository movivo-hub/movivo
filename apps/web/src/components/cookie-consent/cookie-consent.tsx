'use client';

import { usePathname } from 'next/navigation';
import * as React from 'react';

import {
  OPEN_PREFERENCES_EVENT,
  readConsent,
  saveConsent,
  type CookieConsent as Consent,
} from '@/lib/consent';
import { LEGAL_LINKS } from '@/lib/landing/site';

import styles from './cookie-consent.module.css';

export function CookieConsent() {
  const pathname = usePathname();
  const [consent, setConsent] = React.useState<Consent | null | undefined>(undefined);
  const [managing, setManaging] = React.useState(false);
  const [analytics, setAnalytics] = React.useState(false);
  const dialogRef = React.useRef<HTMLDialogElement>(null);

  React.useEffect(() => {
    const stored = readConsent();
    setConsent(stored);
    setAnalytics(stored?.analytics ?? false);
    const open = () => {
      setAnalytics(readConsent()?.analytics ?? false);
      setManaging(true);
    };
    window.addEventListener(OPEN_PREFERENCES_EVENT, open);
    return () => window.removeEventListener(OPEN_PREFERENCES_EVENT, open);
  }, []);

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (managing && !dialog.open) dialog.showModal();
    if (!managing && dialog.open) dialog.close();
  }, [managing]);

  if (pathname?.startsWith('/dashboard')) return null;

  const decide = (value: boolean) => {
    setConsent(saveConsent(value));
    setAnalytics(value);
    setManaging(false);
  };

  const showBanner = consent === null && !managing;

  return (
    <>
      {showBanner ? (
        <section className={styles.banner} aria-label="Aviso de cookies" aria-live="polite">
          <div className={styles.text}>
            <p className={styles.title}>Sua privacidade</p>
            <p>
              Usamos cookies essenciais para o site funcionar. Com a sua permissão, também usamos
              cookies de análise para entender como o site é usado e melhorá-lo. Você pode mudar sua
              escolha quando quiser.{' '}
              {LEGAL_LINKS.privacy ? (
                <a href={LEGAL_LINKS.privacy} className={styles.link}>
                  Política de Privacidade
                </a>
              ) : null}
            </p>
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.ghost} onClick={() => setManaging(true)}>
              Personalizar
            </button>
            <button type="button" className={styles.primary} onClick={() => decide(false)}>
              Rejeitar opcionais
            </button>
            <button type="button" className={styles.primary} onClick={() => decide(true)}>
              Aceitar todos
            </button>
          </div>
        </section>
      ) : null}

      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby="cookie-preferences-title"
        onClose={() => setManaging(false)}
      >
        <form
          method="dialog"
          className={styles.dialogBody}
          onSubmit={(event) => {
            event.preventDefault();
            decide(analytics);
          }}
        >
          <h2 id="cookie-preferences-title" className={styles.dialogTitle}>
            Preferências de cookies
          </h2>
          <p className={styles.muted}>
            Escolha quais cookies o site pode usar. Os essenciais não podem ser desligados porque
            sem eles o site não funciona.
          </p>

          <div className={styles.category}>
            <div>
              <p className={styles.categoryTitle}>Essenciais</p>
              <p className={styles.muted}>
                Mantêm a sessão, a segurança e a retomada do seu cadastro. Não identificam você para
                anúncios.
              </p>
            </div>
            <span className={styles.always}>Sempre ativos</span>
          </div>

          <div className={styles.category}>
            <div>
              <p className={styles.categoryTitle} id="cookie-analytics-label">
                Análise de uso
              </p>
              <p className={styles.muted} id="cookie-analytics-description">
                Medem visitas, páginas e cliques de forma agregada (PostHog), para melhorar o site.
                Não usamos para anúncios nem vendemos esses dados.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={analytics}
              aria-labelledby="cookie-analytics-label"
              aria-describedby="cookie-analytics-description"
              className={styles.switch}
              data-on={analytics}
              onClick={() => setAnalytics((value) => !value)}
            >
              <span className={styles.knob} />
            </button>
          </div>

          <div className={styles.dialogActions}>
            <button type="submit" className={styles.secondary}>
              Salvar preferências
            </button>
            <button type="button" className={styles.primary} onClick={() => decide(true)}>
              Aceitar todos
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function CookiePreferencesButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT))}
    >
      Preferências de cookies
    </button>
  );
}
