export const CONSENT_VERSION = '2026-11-29';
const KEY = 'movivo.cookie_consent';
export const CONSENT_EVENT = 'movivo:consent-changed';
export const OPEN_PREFERENCES_EVENT = 'movivo:open-cookie-preferences';

export interface CookieConsent {
  version: string;
  analytics: boolean;
  decidedAt: string;
}

export function readConsent(): CookieConsent | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CookieConsent>;
    if (value.version !== CONSENT_VERSION || typeof value.analytics !== 'boolean') return null;
    return {
      version: value.version,
      analytics: value.analytics,
      decidedAt: String(value.decidedAt ?? ''),
    };
  } catch {
    return null;
  }
}

export function saveConsent(analytics: boolean): CookieConsent {
  const consent: CookieConsent = {
    version: CONSENT_VERSION,
    analytics,
    decidedAt: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(consent));
  } catch {}
  window.dispatchEvent(new CustomEvent<CookieConsent>(CONSENT_EVENT, { detail: consent }));
  return consent;
}

export function hasAnalyticsConsent(): boolean {
  return readConsent()?.analytics === true;
}

export function openCookiePreferences(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT));
}
