import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';

import type {
  HealthRecordKind,
  HealthRecordPayload,
  OnboardingBodyStep,
  OnboardingGoalsStep,
  OnboardingModalitiesStep,
  OnboardingNutritionStep,
  OnboardingPainStep,
  OnboardingParqStep,
  OnboardingPreferencesStep,
  OnboardingRoutineStep,
  OnboardingStep1,
  PainRegion,
  StudentConstraint,
} from '@movivo/shared';

import { HealthCipherService } from '../../core/database/health-cipher.service';
import {
  bodyMeasurements,
  studentConstraints,
  studentGoals,
  studentHealthRecords,
  studentPreferences,
  studentProfiles,
} from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { allergySummary } from './food-allergy.service';

export interface OnboardingAnswers {
  registration: OnboardingStep1;
  goals: OnboardingGoalsStep;
  modalities: OnboardingModalitiesStep;
  routine: OnboardingRoutineStep;
  preferences: OnboardingPreferencesStep;
  pain: OnboardingPainStep;
  parq: OnboardingParqStep;
  nutrition: OnboardingNutritionStep;
  body: OnboardingBodyStep | null;
}

const noteLabel = (note: string) => note.slice(0, note.indexOf(':')).trim();

export function repairedNotes(
  existing: readonly string[],
  fromAnswers: readonly string[],
): string[] | null {
  const pieces = existing.flatMap((summary) => summary.split(' | ')).filter(Boolean);
  const answered = new Set(fromAnswers.map(noteLabel));
  const kept = pieces.filter((piece) => piece.includes(':') && !answered.has(noteLabel(piece)));
  const repaired = [...fromAnswers, ...kept];
  const same =
    repaired.length === existing.length && repaired.every((note) => existing.includes(note));
  return same ? null : repaired;
}

const PAIN_TO_TAG: Partial<Record<PainRegion, string>> = {
  NECK: 'NECK',
  SHOULDER: 'SHOULDER',
  ELBOW: 'ELBOW',
  WRIST: 'WRIST',
  LOWER_BACK: 'LOWER_BACK',
  HIP: 'HIP',
  KNEE: 'KNEE',
  ANKLE_FOOT: 'ANKLE',
};

const PREFERENCE_CONFIDENCE = 80;

const NOTE_MAX_CHARS = 500;

export const KEEP_ORDER_AFTER_MISS = 'keep_order_after_miss';

export function asksToKeepOrderAfterMiss(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return /(nao|sem) (quero|gosto|precisa)?\s*(que )?(mude|mudem|mudar|trocar|troque|altere|alterar|reorganiz)[^.;]{0,25}(ordem|dias|sequencia)|manter a (mesma )?ordem|mesma ordem dos dias|nao (repor|compensar)/.test(
    t,
  );
}

export function healthNotes(
  answers: Pick<OnboardingAnswers, 'goals' | 'preferences' | 'nutrition'>,
): string[] {
  const { goals, preferences, nutrition } = answers;
  const labelled: [string, string | null | undefined][] = [
    ['Motivação', goals.motivation],
    ['Preferências de treino', preferences.trainingPreferences],
    ['Prefere evitar', preferences.dislikedExercises],
    ['Outro suplemento', nutrition.supplementOther],
    ['Alimentos que gosta', nutrition.likedFoods],
    ['Alimentos que evita', nutrition.dislikedFoods],
  ];
  return labelled.flatMap(([label, text]) => {
    const value = text?.trim();
    return value ? [`${label}: ${value}`.slice(0, NOTE_MAX_CHARS)] : [];
  });
}

@Injectable()
export class OnboardingProjection {
  constructor(private readonly cipher: HealthCipherService) {}

  async project(tx: TenantTransaction, userId: string, answers: OnboardingAnswers, today: string) {
    await this.profile(tx, userId, answers);
    await this.goal(tx, userId, answers.goals, today);
    await this.constraints(tx, userId, answers, today);
    await this.preferences(tx, userId, answers);
    await this.health(tx, userId, answers);
    await this.measurements(tx, userId, answers, today);
  }

