import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import {
  healthRecordPayloadSchema,
  PAIN_REGION_LABELS,
  painRegionSchema,
  type CheckInAnswers,
  type CheckInQuestion,
  type HealthRecordPayload,
} from '@movivo/shared';

import { HealthCipherService } from '../../core/database/health-cipher.service';
import { studentHealthRecords } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

export const MAX_PAIN_FOLLOW_UPS = 2;
export const STRONG_PAIN = 7;

export const PAIN_LEVEL_OPTIONS = {
  'Sem dor': 0,
  'Leve (1 a 3 de 10)': 2,
  'Moderada (4 a 6 de 10)': 5,
  'Forte (7 a 10 de 10)': 8,
} as const satisfies Record<string, number>;

export interface PainFollowUpRegion {
  region: string;
  phrase: string;
}

export const painLevelKey = (region: string) => `pain_level_${region.toLowerCase()}`;

const REGION_PHRASE: Readonly<Record<string, string>> = {
  NECK: 'no pescoço',
  SHOULDER: 'no ombro',
  ELBOW: 'no cotovelo',
  WRIST: 'no punho',
  LOWER_BACK: 'na lombar',
  UPPER_BACK: 'nas costas',
  HIP: 'no quadril',
  KNEE: 'no joelho',
  ANKLE_FOOT: 'no tornozelo ou no pé',
};

export function regionLabel(region: string): string {
  const parsed = painRegionSchema.safeParse(region);
  return parsed.success && parsed.data !== 'OTHER'
    ? PAIN_REGION_LABELS[parsed.data].toLowerCase()
    : 'região da dor';
}

export const regionPhrase = (region: string) => REGION_PHRASE[region] ?? 'na região da dor';

export function painLevelQuestion(region: PainFollowUpRegion): CheckInQuestion {
  return {
    key: painLevelKey(region.region),
    prompt: `Como ficou a dor ${region.phrase} durante e depois dos treinos desta semana?`,
    type: 'CHOICE',
    options: Object.keys(PAIN_LEVEL_OPTIONS),
    reason: 'Acompanha a dor registrada para dosar a carga e reintroduzir exercícios aos poucos.',
  };
}

export function painLevelOf(answers: CheckInAnswers, region: string): number | null {
  const answer = answers[painLevelKey(region)];
  return typeof answer === 'string' && answer in PAIN_LEVEL_OPTIONS
    ? PAIN_LEVEL_OPTIONS[answer as keyof typeof PAIN_LEVEL_OPTIONS]
    : null;
}

export function previousIntensity(payload: HealthRecordPayload): number | null {
  if (payload.followUp) return payload.followUp.intensity;
  const match = /^Dor (\d{1,2})\/10/.exec(payload.summary);
  return match ? Number(match[1]) : null;
}

export function trendOf(previous: number | null, current: number): string {
  if (previous === null || previous === current) return 'STABLE';
  return current < previous ? 'IMPROVING' : 'WORSENING';
}

export function followedUpPayload(
  payload: HealthRecordPayload,
  intensity: number,
  on: string,
): HealthRecordPayload {
  const trend = trendOf(previousIntensity(payload), intensity);
  const summary = payload.summary
    .replace(/^Dor \d{1,2}\/10/, `Dor ${intensity}/10`)
    .replace(/tendência [^;]+/, `tendência ${trend}`);
  return {
    ...payload,
    summary: summary.startsWith('Dor ') ? summary : `Dor ${intensity}/10; ${summary}`.slice(0, 500),
    followUp: { intensity, on },
  };
}

@Injectable()
export class PainFollowUp {
  constructor(private readonly cipher: HealthCipherService) {}

  async regions(tx: TenantTransaction, userId: string): Promise<PainFollowUpRegion[]> {
    const records = await this.painRecords(tx, userId);
    const regions = [
      ...new Set(records.flatMap(({ payload }) => (payload.region ? [payload.region] : []))),
    ];
    return regions
      .slice(0, MAX_PAIN_FOLLOW_UPS)
      .map((region) => ({ region, phrase: regionPhrase(region) }));
  }

  async apply(
    tx: TenantTransaction,
    userId: string,
    answers: CheckInAnswers,
    today: string,
  ): Promise<string[]> {
    const strong: string[] = [];
    for (const { id, payload } of await this.painRecords(tx, userId)) {
      if (!payload.region) continue;
      const intensity = painLevelOf(answers, payload.region);
      if (intensity === null) continue;
      await tx
        .update(studentHealthRecords)
        .set({
          payload: await this.cipher.encryptHealth(
            JSON.stringify(followedUpPayload(payload, intensity, today)),
          ),
        })
        .where(eq(studentHealthRecords.id, id));
      if (intensity >= STRONG_PAIN) strong.push(regionLabel(payload.region));
    }
    return [...new Set(strong)];
  }

  private async painRecords(tx: TenantTransaction, userId: string) {
    const rows = await tx
      .select({ id: studentHealthRecords.id, payload: studentHealthRecords.payload })
      .from(studentHealthRecords)
      .where(
        and(
          eq(studentHealthRecords.userId, userId),
          eq(studentHealthRecords.kind, 'PAIN'),
          eq(studentHealthRecords.status, 'ACTIVE'),
        ),
      );
    const records: { id: string; payload: HealthRecordPayload }[] = [];
    for (const row of rows) {
      const parsed = healthRecordPayloadSchema.safeParse(
        JSON.parse(await this.cipher.decryptHealth(row.payload)),
      );
      if (parsed.success) records.push({ id: row.id, payload: parsed.data });
    }
    return records;
  }
}
