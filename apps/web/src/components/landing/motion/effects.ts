import type { MotionSetup } from './use-gsap';

type EffectApi = Parameters<MotionSetup>[0];
type Effect = (api: EffectApi) => void | (() => void);

const ENGAGE_EVENTS = ['scroll', 'resize'] as const;

function onEngage(target: HTMLElement, engage: () => void): () => void {
  if (target.getBoundingClientRect().top < window.innerHeight) {
    engage();
    return () => undefined;
  }
  const stop = () => ENGAGE_EVENTS.forEach((type) => window.removeEventListener(type, start));
  function start() {
    stop();
    engage();
  }
  ENGAGE_EVENTS.forEach((type) => window.addEventListener(type, start, { passive: true }));
  return stop;
}

function converge({ gsap, root, conditions }: EffectApi) {
  if (!conditions.motion) return;
  const stage = root.querySelector<HTMLElement>('[data-converge]');
  const words = gsap.utils.toArray<HTMLElement>('[data-converge-word]', root);
  const result = root.querySelector<HTMLElement>('[data-converge-result]');
  if (!stage || !words.length) return;

  const spread = conditions.desktop ? [-34, 30, -18] : [-14, 12, -8];
  let timeline: ReturnType<typeof gsap.timeline> | undefined;
  const stop = onEngage(stage, () => {
    const built = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: stage,
        start: 'top 85%',
        end: conditions.desktop ? 'center 45%' : 'center 55%',
        scrub: 0.5,
      },
    });
    words.forEach((word, index) => {
      built.fromTo(
        word,
        { xPercent: spread[index % spread.length] as number, opacity: 0.28 },
        { xPercent: 0, opacity: 1 },
        0,
      );
    });
    if (result) {
      built.fromTo(result, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.35 }, 0.65);
    }
    timeline = built;
  });

  return () => {
    stop();
    timeline?.revert();
  };
}

function lift({ gsap, root, conditions }: EffectApi) {
  if (!conditions.motion || !conditions.desktop) return;
  const panels = gsap.utils.toArray<HTMLElement>('[data-lift]', root);
  const rail = root.firstElementChild;
  if (!panels.length || !rail) return;
  const lifted = getComputedStyle(panels[0] as HTMLElement).translate.split(' ')[1] ?? '';
  const offset = Math.abs(parseFloat(lifted)) || 56;
  gsap.fromTo(
    panels,
    { translate: 'none', y: 0 },
    {
      y: -offset,
      ease: 'none',
      scrollTrigger: { trigger: rail, start: 'top 90%', end: 'top 35%', scrub: 0.6 },
    },
  );
}

function howItWorks({ ScrollTrigger, root, conditions }: EffectApi) {
  const layout = root.querySelector<HTMLElement>('[data-how-layout]');
  const acts = Array.from(root.querySelectorAll<HTMLElement>('[data-act]'));
  const visuals = Array.from(root.querySelectorAll<HTMLElement>('[data-visual]'));
  if (!layout || !acts.length) return;
  const toggle = (elements: HTMLElement[], active: number) =>
    elements.forEach((element, index) => {
      if (index === active) element.setAttribute('data-active', '');
      else element.removeAttribute('data-active');
    });

  const stop = onEngage(layout, () => {
    layout.setAttribute('data-engaged', '');
    requestAnimationFrame(() =>
      requestAnimationFrame(() => layout.setAttribute('data-settled', '')),
    );
  });

  acts.forEach((act, index) => {
    ScrollTrigger.create({
      trigger: act,
      start: conditions.desktop ? 'top 55%' : 'top 75%',
      end: conditions.desktop ? 'bottom 55%' : 'bottom 25%',
      onToggle: (self) => {
        if (!self.isActive) return;
        layout.dataset.activeAct = String(index);
        toggle(acts, index);
        toggle(visuals, index);
      },
    });
  });

  return () => {
    stop();
    layout.removeAttribute('data-engaged');
    layout.removeAttribute('data-settled');
    layout.dataset.activeAct = '0';
    toggle(acts, -1);
    toggle(visuals, -1);
  };
}

function adaptive({ gsap, root, conditions }: EffectApi) {
  if (!conditions.motion) return;
  const track = root.querySelector<HTMLElement>('[data-track-fill]')?.parentElement;
  const fill = root.querySelector('[data-track-fill]');
  const head = root.querySelector('[data-track-head]');
  const steps = gsap.utils.toArray<HTMLElement>('[data-step]', root);
  if (!track || !fill || !head || !steps.length) return;

  const horizontal = conditions.desktop;
  let thresholds: number[] = [];
  const measure = () => {
    const box = track.getBoundingClientRect();
    thresholds = steps.map((step) => {
      const node = step.firstElementChild?.getBoundingClientRect() ?? step.getBoundingClientRect();
      const offset = horizontal ? node.left - box.left : node.top - box.top;
      return Math.max(0, offset / Math.max(1, horizontal ? box.width : box.height));
    });
  };
  const update = (progress: number) =>
    steps.forEach((step, index) => {
      if (progress >= (thresholds[index] ?? 1) - 0.005) step.setAttribute('data-reached', '');
      else step.removeAttribute('data-reached');
    });

  root.setAttribute('data-motion-live', '');
  const timeline = gsap.timeline({
    scrollTrigger: {
      trigger: root,
      start: horizontal ? 'top 72%' : 'top 70%',
      end: horizontal ? 'bottom 40%' : 'bottom 55%',
      scrub: 0.6,
      onRefresh: measure,
      onUpdate: (self) => update(self.progress),
    },
  });
  timeline
    .fromTo(fill, horizontal ? { scaleX: 0 } : { scaleY: 0 }, {
      ...(horizontal ? { scaleX: 1 } : { scaleY: 1 }),
      ease: 'none',
    })
    .fromTo(
      head,
      horizontal ? { left: '0%' } : { top: '0%' },
      { ...(horizontal ? { left: '100%' } : { top: '100%' }), ease: 'none' },
      0,
    );
  measure();
  update(timeline.scrollTrigger?.progress ?? 0);

  return () => {
    root.removeAttribute('data-motion-live');
    steps.forEach((step) => step.removeAttribute('data-reached'));
  };
}

function footer({ ScrollTrigger, root, conditions }: EffectApi) {
  if (!conditions.motion) return;
  const word = root.querySelector<HTMLElement>('[data-footer-glass]');
  if (!word) return;

  root.setAttribute('data-motion-live', '');
  ScrollTrigger.create({
    trigger: word,
    start: 'top 95%',
    once: true,
    onEnter: () => word.setAttribute('data-in', ''),
  });

  return () => {
    root.removeAttribute('data-motion-live');
    word.removeAttribute('data-in');
  };
}

export const SECTION_EFFECTS = {
  lift,
  converge,
  howItWorks,
  adaptive,
  footer,
} satisfies Record<string, Effect>;

export type SectionEffect = keyof typeof SECTION_EFFECTS;
