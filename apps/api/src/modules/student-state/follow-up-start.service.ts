import { Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';

import {
  nutritionPlans,
  studentPreferences,
  trainingPlans,
  users,
} from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import {
  declaredStartOf,
  followUpAllowed,
  localDateOf,
  protocolDeliveredAt,
  TRAINING_START_PREFERENCE,
  trainingStartsOn,
  type FollowUpFacts,
  type FollowUpScope,
} from './follow-up-start';

const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

@Injectable()
export class FollowUpStartService {
  constructor(private readonly db: TenantDatabase) {}

  async allows(userId: string, scope: FollowUpScope, now: Date = new Date()): Promise<boolean> {
    const { facts, timezone } = await this.facts(userId);
    return followUpAllowed(facts, scope, localDateOf(now, timezone));
  }

  async trainingStartsOn(userId: string): Promise<string | null> {
    return trainingStartsOn((await this.facts(userId)).facts);
  }

  private facts(userId: string): Promise<{ facts: FollowUpFacts; timezone: string }> {
    return this.db.runAsSystem(async (tx) => {
      const [user] = await tx
        .select({ timezone: users.timezone })
        .from(users)
        .where(eq(users.id, userId));
      const training = await tx
        .select({ publishedAt: trainingPlans.publishedAt })
        .from(trainingPlans)
        .where(eq(trainingPlans.userId, userId));
      const nutrition = await tx
        .select({ publishedAt: nutritionPlans.publishedAt })
        .from(nutritionPlans)
        .where(eq(nutritionPlans.userId, userId));
      const [declared] = await tx
        .select({ value: studentPreferences.value })
        .from(studentPreferences)
        .where(
          and(
            eq(studentPreferences.userId, userId),
            eq(studentPreferences.domain, TRAINING_START_PREFERENCE.domain),
            eq(studentPreferences.key, TRAINING_START_PREFERENCE.key),
            isNull(studentPreferences.supersededAt),
          ),
        );
      const timezone = user?.timezone ?? DEFAULT_TIMEZONE;
      const delivered = protocolDeliveredAt([
        ...training.map((row) => ({ domain: 'TRAINING' as const, publishedAt: row.publishedAt })),
        ...nutrition.map((row) => ({ domain: 'NUTRITION' as const, publishedAt: row.publishedAt })),
      ]);
      return {
        timezone,
        facts: {
          deliveredOn: delivered ? localDateOf(delivered, timezone) : null,
          declaredStart: declaredStartOf(declared?.value),
        },
      };
    });
  }
}
