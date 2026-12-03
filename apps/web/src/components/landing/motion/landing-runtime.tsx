'use client';

import { useEffect, useLayoutEffect } from 'react';

import { captureFirstTouch } from '@/lib/first-touch';
import {
  LANDING_SECTIONS,
  sectionViewEvent,
  trackLandingEvent,
  type LandingSection,
} from '@/lib/landing/analytics';
import { selectPlan } from '@/lib/landing/plan-selection';

import { scrollToSection } from '../ui/scroll-to-section';
import { LANDING_ROOT_SELECTOR } from '../ui/use-landing-portal';

import { MOTION_QUERIES } from './gsap';

const REVEAL_SELECTOR = '[data-reveal-lines], [data-reveal-media]';

const SECTION_SET = new Set<string>(LANDING_SECTIONS);

function isLandingSection(value: string | undefined): value is LandingSection {
  return value !== undefined && SECTION_SET.has(value);
}

function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function LandingRuntime() {
  useLayoutEffect(() => {
    const { history } = window;
    const previous = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    const { hash, pathname, search } = window.location;
    const deepLink = hash ? document.getElementById(hash.slice(1)) : null;
    if (hash) history.replaceState(history.state, '', pathname + search);
    if (deepLink) deepLink.scrollIntoView({ block: 'start', behavior: 'instant' });
    else window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    return () => {
      history.scrollRestoration = previous;
    };
  }, []);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || !isPlainClick(event)) return;
      const anchor = event.target instanceof Element ? event.target.closest('a') : null;
      const href = anchor?.getAttribute('href');
      if (!href?.startsWith('#') || href.length < 2) return;
      if (scrollToSection(href.slice(1))) event.preventDefault();
    }
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  useEffect(() => {
    captureFirstTouch();
  }, []);

  useEffect(() => () => selectPlan(null), []);

  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') return;
    const seen = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const section = (entry.target as HTMLElement).dataset.sectionView;
          if (!entry.isIntersecting || !isLandingSection(section) || seen.has(section)) continue;
          seen.add(section);
          trackLandingEvent(sectionViewEvent(section));
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.35 },
    );
    document
      .querySelectorAll<HTMLElement>('[data-section-view]')
      .forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const root = document.querySelector<HTMLElement>(LANDING_ROOT_SELECTOR);
    if (!root || typeof IntersectionObserver !== 'function') return;
    if (!window.matchMedia(MOTION_QUERIES.motion).matches) return;

    const pending = Array.from(root.querySelectorAll<HTMLElement>(REVEAL_SELECTOR)).filter(
      (element) => element.getBoundingClientRect().top > window.innerHeight * 0.92,
    );
    if (!pending.length) return;

    for (const element of pending) element.setAttribute('data-reveal-pending', '');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute('data-revealed', '');
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -12% 0px' },
    );
    pending.forEach((element) => observer.observe(element));

    return () => {
      observer.disconnect();
      for (const element of pending) {
        element.removeAttribute('data-reveal-pending');
        element.removeAttribute('data-revealed');
      }
    };
  }, []);

  return null;
}
