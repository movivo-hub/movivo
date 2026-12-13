import type { MealSlot } from '@movivo/shared';

export type FollowUpJob =
  | { kind: 'PAIN' | 'WORKOUT_FEEDBACK'; userId: string; executionId: string }
  | { kind: 'MEAL_REMINDER'; userId: string; slot: MealSlot; postponed?: boolean }
  | { kind: 'DEFERRED_MESSAGE'; userId: string; messages: string[]; dedupeId: string }
  | { kind: 'DAY_SUMMARY' | 'LOGGING_GAP'; userId: string }
  | {
      kind: 'SPECIALIST_DAILY';
      userId: string;
      source?: 'CHECK_IN' | 'CHAT' | 'NIGHTLY';
      replyAlways?: boolean;
    }
  | { kind: 'MEAL_SCAN' }
  | {
      kind: 'MISSED_SESSION' | 'MEMORY_CURATE' | 'NUTRITION_FOLLOW_UP' | 'TRAINING_FOLLOW_UP';
      userId: string;
    }
  | { kind: 'CARE'; userId: string; task: 'DAILY' | 'NIGHTLY' | 'DIGEST_CLOSE' }
  | { kind: 'CARE_SCAN' }
  | { kind: 'QUALITY_REVIEW'; userId: string; dedupeId: string; flow: string; text: string }
  | { kind: 'SCAN'; force?: boolean; scriptId?: string; userIds?: string[] };

export const MEMORY_CURATE_WINDOW_MS = 10 * 60_000;
