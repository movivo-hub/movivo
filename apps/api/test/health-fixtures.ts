import { CONSENT_TEXTS } from '@movivo/shared';
import type postgres from 'postgres';

export async function seedHealthEligibility(admin: postgres.Sql, userId: string): Promise<void> {
  await admin`
    INSERT INTO consents (user_id, consent_type, version, accepted)
    VALUES (${userId}::uuid, 'HEALTH_DATA', ${CONSENT_TEXTS.HEALTH_DATA.version}, true)`;
}
