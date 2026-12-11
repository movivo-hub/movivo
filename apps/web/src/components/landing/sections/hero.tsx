import { cn } from '@/lib/utils';
import { LANDING_EVENTS } from '@/lib/landing/analytics';
import { TRIAL_DAYS, formatBRL, lowestMonthlyCents } from '@/lib/landing/pricing';
import { SECTION_IDS } from '@/lib/landing/site';

import landing from '../landing.module.css';
import { PulseLink, TrialCta } from '../ui/pulse-button';

import { HeroChat } from './hero-chat';
import styles from './hero.module.css';

const MODALITIES = ['Musculação', 'Corrida', 'HYROX', 'Híbrido'] as const;

export function Hero() {
  const fromPrice = formatBRL(lowestMonthlyCents());

  return (
    <section
      id={SECTION_IDS.top}
      className={cn(styles.hero, landing.themeDeep)}
      aria-labelledby="hero-title"
      data-section-view="hero"
    >
      <div className={styles.glow} aria-hidden="true" />
      <div className={landing.grain} aria-hidden="true" />

      <div className={cn(landing.container, styles.layout)}>
        <div className={styles.copy}>
          <h1 id="hero-title" className={styles.title} data-hero-in="1">
            <span className={styles.titleMain}>Largou o treino e a dieta de novo?</span>{' '}
            <span className={styles.titleSub}>O problema não era você.</span>
          </h1>
          <p className={styles.lead} data-hero-in="2">
            Faltava acompanhamento. Na MOVIVO, seu treino e sua dieta chegam no WhatsApp, são
            acompanhados todo dia e se ajustam quando a semana aperta.
          </p>

          <div className={styles.cta}>
            <div className={styles.actions} data-hero-in="3">
              <TrialCta
                event={LANDING_EVENTS.heroStartTrial}
                width="block"
                className={styles.primaryCta}
              >
                Começar meus {TRIAL_DAYS} dias grátis
              </TrialCta>
              <PulseLink
                href={`#${SECTION_IDS.howItWorks}`}
                event={LANDING_EVENTS.heroLearnMore}
                variant="secondary"
                className={styles.secondaryCta}
              >
                Ver como funciona
              </PulseLink>
            </div>
            <p className={styles.micro} data-hero-in="3">
              Sem app, sem cartão e sem cobrança automática. Depois, a partir de{' '}
              <strong>{fromPrice}/mês</strong>.
            </p>

            <ul className={styles.modalities} aria-label="Modalidades" data-hero-in="3">
              {MODALITIES.map((modality) => (
                <li key={modality}>{modality}</li>
              ))}
            </ul>
            <p className={styles.seal} data-hero-in="3">
              Método estruturado por um responsável profissional.{' '}
              <a href={`#${SECTION_IDS.trust}`}>Veja quem está por trás</a>
            </p>
          </div>
        </div>

        <HeroChat className={styles.chat} />
      </div>
    </section>
  );
}
