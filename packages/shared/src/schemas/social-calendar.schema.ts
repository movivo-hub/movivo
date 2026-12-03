import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';

export const networkKeySchema = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]{0,29}$/, { error: 'Rede inválida.' });

export const NETWORK_ICONS = [
  'INSTAGRAM',
  'TIKTOK',
  'YOUTUBE',
  'LINKEDIN',
  'X',
  'THREADS',
  'TELEGRAM',
  'FACEBOOK',
  'WHATSAPP',
  'PINTEREST',
  'SPOTIFY',
  'DISCORD',
  'TWITCH',
  'REDDIT',
  'BLUESKY',
  'SNAPCHAT',
  'MEDIUM',
  'GITHUB',
  'GENERIC',
] as const;
export type NetworkIcon = (typeof NETWORK_ICONS)[number];

export interface NetworkPreset {
  key: string;
  name: string;
  icon: NetworkIcon;
  captionLimit: number;
  profileUrl: ((handle: string) => string) | null;
}

export const DEFAULT_CAPTION_LIMIT = 2200;

export const SOCIAL_NETWORK_PRESETS: readonly NetworkPreset[] = [
  {
    key: 'INSTAGRAM',
    name: 'Instagram',
    icon: 'INSTAGRAM',
    captionLimit: 2200,
    profileUrl: (h) => `https://instagram.com/${h}`,
  },
  {
    key: 'TIKTOK',
    name: 'TikTok',
    icon: 'TIKTOK',
    captionLimit: 4000,
    profileUrl: (h) => `https://tiktok.com/@${h}`,
  },
  {
    key: 'YOUTUBE',
    name: 'YouTube',
    icon: 'YOUTUBE',
    captionLimit: 5000,
    profileUrl: (h) => `https://youtube.com/@${h}`,
  },
  {
    key: 'LINKEDIN',
    name: 'LinkedIn',
    icon: 'LINKEDIN',
    captionLimit: 3000,
    profileUrl: (h) => `https://linkedin.com/company/${h}`,
  },
  {
    key: 'X',
    name: 'X (Twitter)',
    icon: 'X',
    captionLimit: 280,
    profileUrl: (h) => `https://x.com/${h}`,
  },
  {
    key: 'THREADS',
    name: 'Threads',
    icon: 'THREADS',
    captionLimit: 500,
    profileUrl: (h) => `https://threads.net/@${h}`,
  },
  {
    key: 'TELEGRAM',
    name: 'Telegram',
    icon: 'TELEGRAM',
    captionLimit: 4096,
    profileUrl: (h) => `https://t.me/${h}`,
  },
  {
    key: 'FACEBOOK',
    name: 'Facebook',
    icon: 'FACEBOOK',
    captionLimit: 63206,
    profileUrl: (h) => `https://facebook.com/${h}`,
  },
  {
    key: 'WHATSAPP',
    name: 'Canal do WhatsApp',
    icon: 'WHATSAPP',
    captionLimit: 4096,
    profileUrl: null,
  },
  {
    key: 'PINTEREST',
    name: 'Pinterest',
    icon: 'PINTEREST',
    captionLimit: 500,
    profileUrl: (h) => `https://pinterest.com/${h}`,
  },
  {
    key: 'SPOTIFY',
    name: 'Spotify (podcast)',
    icon: 'SPOTIFY',
    captionLimit: 4000,
    profileUrl: null,
  },
  { key: 'DISCORD', name: 'Discord', icon: 'DISCORD', captionLimit: 2000, profileUrl: null },
  {
    key: 'TWITCH',
    name: 'Twitch',
    icon: 'TWITCH',
    captionLimit: 500,
    profileUrl: (h) => `https://twitch.tv/${h}`,
  },
  {
    key: 'REDDIT',
    name: 'Reddit',
    icon: 'REDDIT',
    captionLimit: 40000,
    profileUrl: (h) => `https://reddit.com/user/${h}`,
  },
  {
    key: 'BLUESKY',
    name: 'Bluesky',
    icon: 'BLUESKY',
    captionLimit: 300,
    profileUrl: (h) => `https://bsky.app/profile/${h}`,
  },
  {
    key: 'SNAPCHAT',
    name: 'Snapchat',
    icon: 'SNAPCHAT',
    captionLimit: 250,
    profileUrl: (h) => `https://snapchat.com/add/${h}`,
  },
  {
    key: 'MEDIUM',
    name: 'Medium',
    icon: 'MEDIUM',
    captionLimit: 100000,
    profileUrl: (h) => `https://medium.com/@${h}`,
  },
  {
    key: 'GITHUB',
    name: 'GitHub',
    icon: 'GITHUB',
    captionLimit: 10000,
    profileUrl: (h) => `https://github.com/${h}`,
  },
];

