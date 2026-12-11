import Image from 'next/image';

import { cn } from '@/lib/utils';
import { LANDING_EVENTS } from '@/lib/landing/analytics';
import { movivoAssets } from '@/lib/landing/assets';
import { SECTION_IDS } from '@/lib/landing/site';
import { TRIAL_DAYS, formatBRL, lowestMonthlyCents } from '@/lib/landing/pricing';

import landing from '../landing.module.css';
import { TrialCta } from '../ui/pulse-button';
import { RevealLines } from '../ui/reveal-lines';

import styles from './final-cta.module.css';

export function FinalCta() {
  return (
    <section
      id={SECTION_IDS.finalCta}
      className={cn(landing.themeDeep, styles.final)}
      aria-labelledby="final-title"
    >
      <div className={styles.backdrop} aria-hidden="true" />
      <div className={styles.media} data-reveal-media="" aria-hidden="true">
        <Image
          src={movivoAssets.photos.finale}
          alt=""
          fill
          sizes="(min-width: 1024px) 42vw, 100vw"
          className={styles.photo}
        />
      </div>
      <div className={landing.grain} aria-hidden="true" />

      <div className={cn(landing.containerWide, styles.content)}>
        <RevealLines
          id="final-title"
          className={cn(landing.poster, styles.display)}
          lines={[
            'Desta vez,',
            'o plano',
            <span key="s" className={styles.accent}>
              acompanha você.
            </span>,
          ]}
        />
        <p className={styles.lead}>
          Responda a anamnese, receba seu treino e seu plano alimentar no WhatsApp e teste por{' '}
          {TRIAL_DAYS} dias, sem cartão.
        </p>
        <div className={styles.action}>
          <TrialCta event={LANDING_EVENTS.finalStartTrial}>
            Começar meus {TRIAL_DAYS} dias grátis
          </TrialCta>
          <p className={styles.micro}>
            Sem cobrança automática. Depois, a partir de {formatBRL(lowestMonthlyCents())}/mês.
          </p>
        </div>
      </div>
    </section>
  );
}
