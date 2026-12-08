import { and, asc, desc, eq, inArray, isNotNull, isNull, lte } from 'drizzle-orm';

import { CONSENT_TEXTS, type PhotoAngle } from '@movivo/shared';

import type { HealthCipherService } from '../../core/database/health-cipher.service';
import type { HealthConsentService } from '../../core/database/health-consent.service';
import {
  anamnesisSessionPhotos,
  consents,
  cycleReassessmentPhotos,
  cycleReassessments,
} from '../../core/database/schema';
import type { TenantDatabase } from '../../core/database/tenant-database.service';

export interface PhotoShot {
  takenOn: string;
  dataUri: string;
}

export interface PhotoPair {
  angle: PhotoAngle;
  before: PhotoShot;
  now: PhotoShot;
}

const ANGLES: readonly PhotoAngle[] = ['FRONT', 'BACK', 'LEFT', 'RIGHT'];
const DRAWABLE = { jpeg: 'image/jpeg', png: 'image/png' } as const;

interface PhotoRow {
  id: string;
  angle: string;
  format: string;
  on: Date | null;
}

const drawable = (row: PhotoRow) => row.format in DRAWABLE;
const day = (date: Date | null) => date?.toISOString().slice(0, 10) ?? '';

export async function loadPhotoPairs(
  deps: { db: TenantDatabase; cipher: HealthCipherService; healthConsent: HealthConsentService },
  userId: string,
  until: string,
): Promise<PhotoPair[]> {
  if (!(await deps.healthConsent.hasActiveForUser(userId))) return [];
  const loaded = await deps.db.runAsUser(userId, 'USER', async (tx) => {
    const [consent] = await tx
      .select({ id: consents.id })
      .from(consents)
      .where(
        and(
          eq(consents.userId, userId),
          eq(consents.consentType, 'BODY_PHOTOS'),
          eq(consents.version, CONSENT_TEXTS.BODY_PHOTOS.version),
          eq(consents.accepted, true),
          isNull(consents.revokedAt),
        ),
      )
      .limit(1);
    if (!consent) return null;
    const first: PhotoRow[] = await tx
      .select({
        id: anamnesisSessionPhotos.id,
        angle: anamnesisSessionPhotos.angle,
        format: anamnesisSessionPhotos.format,
        on: anamnesisSessionPhotos.createdAt,
      })
      .from(anamnesisSessionPhotos)
      .where(eq(anamnesisSessionPhotos.userId, userId))
      .orderBy(asc(anamnesisSessionPhotos.createdAt));
    const latest: PhotoRow[] = await tx
      .select({
        id: cycleReassessmentPhotos.id,
        angle: cycleReassessmentPhotos.angle,
        format: cycleReassessmentPhotos.format,
        on: cycleReassessments.submittedAt,
      })
      .from(cycleReassessmentPhotos)
      .innerJoin(
        cycleReassessments,
        eq(cycleReassessments.id, cycleReassessmentPhotos.reassessmentId),
      )
      .where(
        and(
          eq(cycleReassessmentPhotos.userId, userId),
          isNotNull(cycleReassessments.submittedAt),
          lte(cycleReassessments.submittedAt, new Date(`${until}T23:59:59Z`)),
        ),
      )
      .orderBy(desc(cycleReassessments.submittedAt));
    const chosen = ANGLES.flatMap((angle) => {
      const before = first.find((row) => row.angle === angle);
      const now = latest.find((row) => row.angle === angle);
      return before && now && drawable(before) && drawable(now) && day(now.on) > day(before.on)
        ? [{ angle, before, now }]
        : [];
    });
    if (chosen.length === 0) return null;
    const ids = (table: 'first' | 'latest') =>
      chosen.map((pair) => (table === 'first' ? pair.before.id : pair.now.id));
    const contents = new Map<string, Buffer>();
    for (const row of await tx
      .select({ id: anamnesisSessionPhotos.id, content: anamnesisSessionPhotos.content })
      .from(anamnesisSessionPhotos)
      .where(inArray(anamnesisSessionPhotos.id, ids('first'))))
      contents.set(row.id, row.content);
    for (const row of await tx
      .select({ id: cycleReassessmentPhotos.id, content: cycleReassessmentPhotos.content })
      .from(cycleReassessmentPhotos)
      .where(inArray(cycleReassessmentPhotos.id, ids('latest'))))
      contents.set(row.id, row.content);
    return { chosen, contents };
  });
  if (!loaded) return [];
  const shot = async (row: PhotoRow): Promise<PhotoShot | null> => {
    const content = loaded.contents.get(row.id);
    if (!content) return null;
    const base64 = await deps.cipher.decryptHealth(content);
    return {
      takenOn: day(row.on),
      dataUri: `data:${DRAWABLE[row.format as keyof typeof DRAWABLE]};base64,${base64}`,
    };
  };
  const pairs: PhotoPair[] = [];
  for (const { angle, before, now } of loaded.chosen) {
    const [a, b] = [await shot(before), await shot(now)];
    if (a && b) pairs.push({ angle, before: a, now: b });
  }
  return pairs;
}