  private async profile(tx: TenantTransaction, userId: string, answers: OnboardingAnswers) {
    const profile = {
      birthDate: answers.registration.birthDate,
      heightCm: answers.registration.heightCm,
      modalities: answers.modalities.modalities,
      externalSports: answers.routine.externalSports ?? [],
      venues: [...new Set(answers.modalities.modalities.map((m) => m.venue))],
      lifeContext: {
        ...answers.routine.lifeContext,
        cookingCapacity: answers.nutrition.cookingCapacity,
        mealsOutsideHomePerWeek: answers.nutrition.mealsOutsideHomePerWeek,
        foodBudgetMonthlyBrl: answers.nutrition.foodBudgetMonthlyBrl,
      },
    };
    await tx
      .insert(studentProfiles)
      .values({ userId, profile })
      .onConflictDoUpdate({
        target: studentProfiles.userId,
        set: { profile, version: sql`${studentProfiles.version} + 1` },
      });
  }

  private async goal(
    tx: TenantTransaction,
    userId: string,
    goals: OnboardingGoalsStep,
    today: string,
  ) {
    const [latest] = await tx
      .select({ version: studentGoals.version })
      .from(studentGoals)
      .where(eq(studentGoals.userId, userId))
      .orderBy(desc(studentGoals.version))
      .limit(1);
    await tx
      .update(studentGoals)
      .set({ status: 'SUPERSEDED' })
      .where(and(eq(studentGoals.userId, userId), eq(studentGoals.status, 'ACTIVE')));
    await tx.insert(studentGoals).values({
      userId,
      version: (latest?.version ?? 0) + 1,
      declared: goals.goal,
      startedOn: today,
    });
  }

  private async constraints(
    tx: TenantTransaction,
    userId: string,
    answers: OnboardingAnswers,
    today: string,
  ) {
    const rows: StudentConstraint[] = [
      {
        kind: 'AVAILABILITY',
        windows: answers.routine.windows,
        variesWeekly: answers.routine.variesWeekly,
        maxSessionsPerWeek:
          answers.routine.maxSessionsPerWeek ??
          new Set(answers.routine.windows.map((w) => w.weekday)).size,
      },
      ...answers.nutrition.dietaryRestrictions.map((restriction): StudentConstraint => ({
        kind: 'DIETARY_RESTRICTION',
        restriction,
      })),
    ];
    await tx
      .update(studentConstraints)
      .set({ supersededAt: new Date() })
      .where(
        and(
          eq(studentConstraints.userId, userId),
          inArray(studentConstraints.kind, ['AVAILABILITY', 'DIETARY_RESTRICTION']),
          isNull(studentConstraints.supersededAt),
        ),
      );
    await tx.insert(studentConstraints).values(
      rows.map((constraint) => ({
        userId,
        kind: constraint.kind,
        constraint,
        origin: 'DECLARED' as const,
        validFrom: today,
      })),
    );
  }

  private async preferences(tx: TenantTransaction, userId: string, answers: OnboardingAnswers) {
    const { preferences } = answers.preferences;
    const declared: { domain: string; key: string; value: string | number }[] = [
      { domain: 'TRAINING_STRUCTURE', key: 'priority', value: preferences.priority },
      { domain: 'FOOD', key: 'meals_per_day', value: answers.nutrition.mealsPerDay },
      { domain: 'FOOD', key: 'usual_meals', value: answers.nutrition.usualMeals.join(',') },
      { domain: 'FOOD', key: 'hunger', value: answers.nutrition.hunger },
    ];
    if (preferences.muscleEmphasis.length > 0) {
      declared.push({
        domain: 'TRAINING_STRUCTURE',
        key: 'muscle_emphasis',
        value: preferences.muscleEmphasis.join(','),
      });
    }
    if (asksToKeepOrderAfterMiss(answers.preferences.trainingPreferences)) {
      declared.push({ domain: 'SCHEDULE', key: KEEP_ORDER_AFTER_MISS, value: 'YES' });
    }
    if (answers.nutrition.supplements.length > 0) {
      declared.push({
        domain: 'FOOD',
        key: 'supplements',
        value: answers.nutrition.supplements.join(','),
      });
    }
    await tx
      .update(studentPreferences)
      .set({ supersededAt: new Date() })
      .where(
        and(
          eq(studentPreferences.userId, userId),
          eq(studentPreferences.origin, 'DECLARED'),
          isNull(studentPreferences.supersededAt),
        ),
      );
    await tx.insert(studentPreferences).values(
      declared.map((p) => ({
        userId,
        domain: p.domain,
        key: p.key,
        value: p.value,
        strength: 'STRONG',
        origin: 'DECLARED',
        confidence: PREFERENCE_CONFIDENCE,
      })),
    );
  }

