import { cn } from '@/lib/utils';
import { buildFaq } from '@/lib/landing/faq';
import { SECTION_IDS } from '@/lib/landing/site';

import landing from '../landing.module.css';
import { SectionIndex } from '../ui/section-index';

import { FaqList } from './faq-list';
import styles from './faq.module.css';

export function Faq() {
  return (
    <section
      id={SECTION_IDS.faq}
      className={cn(landing.section, landing.themeLight, styles.faq)}
      aria-labelledby="faq-title"
      data-section-view="faq"
    >
      <div className={landing.container}>
        <header className={styles.header}>
          <SectionIndex label="Perguntas frequentes" />
          <h2 id="faq-title" className={cn(landing.h2, styles.title)}>
            Antes de começar
          </h2>
        </header>
        <FaqList items={buildFaq()} />
      </div>
    </section>
  );
}
