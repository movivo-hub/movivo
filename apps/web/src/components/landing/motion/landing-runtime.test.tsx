import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as AnalyticsModule from '@/lib/landing/analytics';
import { getSelectedPlan, selectPlan } from '@/lib/landing/plan-selection';

import { FakeIntersectionObserver, mockMatchMedia } from '../../../../test/landing-fakes';

const { track, captureFirstTouch } = vi.hoisted(() => ({
  track: vi.fn(),
  captureFirstTouch: vi.fn(),
}));

vi.mock('@/lib/first-touch', () => ({ captureFirstTouch }));
vi.mock('@/lib/landing/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof AnalyticsModule>()),
  trackLandingEvent: track,
}));

import { LandingRuntime } from './landing-runtime';

function belowTheFold(selector: string) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { top: this.matches(selector) ? window.innerHeight * 2 : 0 } as DOMRect;
  });
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  track.mockClear();
  captureFirstTouch.mockClear();
  FakeIntersectionObserver.reset();
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LandingRuntime', () => {
  it('captura o primeiro toque e registra cada seção vista uma única vez', async () => {
    render(
      <div data-landing-root="">
        <section data-section-view="pricing" />
        <section data-section-view="nao-rastreada" />
        <LandingRuntime />
      </div>,
    );
    await flush();
    expect(captureFirstTouch).toHaveBeenCalled();

    const observer = FakeIntersectionObserver.instances[0];
    const [pricing, unknown] = document.querySelectorAll('[data-section-view]');
    act(() => {
      if (pricing) observer?.trigger(pricing, true);
      if (pricing) observer?.trigger(pricing, true);
      if (unknown) observer?.trigger(unknown, true);
    });
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('section_view_pricing');
  });

  it('âncora interna rola até a seção sem gravar #hash nem criar entrada de histórico', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');
    const pushState = vi.spyOn(window.history, 'pushState');
    render(
      <div data-landing-root="">
        <a href="#como-funciona">Conheça a MOVIVO</a>
        <section id="como-funciona" />
        <LandingRuntime />
      </div>,
    );
    await flush();

    await userEvent.setup().click(screen.getByRole('link', { name: 'Conheça a MOVIVO' }));
    const section = document.getElementById('como-funciona');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(section);
    expect(section).toHaveFocus();
    expect(window.location.hash).toBe('');
    expect(pushState).not.toHaveBeenCalled();
  });

  it('abre no topo; âncora vinda de fora leva à seção e sai da URL, sem perder o estado', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');
    const initialRestoration = window.history.scrollRestoration;
    window.history.replaceState({ __NA: true }, '', '/#planos');

    const first = render(
      <>
        <section id="planos" />
        <LandingRuntime />
      </>,
    );
    await flush();
    expect(window.location.pathname + window.location.hash).toBe('/');
    expect(window.history.state).toEqual({ __NA: true });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
    expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('planos'));
    expect(scrollTo).not.toHaveBeenCalled();
    expect(window.history.scrollRestoration).toBe('manual');
    first.unmount();
    expect(window.history.scrollRestoration).toBe(initialRestoration);

    render(<LandingRuntime />);
    await flush();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
    window.history.replaceState(null, '', '/');
  });

  it('esquece o plano escolhido quando a landing sai de cena (ida para a anamnese)', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const { unmount } = render(<LandingRuntime />);
    await flush();
    act(() => selectPlan('ANNUAL'));
    expect(getSelectedPlan()).toBe('ANNUAL');

    unmount();
    expect(getSelectedPlan()).toBeNull();
  });

  it('reveal só para título/foto abaixo da dobra, uma vez, quando entra na tela', async () => {
    mockMatchMedia((query) => query.includes('no-preference'));
    belowTheFold('[data-reveal-media]');
    render(
      <div data-landing-root="">
        <h2 data-reveal-lines="">acima da dobra</h2>
        <figure data-reveal-media="">abaixo da dobra</figure>
        <LandingRuntime />
      </div>,
    );
    const [above, below] = document.querySelectorAll<HTMLElement>(
      '[data-reveal-lines], [data-reveal-media]',
    );
    if (!above || !below) throw new Error('fixture');
    await flush();

    expect(above).not.toHaveAttribute('data-reveal-pending');
    expect(below).toHaveAttribute('data-reveal-pending');
    const observer = FakeIntersectionObserver.instances.find((item) => item.targets.has(below));
    act(() => observer?.trigger(below, true));
    expect(below).toHaveAttribute('data-revealed');
    expect(observer?.targets.has(below)).toBe(false);
  });

  it('com movimento reduzido, nenhum reveal é preparado', async () => {
    mockMatchMedia(() => false);
    belowTheFold('[data-reveal-media]');
    render(
      <div data-landing-root="">
        <figure data-reveal-media="">foto</figure>
        <LandingRuntime />
      </div>,
    );
    const figure = document.querySelector<HTMLElement>('[data-reveal-media]');
    await flush();
    expect(figure).not.toHaveAttribute('data-reveal-pending');
  });
});
