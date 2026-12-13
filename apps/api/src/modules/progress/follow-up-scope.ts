import type { FollowUpJob } from '../jobs/follow-up.contract';
import type { FollowUpScope } from '../student-state/follow-up-start';

export function followUpScopeOf(job: FollowUpJob): FollowUpScope | null {
  switch (job.kind) {
    case 'MEAL_REMINDER':
    case 'DAY_SUMMARY':
    case 'LOGGING_GAP':
      return 'DAILY';
    case 'CARE':
      return job.task === 'DIGEST_CLOSE' ? null : 'DAILY';
    case 'MISSED_SESSION':
      return 'MISSED_SESSION';
    case 'NUTRITION_FOLLOW_UP':
    case 'TRAINING_FOLLOW_UP':
      return 'WEEKLY';
    default:
      return null;
  }
}
