import type { FollowUpAnalysis, WeeklyReviewRecord } from '@movivo/shared';

import { localDate } from '../../core/time/student-clock';

export interface StoredReview {
  weekStart: string;
  status: string;
  record: WeeklyReviewRecord;
  createdAt: Date;
}

const brief = (analysis: FollowUpAnalysis | null | undefined) =>
  analysis
    ? {
        status: analysis.status,
        readings: analysis.findings.map((finding) => finding.statement),
        strengths: analysis.strengths,
        focus: analysis.focus,
      }
    : null;

export function reviewSlice(review: StoredReview, today: string, timezone: string | null) {
  const { record } = review;
  const reviewedToday = localDate(review.createdAt, timezone) === today;
  return {
    weekStart: review.weekStart,
    status: review.status,
    summary: record.summary,
    recovery: brief(record.analyses?.recovery),
    habits: brief(record.analyses?.habits),
    adjustments: record.interventions
      .filter((item) => item.executed && item.actionType.startsWith('ADJUST_'))
      .map(({ actionType, rationale }) => ({ actionType, rationale })),
    toTell: reviewedToday ? (record.toTell ?? []) : [],
  };
}
