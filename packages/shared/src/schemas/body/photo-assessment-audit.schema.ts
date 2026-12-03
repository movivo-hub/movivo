import { z } from 'zod';

import {
  photoAngleSchema,
  physiqueMuscleRegionSchema,
  physiqueMuscleStatusSchema,
  postureRegionSchema,
} from './body.schema';

export const photoAssessmentPostureDegreeSchema = z.enum(['NONE_VISIBLE', 'MILD', 'NOTABLE']);
export type PhotoAssessmentPostureDegree = z.infer<typeof photoAssessmentPostureDegreeSchema>;

export const photoAssessmentPhysiqueAuditSchema = z.object({
  muscleGroups: z.array(
    z.object({
      region: physiqueMuscleRegionSchema,
      status: physiqueMuscleStatusSchema,
      note: z.string(),
    }),
  ),
  posture: z.array(
    z.object({
      region: postureRegionSchema,
      finding: z.string(),
      degree: photoAssessmentPostureDegreeSchema,
      seenIn: z.array(photoAngleSchema),
    }),
  ),
  symmetry: z.string().nullable(),
  strengths: z.array(z.string()),
  attentionPoints: z.array(z.string()),
});
export type PhotoAssessmentPhysiqueAudit = z.infer<typeof photoAssessmentPhysiqueAuditSchema>;

export const photoAssessmentAuditSchema = z.object({
  id: z.uuid(),
  assessedOn: z.iso.date(),
  photoCount: z.number().int().nonnegative(),
  confidence: z.enum(['LOW', 'MEDIUM']),
  bodyFatRange: z.object({ min: z.number(), max: z.number() }).nullable(),
  comparisonSummary: z.string().nullable(),
  observationsForProfessional: z.array(z.string()),
  limitations: z.array(z.string()),
  physique: photoAssessmentPhysiqueAuditSchema.nullable(),
});
export type PhotoAssessmentAudit = z.infer<typeof photoAssessmentAuditSchema>;

export const studentPhotoAssessmentsSchema = z.object({
  latest: photoAssessmentAuditSchema.nullable(),
  previous: photoAssessmentAuditSchema.nullable(),
});
export type StudentPhotoAssessments = z.infer<typeof studentPhotoAssessmentsSchema>;