  private async health(tx: TenantTransaction, userId: string, answers: OnboardingAnswers) {
    const { preferences: health, pain, parq, nutrition } = answers;
    const records: { kind: HealthRecordKind; payload: HealthRecordPayload }[] = [];

    const positive = parq.parq.answers.filter((a) => a.answer).map((a) => a.questionId);
    records.push({
      kind: 'PARQ',
      payload: {
        summary:
          positive.length > 0
            ? `PAR-Q com resposta de risco: ${positive.join(', ')}`
            : 'PAR-Q sem respostas de risco',
      },
    });
    if (pain.pain.hasPain) {
      for (const point of pain.pain.points) {
        const tag = PAIN_TO_TAG[point.region];
        records.push({
          kind: 'PAIN',
          payload: {
            summary: `Dor ${point.intensity}/10${point.regionOther ? ` (${point.regionOther})` : ''}; tendência ${pain.pain.trend ?? 'não informada'}${pain.pain.trigger ? `; piora com: ${pain.pain.trigger}` : ''}`,
            region: point.region,
            movementTags: tag ? [tag] : [],
            guidance: pain.pain.avoidanceRecommendation,
          },
        });
      }
    }
    if (health.conditions)
      records.push({ kind: 'CONDITION', payload: { summary: health.conditions } });
    if (health.medications)
      records.push({ kind: 'MEDICATION', payload: { summary: health.medications } });
    if (health.professionalGuidance) {
      records.push({
        kind: 'PROFESSIONAL_GUIDANCE',
        payload: { summary: health.professionalGuidance, guidance: health.professionalGuidance },
      });
    }
    for (const allergy of nutrition.allergies) {
      records.push({
        kind: 'FOOD_ALLERGY',
        payload: { summary: allergySummary(allergy) },
      });
    }
    for (const summary of healthNotes(answers)) {
      records.push({ kind: 'NOTES', payload: { summary } });
    }

    await tx
      .update(studentHealthRecords)
      .set({ status: 'RESOLVED', resolvedAt: new Date() })
      .where(
        and(
          eq(studentHealthRecords.userId, userId),
          eq(studentHealthRecords.status, 'ACTIVE'),
          eq(studentHealthRecords.origin, 'DECLARED'),
          ne(studentHealthRecords.kind, 'MENSTRUAL_CYCLE'),
        ),
      );
    for (const record of records) {
      await tx.insert(studentHealthRecords).values({
        userId,
        kind: record.kind,
        payload: await this.cipher.encryptHealth(JSON.stringify(record.payload)),
        origin: 'DECLARED',
      });
    }
  }

  private async measurements(
    tx: TenantTransaction,
    userId: string,
    answers: OnboardingAnswers,
    today: string,
  ) {
    const rows = [
      { kind: 'WEIGHT', value: answers.registration.weightKg, method: 'SCALE', measuredOn: today },
      ...(answers.body?.measurements ?? []),
    ];
    await tx.insert(bodyMeasurements).values(rows.map((row) => ({ userId, ...row })));
  }
}
