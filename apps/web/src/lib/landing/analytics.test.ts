import { beforeEach, describe, expect, it, vi } from 'vitest';

const { capture, init, optIn, env } = vi.hoisted(() => ({
  capture: vi.fn(),
  init: vi.fn(),
  optIn: vi.fn(),
  env: { key: 'phc_teste' as string | undefined },
}));

vi.mock('@/lib/env', () => ({
  publicEnv: {
    get posthog() {
      return { key: env.key, host: 'https://us.i.posthog.com' };
    },
  },
}));
vi.mock('posthog-js', () => ({
  default: { capture, init, opt_in_capturing: optIn, opt_out_capturing: vi.fn(), reset: vi.fn() },
}));

import { saveConsent } from '@/lib/consent';

import { LANDING_EVENTS, planSelectEvent, sectionViewEvent, trackLandingEvent } from './analytics';

beforeEach(() => {
  capture.mockClear();
  env.key = 'phc_teste';
  window.localStorage.clear();
});

describe('analytics da landing', () => {
  it('mantém os identificadores de evento do briefing', () => {
    expect(LANDING_EVENTS.heroStartTrial).toBe('hero_start_trial');
    expect(planSelectEvent('SEMIANNUAL')).toBe('pricing_select_semiannual');
    expect(sectionViewEvent('nutrition')).toBe('section_view_nutrition');
  });

  it('com consentimento de análise, envia o evento com o plano', async () => {
    saveConsent(true);
    trackLandingEvent('pricing_start_trial', { plan: 'ANNUAL' });
    await vi.waitFor(() =>
      expect(capture).toHaveBeenCalledWith('pricing_start_trial', { plan: 'ANNUAL' }),
    );
  });

  it('sem decisão sobre cookies não envia nada', async () => {
    trackLandingEvent('hero_start_trial');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(capture).not.toHaveBeenCalled();
  });

  it('cookies de análise recusados: não envia', async () => {
    saveConsent(false);
    trackLandingEvent('hero_start_trial');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(capture).not.toHaveBeenCalled();
  });

  it('sem chave do PostHog não envia nem com consentimento', async () => {
    env.key = undefined;
    saveConsent(true);
    trackLandingEvent('hero_start_trial');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(capture).not.toHaveBeenCalled();
  });
});
