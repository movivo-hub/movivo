import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ALL_OFF,
  DESKTOP_MOTION,
  MOBILE_MOTION,
  createFakeGsap,
  type FakeTrigger,
} from '../../../../test/landing-fakes';

vi.mock('./use-gsap', () => ({ useGsap: vi.fn() }));

import { Footer } from '../layout/footer';
import { FollowUp } from '../sections/follow-up';
import { HowItWorks } from '../sections/how-it-works';
import { Manifesto } from '../sections/manifesto';

import { SECTION_EFFECTS, type SectionEffect } from './effects';
import type { MotionConditions } from './gsap';

function run(effect: SectionEffect, conditions: MotionConditions) {
  const root = document.querySelector<HTMLElement>(`[data-motion="${effect}"]`);
  if (!root) throw new Error(`raiz do efeito ${effect} não encontrada`);
  const fake = createFakeGsap(conditions);
  const cleanup = SECTION_EFFECTS[effect]({ ...fake.api, root, conditions });
  return { ...fake, root, cleanup };
}

function byTrigger(triggers: FakeTrigger[], element: Element, callback: keyof FakeTrigger['vars']) {
  return triggers.find((trigger) => trigger.vars.trigger === element && callback in trigger.vars);
}

beforeEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('movimento reduzido', () => {
  it.each([
    ['converge', Manifesto],
    ['adaptive', FollowUp],
    ['footer', Footer],
  ] as const)('%s não cria animação nem gatilho', (effect, Section) => {
    render(<Section />);
    const { gsap, ScrollTrigger } = run(effect, ALL_OFF);
    expect(gsap.fromTo).not.toHaveBeenCalled();
    expect(gsap.timeline).not.toHaveBeenCalled();
    expect(ScrollTrigger.create).not.toHaveBeenCalled();
  });
});

describe('converge', () => {
  it.each([
    ['desktop', DESKTOP_MOTION, 34],
    ['mobile', MOBILE_MOTION, 14],
  ] as const)(
    '%s: as três partes saem desalinhadas e terminam na mesma coluna, no scrub',
    (_, conditions, spread) => {
      render(<Manifesto />);
      const { timelines } = run('converge', conditions);
      const timeline = timelines[0];
      expect(timeline?.vars).toMatchObject({ scrollTrigger: { scrub: expect.any(Number) } });

      const words = [...document.querySelectorAll('[data-converge-word]')];
      expect(words).toHaveLength(3);
      const moves = timeline?.calls.filter(
        ([method, target]) => method === 'fromTo' && words.includes(target as Element),
      );
      expect(moves).toHaveLength(3);
      expect(Math.abs(Number((moves?.[0]?.[2] as { xPercent: number }).xPercent))).toBe(spread);
      for (const move of moves ?? []) expect(move[3]).toMatchObject({ xPercent: 0, opacity: 1 });
    },
  );

  it('abaixo da tela, as partes só saem do lugar na primeira rolagem e o cleanup desfaz', () => {
    render(<Manifesto />);
    const stage = document.querySelector<HTMLElement>('[data-converge]');
    vi.spyOn(stage as HTMLElement, 'getBoundingClientRect').mockReturnValue({
      top: window.innerHeight + 400,
    } as DOMRect);
    const { timelines, cleanup } = run('converge', MOBILE_MOTION);
    expect(timelines).toHaveLength(0);

    window.dispatchEvent(new Event('scroll'));
    expect(timelines).toHaveLength(1);
    window.dispatchEvent(new Event('scroll'));
    expect(timelines).toHaveLength(1);

    cleanup?.();
    expect(timelines[0]?.revert).toHaveBeenCalled();
  });

  it('sem rolagem, o cleanup cancela a espera e nada é criado', () => {
    render(<Manifesto />);
    const stage = document.querySelector<HTMLElement>('[data-converge]');
    vi.spyOn(stage as HTMLElement, 'getBoundingClientRect').mockReturnValue({
      top: window.innerHeight + 400,
    } as DOMRect);
    const { timelines, cleanup } = run('converge', DESKTOP_MOTION);

    cleanup?.();
    window.dispatchEvent(new Event('resize'));
    expect(timelines).toHaveLength(0);
  });
});

describe('how it works', () => {
  it('o ato em leitura vira o visual ativo — também com movimento reduzido', () => {
    render(<HowItWorks />);
    const { triggers, cleanup } = run('howItWorks', ALL_OFF);
    const layout = document.querySelector<HTMLElement>('[data-how-layout]');
    const acts = document.querySelectorAll('[data-act]');
    const third = acts[2];
    const trigger = third ? byTrigger(triggers, third, 'onToggle') : undefined;

    trigger?.vars.onToggle?.({ isActive: false });
    expect(layout?.dataset.activeAct).toBe('0');

    trigger?.vars.onToggle?.({ isActive: true });
    expect(layout?.dataset.activeAct).toBe('2');
    expect(third).toHaveAttribute('data-active');
    expect(document.querySelector('[data-visual="2"]')).toHaveAttribute('data-active');
    expect(document.querySelector('[data-visual="0"]')).not.toHaveAttribute('data-active');

    if (typeof cleanup === 'function') cleanup();
    expect(layout?.dataset.activeAct).toBe('0');
    expect(third).not.toHaveAttribute('data-active');
  });

  it('os atos só ficam apagados depois que a seção entra em jogo, e sem transição nesse instante', () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    render(<HowItWorks />);
    const { cleanup } = run('howItWorks', DESKTOP_MOTION);
    const layout = document.querySelector<HTMLElement>('[data-how-layout]');
    expect(layout).toHaveAttribute('data-engaged');
    expect(layout).not.toHaveAttribute('data-settled');

    frames.shift()?.(0);
    expect(layout).not.toHaveAttribute('data-settled');
    frames.shift()?.(0);
    expect(layout).toHaveAttribute('data-settled');

    if (typeof cleanup === 'function') cleanup();
    expect(layout).not.toHaveAttribute('data-engaged');
    expect(layout).not.toHaveAttribute('data-settled');
  });
});

describe('adaptive', () => {
  it('cada etapa do ritmo acende quando a linha a alcança e o cleanup desfaz', () => {
    render(<FollowUp />);
    const { timelines, root, cleanup } = run('adaptive', MOBILE_MOTION);
    const trigger = timelines[0]?.scrollTrigger;
    const steps = document.querySelectorAll('[data-step]');
    expect(root).toHaveAttribute('data-motion-live');

    trigger?.vars.onRefresh?.();
    trigger?.vars.onUpdate?.({ progress: 1 });
    expect([...steps].every((step) => step.hasAttribute('data-reached'))).toBe(true);

    if (typeof cleanup === 'function') cleanup();
    expect(root).not.toHaveAttribute('data-motion-live');
    expect([...steps].some((step) => step.hasAttribute('data-reached'))).toBe(false);
  });
});

describe('rodapé', () => {
  it('rodapé: a assinatura em vidro entra uma vez, ao chegar na tela', () => {
    render(<Footer />);
    const { triggers, root, cleanup } = run('footer', MOBILE_MOTION);
    const word = document.querySelector('[data-footer-glass]');
    expect(root).toHaveAttribute('data-motion-live');
    expect(word).not.toHaveAttribute('data-in');

    const enter = triggers.find((trigger) => trigger.vars.trigger === word);
    expect(enter?.vars.once).toBe(true);
    enter?.vars.onEnter?.();
    expect(word).toHaveAttribute('data-in');

    cleanup?.();
    expect(root).not.toHaveAttribute('data-motion-live');
    expect(word).not.toHaveAttribute('data-in');
  });
});
