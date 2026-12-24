import type { FollowUpJob } from '../jobs/follow-up.contract';
import type { FollowUpScope } from '../student-state/follow-up-start';

export function followUpScopeOf(job: FollowUpJob): FollowUpScope | null {
  switch (job.kind) {
    case 'DAY_SUMMARY':
      return 'DAILY';
    case 'CARE':
      return job.task === 'DIGEST_CLOSE' ? null : 'DAILY';
    case 'NUTRITION_FOLLOW_UP':
    case 'TRAINING_FOLLOW_UP':
      return 'WEEKLY';
    default:
      return null;
  }
}
