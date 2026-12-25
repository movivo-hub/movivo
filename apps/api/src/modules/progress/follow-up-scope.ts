import type { FollowUpJob } from '../jobs/follow-up.contract';
import type { ContactPreferences } from '../student-state/contact-preferences';
import type { FollowUpScope } from '../student-state/follow-up-start';

export function declinedByStudent(job: FollowUpJob, contact: ContactPreferences): boolean {
  switch (job.kind) {
    case 'NUTRITION_FOLLOW_UP':
      return !contact.nutrition;
    case 'DAY_SUMMARY':
      return !contact.nutrition || contact.fewerMessages;
    default:
      return false;
  }
}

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
