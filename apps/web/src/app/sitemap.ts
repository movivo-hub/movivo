import type { MetadataRoute } from 'next';

import { publicEnv } from '@/lib/env';
import { LEGAL_LINKS } from '@/lib/landing/site';
import { LEGAL_RELEASE } from '@/lib/legal-release';

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = new URL(publicEnv.siteUrl).origin;
  const legalPaths = LEGAL_RELEASE.checkoutApproved
    ? [LEGAL_LINKS.terms, LEGAL_LINKS.privacy].filter((path): path is string => path !== null)
    : [];

  return [
    { url: `${origin}/`, changeFrequency: 'weekly', priority: 1 },
    ...legalPaths.map((path) => ({
      url: `${origin}${path}`,
      changeFrequency: 'yearly' as const,
      priority: 0.3,
    })),
  ];
}