export function networkProfileUrl(profile: {
  icon: string;
  handle: string | null;
  url: string | null;
}): string | null {
  if (profile.url) return profile.url;
  if (!profile.handle) return null;
  const preset = SOCIAL_NETWORK_PRESETS.find((item) => item.icon === profile.icon);
  return preset?.profileUrl ? preset.profileUrl(profile.handle) : null;
}

export const POST_FORMATS = [
  'FEED',
  'CARROSSEL',
  'VIDEO_CURTO',
  'STORIES',
  'VIDEO_LONGO',
  'ARTIGO',
  'THREAD',
  'LIVE',
  'OUTRO',
] as const;
export type PostFormat = (typeof POST_FORMATS)[number];

export const POST_FORMAT_LABELS: Record<PostFormat, string> = {
  FEED: 'Post com imagem',
  CARROSSEL: 'Carrossel',
  VIDEO_CURTO: 'Vídeo curto (Reels, Shorts, TikTok)',
  STORIES: 'Stories',
  VIDEO_LONGO: 'Vídeo longo',
  ARTIGO: 'Artigo ou texto longo',
  THREAD: 'Sequência de posts (fio)',
  LIVE: 'Ao vivo',
  OUTRO: 'Outro',
};

export const POST_STATUSES = ['IDEA', 'DRAFT', 'READY', 'PUBLISHED', 'CANCELED'] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

export const POST_STATUS_LABELS: Record<PostStatus, string> = {
  IDEA: 'Ideia',
  DRAFT: 'Em produção',
  READY: 'Pronto para publicar',
  PUBLISHED: 'Publicado',
  CANCELED: 'Cancelado',
};

export const CONTENT_PILLARS = [
  'EDUCACAO',
  'PRODUTO',
  'BASTIDORES',
  'PROVA_SOCIAL',
  'ENGAJAMENTO',
  'INSTITUCIONAL',
  'TECNOLOGIA',
] as const;
export type ContentPillar = (typeof CONTENT_PILLARS)[number];

export const CONTENT_PILLAR_LABELS: Record<ContentPillar, string> = {
  EDUCACAO: 'Educação: treino, nutrição e hábitos',
  PRODUTO: 'Produto: como a MOVIVO funciona',
  BASTIDORES: 'Bastidores e equipe',
  PROVA_SOCIAL: 'Resultados e depoimentos',
  ENGAJAMENTO: 'Engajamento e comunidade',
  INSTITUCIONAL: 'Institucional e marca',
  TECNOLOGIA: 'Tecnologia e IA',
};

export const MAX_SOCIAL_MEDIA_BYTES = 25 * 1024 * 1024;
export const SOCIAL_MEDIA_EXTENSIONS = [
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'mp4',
  'mov',
  'webm',
  'pdf',
] as const;

const isoDate = z.iso.date();
const month = z.string().regex(/^\d{4}-\d{2}$/);

export const socialPostSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  networks: z.array(z.string()),
  format: z.enum(POST_FORMATS),
  status: z.enum(POST_STATUSES),
  pillar: z.enum(CONTENT_PILLARS).nullable(),
  scheduledAt: z.string().nullable(),
  caption: z.string(),
  hashtags: z.string(),
  notes: z.string(),
  assigneeId: z.uuid().nullable(),
  assigneeName: z.string().nullable(),
  publishedLinks: z.record(z.string(), z.string()),
  publishedAt: z.string().nullable(),
  mediaIds: z.array(z.uuid()),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SocialPost = z.infer<typeof socialPostSchema>;

export const socialMetricSchema = z.object({
  network: z.string(),
  month,
  followers: z.number().int().nullable(),
  reach: z.number().int().nullable(),
  engagement: z.number().int().nullable(),
});
export type SocialMetric = z.infer<typeof socialMetricSchema>;

export const brandProfileSchema = z.object({
  network: z.string(),
  name: z.string(),
  icon: z.enum(NETWORK_ICONS).catch('GENERIC'),
  captionLimit: z.number().int(),
  handle: z.string().nullable(),
  url: z.string().nullable(),
  notes: z.string().nullable(),
  position: z.number().int(),
  archived: z.boolean(),
});
export type BrandProfile = z.infer<typeof brandProfileSchema>;

export const socialMediaAssetSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  uploadedByName: z.string().nullable(),
  createdAt: z.string(),
  usedInPosts: z.number().int(),
});
export type SocialMediaAsset = z.infer<typeof socialMediaAssetSchema>;

