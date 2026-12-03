import { cn } from '@/lib/utils';
import { SECTION_IDS } from '@/lib/landing/site';

import landing from '../landing.module.css';
import { SectionMotion } from '../motion/section-motion';
import { RevealLines } from '../ui/reveal-lines';
import { SectionIndex } from '../ui/section-index';

import styles from './manifesto.module.css';

const SITUATIONS = [
  'Começa motivado e, em poucas semanas, a rotina vence o treino.',
  'Treina com esforço, mas não sabe se está fazendo o certo para o seu objetivo.',
  'O treino vem de um lugar, a dieta de outro, e um não conversa com o outro.',
  'Segue um plano feito para a semana perfeita, que quase nunca acontece.',
] as const;

const PILLARS = [
  {
    title: 'Treino individualizado',
    text: 'Para o seu nível, os seus dias e o equipamento que você tem. Nada de ficha genérica copiada da internet.',
  },
  {
    title: 'Nutrição integrada',
    text: 'Com a comida que você já come, calculada para o seu objetivo e para o treino que você faz.',
  },
  {
    title: 'Acompanhamento contínuo',
    text: 'A semana saiu do roteiro? O plano se ajusta a ela, para você seguir em vez de recomeçar.',
  },
] as const;

const PARTS = ['Treino.', 'Nutrição.', 'Acompanhamento.'] as const;

export function Manifesto() {
  return (
    <section
      id={SECTION_IDS.problem}
      className={cn(landing.section, landing.themeLight, styles.manifesto)}
      aria-labelledby="problem-title"
      data-section-view="problem"
    >
      <div className={landing.container}>
        <div className={styles.problem}>
          <header className={styles.header}>
            <SectionIndex label="O problema" />
            <RevealLines
              id="problem-title"
              className={cn(landing.h2, styles.title)}
              lines={['Você não precisa de', 'mais uma ficha de treino.']}
            />
            <p className={cn(landing.lead, landing.secondaryText)}>
              Precisa de um plano que acompanhe a sua vida, inclusive nas semanas que não saem como
              planejado.
            </p>
          </header>

          <ol className={styles.list}>
            {SITUATIONS.map((situation, index) => (
              <li key={situation} className={styles.item}>
                <span className={styles.index} aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <p>{situation}</p>
              </li>
            ))}
          </ol>
        </div>

        <p className={styles.turn}>
          Não é falta de <s className={styles.strike}>força de vontade</s>.{' '}
          <strong>É falta de estrutura</strong> e de acompanhamento de verdade no dia a dia.
        </p>
      </div>

      <div
        id={SECTION_IDS.solution}
        className={styles.solution}
        aria-labelledby="solution-title"
        data-anchor=""
        data-section-view="solution"
      >
        <SectionMotion effect="converge" className={landing.container}>
          <p className={styles.kicker}>A MOVIVO</p>
          <h2 id="solution-title" className={styles.converge} data-converge="">
            {PARTS.map((part) => (
              <span key={part} className={styles.part} data-converge-word="">
                {part}{' '}
              </span>
            ))}
            <span className={styles.result} data-converge-result="">
              Uma estratégia só.
            </span>
          </h2>

          <div className={styles.answer}>
            <p className={cn(landing.lead, styles.answerLead)}>
              Em vez de juntar aplicativos, planilhas e conselhos soltos, você tem tudo integrado na
              conversa que já abre todo dia. Cada parte considera as outras, e tudo parte de você:
              objetivo, rotina, preferências e evolução.
            </p>
            <ol className={styles.pillars}>
              {PILLARS.map((pillar) => (
                <li key={pillar.title} className={styles.pillar}>
                  <h3 className={styles.pillarTitle}>
                    {pillar.title.split(' ').map((word, index) => (
                      <span key={word} className={styles.pillarTitleLine}>
                        {index > 0 ? ' ' : null}
                        {word}
                      </span>
                    ))}
                  </h3>
                  <p>{pillar.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </SectionMotion>
      </div>
    </section>
  );
}
