import { cn } from '@/lib/utils';
import { OFFER_INCLUDES, formatBRL, lowestDailyCents } from '@/lib/landing/pricing';
import { SECTION_IDS } from '@/lib/landing/site';

import landing from '../landing.module.css';
import { SectionIndex } from '../ui/section-index';

import { PricingPlans } from './pricing-plans';
import styles from './pricing.module.css';

export function Pricing() {
  return (
    <section
      id={SECTION_IDS.pricing}
      className={cn(landing.section, landing.themeDeep, styles.pricing)}
      aria-labelledby="pricing-title"
      data-section-view="pricing"
    >
      <div className={landing.container}>
        <header className={styles.header}>
          <SectionIndex label="A oferta" className={styles.index} />
          <h2 id="pricing-title" className={cn(landing.h2, styles.title)}>
            Um plano. Tudo incluso.
          </h2>
          <p className={cn(landing.lead, landing.secondaryText, styles.lead)}>
            Treino, plano alimentar e acompanhamento todo dia, a partir de{' '}
            {formatBRL(lowestDailyCents())} por dia. Você escolhe só o período.
          </p>
        </header>

        <PricingPlans />

        <div className={styles.includes}>
          <h3 className={styles.includesTitle}>Incluso em qualquer período</h3>
          <ul className={styles.includeList}>
            {OFFER_INCLUDES.map((item) => (
              <li key={item.title}>
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M5 10.5 8.5 14 15 6.5" />
                </svg>
                {item.title}
              </li>
            ))}
          </ul>
        </div>

        <p className={styles.footnote}>
          O teste começa quando você termina a anamnese. Depois, cartão ou Pix, só se decidir
          continuar. Para maiores de 18 anos.
        </p>
      </div>
    </section>
  );
}
