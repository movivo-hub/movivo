import type { CSSProperties } from 'react';
import Image from 'next/image';

import { cn } from '@/lib/utils';
import { movivoAssets } from '@/lib/landing/assets';
import { SECTION_IDS } from '@/lib/landing/site';

import landing from '../landing.module.css';
import { SectionMotion } from '../motion/section-motion';
import { RevealLines } from '../ui/reveal-lines';
import { SectionIndex } from '../ui/section-index';

import styles from './modalities.module.css';

type Modality = {
  id: string;
  name: string;
  text: string;
  photo: { src: string; position?: string };
};

const MODALITIES: readonly Modality[] = [
  {
    id: 'strength',
    name: 'Musculação',
    text: 'Para ganhar força e massa muscular, melhorar a composição corporal e evoluir com método.',
    photo: { src: movivoAssets.photos.strength, position: '30% 50%' },
  },
  {
    id: 'running',
    name: 'Corrida',
    text: 'Do primeiro quilômetro à maratona: condicionamento, ritmo e preparação para provas.',
    photo: { src: movivoAssets.photos.running, position: '45% 60%' },
  },
  {
    id: 'hyrox',
    name: 'HYROX',
    text: 'Força e resistência para as estações e os 8 km de corrida da prova, com o tempo de prova como meta.',
    photo: { src: movivoAssets.photos.hyrox, position: '40% 55%' },
  },
  {
    id: 'hybrid',
    name: 'Treino híbrido',
    text: 'Ou uma combinação entre as modalidades que você quiser praticar, estruturada para que a recuperação e a alimentação façam sentido e trabalhem juntas.',
    photo: { src: movivoAssets.photos.hybrid, position: '45% 50%' },
  },
];

const REVEAL_DELAYS = [0, 140, 240, 300] as const;

const FOR_WHO = [
  'Já começou e parou mais de uma vez, e quer conseguir manter.',
  'Vai começar agora e quer fazer certo desde o primeiro treino.',
  'Já treina, mas parou de evoluir ou quer acompanhamento de perto.',
  'Quer ganhar massa, perder gordura, correr melhor, encarar uma prova ou ter mais saúde.',
] as const;

const NOT_FOR = [
  'Procura personal presencial na academia.',
  'Quer só uma ficha de treino pronta e genérica.',
  'Precisa de acompanhamento de saúde por uma condição clínica.',
  'Tem menos de 18 anos.',
] as const;

export function Modalities() {
  return (
    <section
      id={SECTION_IDS.modalities}
      className={cn(landing.section, landing.themeDeep, styles.modalities)}
      aria-labelledby="modalities-title"
      data-section-view="modalities"
    >
      <div className={landing.containerWide}>
        <header className={styles.header}>
          <SectionIndex label="Modalidades" />
          <RevealLines
            id="modalities-title"
            className={cn(landing.poster, styles.title)}
            lines={['Escolha a sua.', 'Ou combine.']}
          />
          <p className={cn(landing.lead, landing.secondaryText, styles.lead)}>
            Cada modalidade tem método próprio. O que muda é como ele se aplica a você: no seu
            nível, no seu tempo e no seu objetivo.
          </p>
        </header>
      </div>

      <SectionMotion effect="lift">
        <div className={styles.rail}>
          <ul className={styles.grid}>
            {MODALITIES.map((modality, index) => (
              <li
                key={modality.id}
                className={styles.panel}
                data-lift={index % 2 === 1 ? '' : undefined}
              >
                <div
                  className={styles.media}
                  data-reveal-media=""
                  style={{ '--d': REVEAL_DELAYS[index] } as CSSProperties}
                >
                  <Image
                    src={modality.photo.src}
                    alt=""
                    fill
                    sizes="(min-width: 1024px) 24vw, 46vw"
                    className={styles.photo}
                    style={{ objectPosition: modality.photo.position }}
                  />
                  <span className={styles.index} aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                </div>
                <h3 className={styles.name}>{modality.name}</h3>
                <p className={styles.text}>{modality.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </SectionMotion>

      <div className={landing.containerWide}>
        <p className={styles.note}>
          <strong>Joga futebol, pedala, luta ou pratica outro esporte?</strong> Conte na anamnese: o
          plano considera esse esforço na sua semana.
        </p>

        <div
          id={SECTION_IDS.audience}
          className={styles.audience}
          aria-labelledby="audience-title"
          data-anchor=""
          data-section-view="audience"
        >
          <h3 id="audience-title" className={styles.audienceTitle}>
            Feito para quem quer continuar desta vez.
          </h3>

          <div className={styles.compare}>
            <section className={styles.compareCol} aria-labelledby="audience-yes">
              <h4 id="audience-yes" className={styles.compareHead}>
                <CheckIcon /> É para você se
              </h4>
              <ul className={styles.compareList}>
                {FOR_WHO.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
            <section className={styles.compareCol} data-side="no" aria-labelledby="audience-no">
              <h4 id="audience-no" className={styles.compareHead}>
                <CrossIcon /> Não é para você se
              </h4>
              <ul className={styles.compareList}>
                {NOT_FOR.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          </div>

          <p className={styles.fitNote}>
            Se a anamnese indicar um ponto de atenção de saúde, a equipe avalia antes de liberar o
            seu plano.
          </p>
        </div>
      </div>
    </section>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={styles.compareIcon}>
      <path d="M4.5 10.5 8 14l7.5-8" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={styles.compareIcon}>
      <path d="m6 6 8 8M14 6l-8 8" />
    </svg>
  );
}
