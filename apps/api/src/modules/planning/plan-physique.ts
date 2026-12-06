import type { PlanPhysique } from '@movivo/shared';

import {
  toPhotoAssessmentAudit,
  type PhotoAssessmentRow,
} from '../admin/student-photo-assessment.reader';

export function planPhysiqueOf(rows: readonly PhotoAssessmentRow[]): PlanPhysique | null {
  const [latestRow, previousRow] = rows;
  if (!latestRow) return null;
  const latest = toPhotoAssessmentAudit(latestRow);
  const previous = previousRow ? toPhotoAssessmentAudit(previousRow) : null;
  const physique = latest.physique;
  return {
    assessedOn: latest.assessedOn,
    confidence: latest.confidence,
    bodyFatRange: latest.bodyFatRange,
    previous: previous
      ? { assessedOn: previous.assessedOn, bodyFatRange: previous.bodyFatRange }
      : null,
    muscleGroups: (physique?.muscleGroups ?? []).map(({ region, status, note }) => ({
      region,
      status,
      note,
    })),
    notablePosture: (physique?.posture ?? [])
      .filter((item) => item.degree === 'NOTABLE')
      .map(({ region, finding }) => ({ region, finding })),
    symmetry: physique?.symmetry ?? null,
    strengths: physique?.strengths ?? [],
  };
}
