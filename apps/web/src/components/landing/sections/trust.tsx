import { cn } from '@/lib/utils';
import { movivoAssets } from '@/lib/landing/assets';
import { RESPONSIBLE_PROFESSIONAL, SECTION_IDS, crefLabel } from '@/lib/landing/site';

import landing from '../landing.module.css';
import { MediaSlot } from '../ui/media-slot';
import { SectionIndex } from '../ui/section-index';

import { LeonardoDetails } from './leonardo-details';
import styles from './trust.module.css';

const PILLARS = [
  {
    title: 'Metodologia baseada em evidências',
    text: 'Critérios de treino e alimentação escritos a partir da ciência do exercício e da nutrição.',
  },
  {
    title: 'Regras definidas por profissionais',
    text: 'A tecnologia só age dentro das políticas publicadas por profissionais registrados nos seus conselhos.',
  },
  {
    title: 'Avaliação humana quando importa',
    text: 'Sinais de saúde, dores e situações fora das regras seguem para a equipe, com responsável técnico registrado no CREF.',
  },
] as const;

export function Trust() {
  const professional = RESPONSIBLE_PROFESSIONAL;
  return (
    <section
      id={SECTION_IDS.trust}
      className={cn(landing.section, landing.themeLight)}
      aria-labelledby="trust-title"
      data-section-view="trust"
    >
      <div className={cn(landing.container, styles.layout)}>
        <div className={styles.copy}>
          <SectionIndex label="Quem está por trás" />
          <h2 id="trust-title" className={cn(landing.h2, styles.title)}>
            Por trás de cada mensagem, um método validado por um profissional.
          </h2>
          <ul className={styles.pillars}>
            {PILLARS.map((pillar) => (
              <li key={pillar.title}>
                <strong>{pillar.title}</strong>
                <span>{pillar.text}</span>
              </li>
            ))}
          </ul>
          <p className={styles.transparency}>
            <strong>Com transparência:</strong> quem conversa com você pelo WhatsApp são os agentes
            especialistas da MOVIVO, um time de inteligência artificial treinado por profissionais.
            Eles estão disponíveis a qualquer hora, sempre seguindo a metodologia e as regras
            definidas por profissionais.
          </p>
        </div>

        <div className={styles.leoColumn}>
          <article className={styles.leo} aria-labelledby="leo-name">
            <MediaSlot
              asset={movivoAssets.people.leonardo}
              aspectRatio="4 / 5"
              fallbackVariant="portrait"
              monogram="L"
              alt={`${professional.name}, ${professional.role.toLowerCase()} da MOVIVO`}
              sizes="(min-width: 1024px) 300px, 90vw"
              className={styles.leoPortrait}
            />
            <div className={styles.leoInfo}>
              <p id="leo-name" className={styles.leoName}>
                {professional.name}
              </p>
              <p className={styles.leoRole}>{professional.role}</p>
              <p className={styles.leoCred}>
                {professional.profession} · {crefLabel(professional)}
              </p>
              <p className={styles.leoSummary}>{professional.summary}</p>
              <p className={styles.leoBio}>{professional.bio}</p>
              <dl className={styles.leoFacts}>
                <div>
                  <dt>{professional.practice.years}</dt>
                  <dd>{professional.practice.label}</dd>
                </div>
                <div>
                  <dt>Professor</dt>
                  <dd>no ensino superior e na educação profissional</dd>
                </div>
              </dl>
              <LeonardoDetails />
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
