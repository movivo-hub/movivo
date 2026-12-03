const KEY = 'movivo.first_touch';

export interface FirstTouch {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  referrer?: string;
  referralCode?: string;
  couponCode?: string;
}

const MAX_READ = 512;

function read(params: URLSearchParams, name: string): string | undefined {
  const value = params.get(name);
  return value ? value.slice(0, MAX_READ) : undefined;
}

export function captureFirstTouch(): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.sessionStorage.getItem(KEY)) return;
    const params = new URLSearchParams(window.location.search);
    const touch: FirstTouch = {
      utmSource: read(params, 'utm_source'),
      utmMedium: read(params, 'utm_medium'),
      utmCampaign: read(params, 'utm_campaign'),
      utmContent: read(params, 'utm_content'),
      referralCode: read(params, 'ref'),
      couponCode: read(params, 'cupom'),
      referrer:
        document.referrer && !document.referrer.startsWith(window.location.origin)
          ? document.referrer.slice(0, MAX_READ)
          : undefined,
    };
    window.sessionStorage.setItem(KEY, JSON.stringify(touch));
  } catch {}
}

export function getFirstTouch(): FirstTouch | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as FirstTouch) : undefined;
  } catch {
    return undefined;
  }
}
