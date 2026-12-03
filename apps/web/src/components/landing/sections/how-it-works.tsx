import { cn } from '@/lib/utils';
import { LANDING_EVENTS } from '@/lib/landing/analytics';
import { TRIAL_DAYS } from '@/lib/landing/pricing';
import { SECTION_IDS } from '@/lib/landing/site';

import landing from '../landing.module.css';
import { SectionMotion } from '../motion/section-motion';
import { IPhone } from '../ui/iphone';
import { WhatsAppGlyph } from '../ui/whatsapp';
import { TrialCta } from '../ui/pulse-button';
import { SectionIndex } from '../ui/section-index';

import { HowItWorksSteps } from './how-it-works-steps';
import { ACT_SCREENS } from './how-it-works-visuals';
import styles from './how-it-works.module.css';

const ACTS = [
  {
    label: 'Você conta',
    title: 'Você conta quem é e aonde quer chegar.',
    text: 'Uma anamnese online sobre objetivo, rotina, experiência, onde você treina, alimentação e saúde. Você responde uma vez, no seu tempo.',
  },
  {
    label: 'Você recebe',
    title: 'Seu treino e seu plano alimentar chegam no WhatsApp.',
    text: 'Pensados juntos, dentro dos métodos definidos por um profissional registrado. Em PDF e num link sempre atualizado.',
  },
  {
    label: 'Você treina',
    title: 'O dia a dia acontece na conversa.',
    text: 'Todo dia o treino chega no seu WhatsApp. Você registra séries e cargas, manda a refeição por foto, áudio ou texto e responde um check-in rápido.',
  },
  {
    label: 'Seu plano se ajusta',
    title: 'A semana mudou? O plano também.',
    text: 'Dormiu mal, a agenda apertou, o aparelho estava ocupado? Conte na conversa: o exercício é trocado, o treino fica mais curto ou a semana é reorganizada.',
  },
] as const;

const WHATSAPP_POINTS = [
  {
    title: 'Nada para instalar',
    text: 'Sem aplicativo, sem senha, sem plataforma nova para aprender.',
  },
  {
    title: 'Tudo na mesma conversa',
    text: 'Treino do dia, registros, check-ins e dúvidas num lugar que você já abre todo dia.',
  },
  {
    title: 'Resposta a qualquer hora',
    text: 'Inclusive à noite e no fim de semana, quando a dúvida aparece.',
  },
] as const;

export function HowItWorks() {
  return (
    <section
      id={SECTION_IDS.howItWorks}
      className={cn(landing.section, landing.themeWhite, styles.how)}
      aria-labelledby="how-title"
      data-section-view="how_it_works"
    >
      <div className={landing.container}>
        <header className={styles.header}>
          <SectionIndex label="Como funciona" />
          <h2 id="how-title" className={cn(landing.h2, styles.title)}>
            Simples de começar. Fácil de manter.
          </h2>
        </header>

        <HowItWorksSteps
          acts={ACTS}
          screens={ACT_SCREENS.map((Screen, index) => (
            <Screen key={index} />
          ))}
        />

        <SectionMotion effect="howItWorks">
          <div className={styles.layout} data-how-layout="" data-active-act="0">
            <div className={styles.stage} aria-hidden="true">
              <IPhone time="12:49" className={styles.stagePhone}>
                {ACT_SCREENS.map((Screen, index) => (
                  <div key={index} className={styles.screenLayer} data-visual={index}>
                    <Screen />
                  </div>
                ))}
              </IPhone>
              <ol className={styles.progress}>
                {ACTS.map((act, index) => (
                  <li key={act.label} data-step={index}>
                    <span>{String(index + 1).padStart(2, '0')}</span>
                  </li>
                ))}
              </ol>
            </div>

            <ol className={styles.acts}>
              {ACTS.map((act, index) => {
                return (
                  <li key={act.label} className={styles.act} data-act={index}>
                    <p className={styles.actLabel}>
                      <span>{String(index + 1).padStart(2, '0')}</span>
                      {act.label}
                    </p>
                    <h3 className={cn(landing.h3, styles.actTitle)}>{act.title}</h3>
                    <p className={cn(landing.body, landing.secondaryText)}>{act.text}</p>
                  </li>
                );
              })}
            </ol>
          </div>
        </SectionMotion>
      </div>

      <div
        id={SECTION_IDS.whatsapp}
        className={cn(landing.container, styles.whatsapp)}
        aria-labelledby="whatsapp-title"
        data-anchor=""
        data-section-view="whatsapp"
      >
        <p className={styles.whatsappBadge}>
          <WhatsAppGlyph className={styles.whatsappIcon} />
          100% pelo WhatsApp
        </p>
        <div className={styles.whatsappHead}>
          <h3 id="whatsapp-title" className={styles.whatsappTitle}>
            Seu acompanhamento acontece no WhatsApp. <span>Sem baixar outro aplicativo.</span>
          </h3>
        </div>
        <ul className={styles.whatsappPoints}>
          {WHATSAPP_POINTS.map((point) => (
            <li key={point.title}>
              <strong>{point.title}</strong>
              <span>{point.text}</span>
            </li>
          ))}
        </ul>
        <div className={styles.whatsappCta}>
          <TrialCta event={LANDING_EVENTS.whatsappStart} width="block">
            Começar meus {TRIAL_DAYS} dias grátis
          </TrialCta>
          <p>Sem cartão. Seu plano chega no WhatsApp.</p>
        </div>
      </div>
    </section>
  );
}
