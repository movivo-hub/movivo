const POSTHOG_PLACEHOLDER = 'phc_placeholder_project_api_key';

function optional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
}

function resolvePostHogKey(): string | undefined {
  const key = optional(process.env.NEXT_PUBLIC_POSTHOG_KEY);
  if (key === undefined || key === POSTHOG_PLACEHOLDER) return undefined;
  return key.startsWith('phc_') ? key : undefined;
}

export const publicEnv = {
  appEnv: optional(process.env.NEXT_PUBLIC_APP_ENV) ?? 'local',
  siteUrl: optional(process.env.NEXT_PUBLIC_SITE_URL) ?? 'http://localhost:3000',
  apiUrl: optional(process.env.NEXT_PUBLIC_API_URL) ?? 'http://localhost:3001/api/v1',
  adminUrl: optional(process.env.NEXT_PUBLIC_ADMIN_URL),
  posthog: {
    key: resolvePostHogKey(),
    host: optional(process.env.NEXT_PUBLIC_POSTHOG_HOST) ?? 'https://us.i.posthog.com',
  },
} as const;

export const secureCookies =
  publicEnv.appEnv === 'production' ||
  (process.env.NODE_ENV === 'production' && !publicEnv.siteUrl.startsWith('http://'));

export const isAnalyticsEnabled = publicEnv.posthog.key !== undefined;