export const socialCalendarSchema = z.object({
  today: isoDate,
  posts: z.array(socialPostSchema),
  profiles: z.array(brandProfileSchema),
  metrics: z.array(socialMetricSchema),
  media: z.array(socialMediaAssetSchema),
  team: z.array(z.object({ id: z.uuid(), name: z.string() })),
  aiAvailable: z.boolean(),
});
export type SocialCalendar = z.infer<typeof socialCalendarSchema>;

export const socialCalendarResponseSchema = z.object({
  data: socialCalendarSchema,
  meta: controlCenterMetaSchema,
});
export type SocialCalendarResponse = z.infer<typeof socialCalendarResponseSchema>;

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value ?? '');

export const socialPostInputSchema = z
  .object({
    title: z.string().trim().min(1, { error: 'Dê um título ao post.' }).max(200),
    networks: z.array(networkKeySchema).max(30).default([]),
    format: z.enum(POST_FORMATS).default('FEED'),
    status: z.enum(POST_STATUSES).default('DRAFT'),
    pillar: z.enum(CONTENT_PILLARS).nullish(),
    scheduledAt: z.iso.datetime({ offset: true }).nullish(),
    caption: text(10000),
    hashtags: text(1000),
    notes: text(2000),
    assigneeId: z.uuid().nullish(),
    publishedLinks: z
      .record(networkKeySchema, z.url({ error: 'Link inválido.' }).max(500))
      .default({}),
    mediaIds: z.array(z.uuid()).max(20).default([]),
  })
  .refine((input) => input.status === 'IDEA' || input.networks.length > 0, {
    error: 'Escolha pelo menos uma rede.',
    path: ['networks'],
  })
  .refine((input) => !['READY', 'PUBLISHED'].includes(input.status) || Boolean(input.scheduledAt), {
    error: 'Informe a data da publicação.',
    path: ['scheduledAt'],
  });
export type SocialPostInput = z.input<typeof socialPostInputSchema>;

export const brandProfileInputSchema = z.object({
  name: z.string().trim().min(1, { error: 'Dê um nome à rede.' }).max(60),
  icon: z.enum(NETWORK_ICONS).default('GENERIC'),
  captionLimit: z.number().int().min(1).max(100000).default(DEFAULT_CAPTION_LIMIT),
  handle: text(100),
  url: z
    .union([z.literal(''), z.url({ error: 'Link inválido.' }).max(300)])
    .nullish()
    .transform((value) => value ?? ''),
  notes: text(1000),
});
export type BrandProfileInput = z.input<typeof brandProfileInputSchema>;

export const socialMetricInputSchema = z.object({
  network: networkKeySchema,
  month,
  followers: z.number().int().min(0).max(1_000_000_000).nullish(),
  reach: z.number().int().min(0).max(10_000_000_000).nullish(),
  engagement: z.number().int().min(0).max(10_000_000_000).nullish(),
});
export type SocialMetricInput = z.input<typeof socialMetricInputSchema>;

export const socialAiSuggestInputSchema = z.object({
  kind: z.enum(['CAPTION', 'IDEAS']),
  networks: z.array(networkKeySchema).max(30).default([]),
  format: z.enum(POST_FORMATS).nullish(),
  pillar: z.enum(CONTENT_PILLARS).nullish(),
  topic: text(1000),
  caption: text(5000),
});
export type SocialAiSuggestInput = z.input<typeof socialAiSuggestInputSchema>;

export const socialAiSuggestionSchema = z.object({
  caption: z.string().default(''),
  hashtags: z.array(z.string()).default([]),
  ideas: z
    .array(
      z.object({
        title: z.string(),
        angle: z.string().default(''),
        format: z.enum(POST_FORMATS).catch('FEED'),
        pillar: z.enum(CONTENT_PILLARS).catch('EDUCACAO'),
      }),
    )
    .default([]),
});
export type SocialAiSuggestion = z.infer<typeof socialAiSuggestionSchema>;

export const socialAiSuggestResponseSchema = z.object({
  data: socialAiSuggestionSchema,
  meta: controlCenterMetaSchema,
});

export const socialWriteResponseSchema = z.object({
  data: z.object({}).loose(),
  meta: controlCenterMetaSchema,
});

export const socialPostStatusInputSchema = z.object({
  status: z.enum(POST_STATUSES),
  publishedLinks: z.record(networkKeySchema, z.url({ error: 'Link inválido.' }).max(500)).nullish(),
});
export type SocialPostStatusInput = z.input<typeof socialPostStatusInputSchema>;
