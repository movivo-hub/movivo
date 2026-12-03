'use client';

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

import { MOTION_QUERIES } from '../motion/gsap';
import { IPhone } from '../ui/iphone';

import styles from './how-it-works-steps.module.css';

type Act = { label: string; title: string; text: string };

const STEP_MS = 6500;
const SWIPE_MIN = 40;

export function HowItWorksSteps({
  acts,
  screens,
  className,
}: {
  acts: readonly Act[];
  screens: readonly ReactNode[];
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const swipeFrom = useRef<number | null>(null);
  const [active, setActive] = useState(0);
  const [visible, setVisible] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const count = acts.length;

  useEffect(() => {
    setAutoplay(window.matchMedia(MOTION_QUERIES.motion).matches);
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(Boolean(entry?.isIntersecting)),
      { threshold: 0.5 },
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!autoplay || !visible) return;
    const id = window.setTimeout(() => setActive((current) => (current + 1) % count), STEP_MS);
    return () => window.clearTimeout(id);
  }, [active, autoplay, visible, count]);

  const go = (index: number) => setActive((index + count) % count);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    swipeFrom.current = event.clientX;
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (swipeFrom.current === null) return;
    const delta = event.clientX - swipeFrom.current;
    swipeFrom.current = null;
    if (Math.abs(delta) < SWIPE_MIN) return;
    go(active + (delta < 0 ? 1 : -1));
  };

  const act = acts[active];

  return (
    <div
      ref={rootRef}
      className={cn(styles.steps, className)}
      data-playing={autoplay && visible ? '' : undefined}
    >
      <ol className={styles.bars} aria-label="Passos">
        {acts.map((item, index) => (
          <li key={item.label}>
            <button
              type="button"
              className={styles.bar}
              data-state={index < active ? 'done' : index === active ? 'active' : 'next'}
              aria-current={index === active ? 'step' : undefined}
              aria-label={`Passo ${index + 1}: ${item.label}`}
              onClick={() => go(index)}
            >
              <span
                key={index === active ? `fill-${active}` : 'fill'}
                className={styles.fill}
                style={{ animationDuration: `${STEP_MS}ms` }}
              />
            </button>
          </li>
        ))}
      </ol>

      <div
        className={styles.stage}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (swipeFrom.current = null)}
        aria-hidden="true"
      >
        <IPhone
          time={active === 0 ? '18:12' : '12:49'}
          className={cn(styles.phone, active === 0 && styles.darkTop)}
        >
          {screens.map((screen, index) => (
            <div
              key={index}
              className={styles.layer}
              data-active={index === active ? '' : undefined}
            >
              {screen}
            </div>
          ))}
        </IPhone>
      </div>

      <div className={styles.controls}>
        <button
          type="button"
          className={styles.arrow}
          aria-label="Passo anterior"
          onClick={() => go(active - 1)}
        >
          <ChevronIcon direction="left" />
        </button>
        <p className={styles.counter} aria-hidden="true">
          <strong>{String(active + 1).padStart(2, '0')}</strong>
          <span>/</span>
          {String(count).padStart(2, '0')}
        </p>
        <button
          type="button"
          className={styles.arrow}
          aria-label="Próximo passo"
          onClick={() => go(active + 1)}
        >
          <ChevronIcon direction="right" />
        </button>
      </div>

      {act ? (
        <div key={active} className={styles.copy} aria-live="polite">
          <p className={styles.label}>
            <span>{String(active + 1).padStart(2, '0')}</span>
            {act.label}
          </p>
          <h3 className={styles.title}>{act.title}</h3>
          <p className={styles.text}>{act.text}</p>
        </div>
      ) : null}
    </div>
  );
}

function ChevronIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={styles.chevron}>
      <path d={direction === 'left' ? 'M12.5 4.5 7 10l5.5 5.5' : 'M7.5 4.5 13 10l-5.5 5.5'} />
    </svg>
  );
}
