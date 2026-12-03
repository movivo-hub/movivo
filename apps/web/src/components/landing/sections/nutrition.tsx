import { cn } from '@/lib/utils';
import { SECTION_IDS } from '@/lib/landing/site';

import landing from '../landing.module.css';
import { IPhone } from '../ui/iphone';
import { ScriptedChat } from '../ui/scripted-chat';
import { SectionIndex } from '../ui/section-index';

import { MEAL_ADAPT_CHAT } from './chat-scripts';
import styles from './nutrition.module.css';

const FEATURES = [
  {
    title: 'Com a comida que você gosta',
    text: 'Calorias e proteínas definidas para o seu objetivo e o seu treino, sem os alimentos que você evita.',
  },
  {
    title: 'Registro numa foto',
    text: 'Mande o prato por foto, áudio ou texto. Calorias e macros voltam na hora, com porções estimadas que você pode corrigir.',
  },
  {
    title: 'Faltou um ingrediente? Tudo bem.',
    text: 'Conte o que tem em casa e receba uma refeição possível, com o resto do dia equilibrado.',
  },
  {
    title: 'Refeição livre, sem culpa',
    text: 'Prevista desde o início, para o plano caber na vida real.',
  },
  {
    title: 'Revista toda semana',
    text: 'Peso, registros e treino lidos juntos para ajustar a alimentação quando necessário.',
  },
] as const;

export function Nutrition() {
  return (
    <section
      id={SECTION_IDS.nutrition}
      className={cn(landing.section, landing.themeLight)}
      aria-labelledby="nutrition-title"
      data-section-view="nutrition"
    >
      <div className={cn(landing.container, styles.layout)}>
        <div className={styles.copy}>
          <SectionIndex label="Nutrição integrada" />
          <h2 id="nutrition-title" className={cn(landing.h2, styles.title)}>
            Comer bem sem virar refém do plano.
          </h2>
          <p className={cn(landing.lead, landing.secondaryText)}>
            Seu plano alimentar nasce do seu objetivo, do seu treino e da comida que você já come, e
            se adapta quando o dia não sai como previsto. Incluso na assinatura, sem custo extra.
          </p>

          <ul className={styles.features}>
            {FEATURES.map((feature, index) => (
              <li key={feature.title}>
                <span className={styles.featureIndex} aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <strong>{feature.title}</strong>
                <span>{feature.text}</span>
              </li>
            ))}
          </ul>

          <p className={styles.disclaimer}>
            A orientação alimentar da MOVIVO não substitui o acompanhamento de profissionais de
            saúde em casos clínicos.
          </p>
        </div>

        <figure className={styles.figure}>
          <IPhone time="07:11" className={styles.phone}>
            <ScriptedChat
              items={MEAL_ADAPT_CHAT}
              initial={1}
              label="Conversa ilustrativa: adaptar uma refeição"
            />
          </IPhone>
          <figcaption className={styles.caption}>Conversa ilustrativa</figcaption>
        </figure>
      </div>
    </section>
  );
}
