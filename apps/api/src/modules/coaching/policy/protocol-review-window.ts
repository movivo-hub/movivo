import type { CoachingAction } from '@movivo/shared';

import { isPlanSubstitution } from './autonomy-policy';

export const PROTOCOL_REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;

export const SUBSTITUTION_REVIEW_WINDOW_MS = 5 * 60 * 1000;

export function reviewWindowMs(action: CoachingAction): number {
  return isPlanSubstitution(action) ? SUBSTITUTION_REVIEW_WINDOW_MS : PROTOCOL_REVIEW_WINDOW_MS;
}
