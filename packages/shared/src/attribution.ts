import { z } from 'zod';

export const UNKNOWN_SOURCE = 'desconhecida';

export const UNMAPPED_CHANNEL = 'nao_mapeado';

export const NOT_CAPTURED_LABEL = 'origem não capturada (cadastro anterior à Sprint 8)';

export const ATTRIBUTION_MAX_LENGTH = 120;

export const REFERRER_HOST_MAX_LENGTH = 253;

const ALLOWED = /^[a-z0-9._+-]+$/;

export function sanitizeAttributionValue(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase().slice(0, ATTRIBUTION_MAX_LENGTH);
  return value.length > 0 && ALLOWED.test(value) ? value : null;
}

export function toReferrerHost(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  let host: string;
  try {
    host = new URL(raw.slice(0, 2048)).hostname.toLowerCase();
  } catch {
    return null;
  }
  return host.length > 0 && host.length <= REFERRER_HOST_MAX_LENGTH && ALLOWED.test(host)
    ? host
    : null;
}

export const attributionInputSchema = z
  .object({
    utmSource: z.unknown().optional(),
    utmMedium: z.unknown().optional(),
    utmCampaign: z.unknown().optional(),
    utmContent: z.unknown().optional(),
    referrer: z.unknown().optional(),
    referralCode: z.unknown().optional(),
    couponCode: z.unknown().optional(),
  })
  .catch({});
export type AttributionInput = z.infer<typeof attributionInputSchema>;

export interface AttributionRecord {
  utmSource: string;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  referrerHost: string | null;
  referralCode: string | null;
  couponCode: string | null;
}

export function sanitizeReferralCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase().slice(0, 40);
  return /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(value) ? value : null;
}

export function sanitizeCouponCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toUpperCase().slice(0, 24);
  return /^[A-Z0-9]{4,24}$/.test(value) ? value : null;
}

export function normalizeAttribution(input: AttributionInput | undefined): AttributionRecord {
  return {
    utmSource: sanitizeAttributionValue(input?.utmSource) ?? UNKNOWN_SOURCE,
    utmMedium: sanitizeAttributionValue(input?.utmMedium),
    utmCampaign: sanitizeAttributionValue(input?.utmCampaign),
    utmContent: sanitizeAttributionValue(input?.utmContent),
    referrerHost: toReferrerHost(input?.referrer),
    referralCode: sanitizeReferralCode(input?.referralCode),
    couponCode: sanitizeCouponCode(input?.couponCode),
  };
}

const PAID_MEDIUMS = new Set(['cpc', 'ppc', 'paid', 'paid_social', 'ads', 'paidsocial']);

const CHANNEL_MAP: Record<string, string> = {
  'instagram:paid': 'meta_ads',
  'facebook:paid': 'meta_ads',
  'meta:paid': 'meta_ads',
  'ig:paid': 'meta_ads',
  'fb:paid': 'meta_ads',
  meta_ads: 'meta_ads',
  instagram: 'instagram',
  ig: 'instagram',
  'instagram.com': 'instagram',
  facebook: 'instagram',
  fb: 'instagram',
  tiktok: 'tiktok',
  'tiktok.com': 'tiktok',
  youtube: 'youtube',
  'youtube.com': 'youtube',
  whatsapp: 'whatsapp',
  google: 'organico',
  'google.com': 'organico',
  organico: 'organico',
  organic: 'organico',
  indicacao: 'indicacao',
  referral: 'indicacao',
  influenciador: 'influenciador',
  influencer: 'influenciador',
  [UNKNOWN_SOURCE]: UNKNOWN_SOURCE,
};

export const CANONICAL_CHANNELS = [...new Set(Object.values(CHANNEL_MAP))] as [string, ...string[]];

export interface CanonicalChannel {
  channel: string;
  mapped: boolean;
  raw: string;
}

export function canonicalChannel(
  source: string | null | undefined,
  medium: string | null | undefined,
): CanonicalChannel {
  const raw = [source, medium].filter(Boolean).join(' / ') || UNKNOWN_SOURCE;
  if (!source) return { channel: UNKNOWN_SOURCE, mapped: true, raw };

  const paidKey = medium && PAID_MEDIUMS.has(medium) ? `${source}:paid` : null;
  const channel = (paidKey ? CHANNEL_MAP[paidKey] : undefined) ?? CHANNEL_MAP[source];
  return channel
    ? { channel, mapped: true, raw }
    : { channel: UNMAPPED_CHANNEL, mapped: false, raw };
}

export function attributionLabel(channel: CanonicalChannel | null): string {
  if (!channel) return NOT_CAPTURED_LABEL;
  return channel.mapped ? channel.channel : `${UNMAPPED_CHANNEL} (${channel.raw})`;
}

export const CHANNEL_LABELS: Readonly<Record<string, string>> = {
  meta_ads: 'Anúncios no Instagram/Facebook',
  instagram: 'Instagram (orgânico)',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  whatsapp: 'WhatsApp',
  organico: 'Busca no Google (orgânico)',
  indicacao: 'Indicação',
  influenciador: 'Influenciadores',
  [UNKNOWN_SOURCE]: 'Origem desconhecida',
  [UNMAPPED_CHANNEL]: 'Origem não reconhecida',
};

export function channelLabel(channel: string): string {
  return CHANNEL_LABELS[channel] ?? channel.replace(/[_-]+/g, ' ');
}

export const CHANNEL_LINK_PRESETS: Readonly<
  Record<string, { label: string; source: string; medium: string }>
> = {
  meta_ads: {
    label: CHANNEL_LABELS.meta_ads ?? 'meta_ads',
    source: 'instagram',
    medium: 'paid_social',
  },
  instagram: {
    label: CHANNEL_LABELS.instagram ?? 'instagram',
    source: 'instagram',
    medium: 'social',
  },
  tiktok: { label: 'TikTok', source: 'tiktok', medium: 'social' },
  youtube: { label: 'YouTube', source: 'youtube', medium: 'video' },
  whatsapp: { label: 'WhatsApp', source: 'whatsapp', medium: 'mensagem' },
  influenciador: { label: 'Influenciadores', source: 'influenciador', medium: 'parceria' },
  indicacao: { label: 'Indicação', source: 'indicacao', medium: 'boca_a_boca' },
};
