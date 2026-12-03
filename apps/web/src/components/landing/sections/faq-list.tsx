'use client';

import type { FaqItem } from '@/lib/landing/faq';
import { trackLandingEvent } from '@/lib/landing/analytics';

import styles from './faq.module.css';

export function FaqList({ items }: { items: readonly FaqItem[] }) {
  return (
    <div className={styles.list}>
      {items.map((item) => (
        <details
          key={item.id}
          className={styles.item}
          onToggle={(event) => {
            if (event.currentTarget.open) trackLandingEvent('faq_item_open', { item: item.id });
          }}
        >
          <summary className={styles.summary}>
            <h3 className={styles.question}>{item.question}</h3>
            <span className={styles.icon} aria-hidden="true" />
          </summary>
          <p className={styles.answer}>{item.answer}</p>
        </details>
      ))}
    </div>
  );
}
