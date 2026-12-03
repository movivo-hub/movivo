import {
  photoAssessmentPhysiqueAuditSchema,
  type PhotoAssessmentAudit,
  type PhotoAssessmentPhysiqueAudit,
  type StudentPhotoAssessments,
} from '@movivo/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';

import { bodyAssessments, consents } from '../../core/database/schema';
import type { TenantDatabase, TenantRole } from '../../core/database/tenant-database.service';

export interface PhotoAssessmentRow {
  id: string;
  assessedOn: string;
  photoIds: unknown;
  result: unknown;
}

const EMPTY: StudentPhotoAssessments = { latest: null, previous: null };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function texts(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : [];
}

function fatRange(value: unknown): PhotoAssessmentAudit['bodyFatRange'] {
  const range = record(value);
  const { min, max } = range;
  if (typeof min !== 'number' || typeof max !== 'number') return null;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return null;
  return { min, max };
}

function physique(value: unknown): PhotoAssessmentPhysiqueAudit | null {
  if (value == null) return null;
  const parsed = photoAssessmentPhysiqueAuditSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function toPhotoAssessmentAudit(row: PhotoAssessmentRow): PhotoAssessmentAudit {
  const result = record(row.result);
  const comparison = record(result.comparison);
  return {
    id: row.id,
    assessedOn: row.assessedOn,
    photoCount: Array.isArray(row.photoIds) ? row.photoIds.length : 0,
    confidence: result.confidence === 'MEDIUM' ? 'MEDIUM' : 'LOW',
    bodyFatRange: fatRange(result.bodyFatRange),
    comparisonSummary:
      typeof comparison.summary === 'string' && comparison.summary.trim() !== ''
        ? comparison.summary
        : null,
    observationsForProfessional: texts(result.observationsForProfessional),
    limitations: texts(result.limitations),
    physique: physique(result.physique),
  };
}

export function toStudentPhotoAssessments(
  rows: readonly PhotoAssessmentRow[],
): StudentPhotoAssessments {
  const [latest, previous] = rows;
  return {
    latest: latest ? toPhotoAssessmentAudit(latest) : null,
    previous: previous ? toPhotoAssessmentAudit(previous) : null,
  };
}

export async function readStudentPhotoAssessments(
  db: TenantDatabase,
  actor: { userId: string; role: TenantRole },
  studentId: string,
): Promise<StudentPhotoAssessments> {
  const [consent] = await db.runAsSystem((tx) =>
    tx
      .select({ id: consents.id })
      .from(consents)
      .where(
        and(
          eq(consents.userId, studentId),
          eq(consents.consentType, 'BODY_PHOTOS'),
          eq(consents.accepted, true),
          isNull(consents.revokedAt),
        ),
      )
      .limit(1),
  );
  if (!consent) return EMPTY;

  const rows = await db.runAsUser(actor.userId, actor.role, (tx) =>
    tx
      .select({
        id: bodyAssessments.id,
        assessedOn: bodyAssessments.assessedOn,
        photoIds: bodyAssessments.photoIds,
        result: bodyAssessments.result,
      })
      .from(bodyAssessments)
      .where(eq(bodyAssessments.userId, studentId))
      .orderBy(desc(bodyAssessments.assessedOn), desc(bodyAssessments.createdAt))
      .limit(2),
  );
  return toStudentPhotoAssessments(rows);
}
