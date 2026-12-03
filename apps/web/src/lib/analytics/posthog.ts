import type { PostHog } from 'posthog-js';

import { sanitizeAnalyticsProperties } from '@/lib/analytics-privacy';
import { CONSENT_EVENT, hasAnalyticsConsent, type CookieConsent } from '@/lib/consent';
import { publicEnv } from '@/lib/env';

let client: Promise<PostHog | null> | null = null;
let listening = false;

function init(): Promise<PostHog | null> {
  const key = publicEnv.posthog.key;
  if (!key || !hasAnalyticsConsent()) return Promise.resolve(null);
  client ??= import('posthog-js')
    .then(({ default: posthog }) => {
      posthog.init(key, {
        api_host: publicEnv.posthog.host,
        defaults: '2026-06-25',
        person_profiles: 'identified_only',
        capture_pageview: 'history_change',
        capture_pageleave: 'if_capture_pageview',
        disable_session_recording: true,
        autocapture: false,
        before_send: (event) =>
          event
            ? { ...event, properties: sanitizeAnalyticsProperties(event.properties ?? {}) }
            : event,
        on_request_error: () => undefined,
      });
      posthog.opt_in_capturing();
      return posthog;
    })
    .catch(() => null);
  return client;
}

export function startAnalytics(): void {
  if (typeof window === 'undefined') return;
  void init();
  if (listening) return;
  listening = true;
  window.addEventListener(CONSENT_EVENT, (event) => {
    const consent = (event as CustomEvent<CookieConsent>).detail;
    if (consent?.analytics) {
      void init().then((posthog) => posthog?.opt_in_capturing());
      return;
    }
    void client?.then((posthog) => {
      posthog?.opt_out_capturing();
      posthog?.reset();
    });
  });
}

export function captureEvent(name: string, properties?: Record<string, unknown>): void {
  if (!publicEnv.posthog.key || !hasAnalyticsConsent()) return;
  void init()
    .then((posthog) => posthog?.capture(name, properties))
    .catch(() => undefined);
}
