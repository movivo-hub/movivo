import { startAnalytics } from '@/lib/analytics/posthog';
import { publicEnv } from '@/lib/env';

if (publicEnv.posthog.key === undefined) {
  if (process.env.NODE_ENV !== 'production') {
    console.warn(
      '[analytics] NEXT_PUBLIC_POSTHOG_KEY ausente ou placeholder — PostHog desativado.',
    );
  }
} else {
  startAnalytics();
}
