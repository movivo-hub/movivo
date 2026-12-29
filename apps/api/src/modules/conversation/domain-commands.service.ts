import { Injectable } from '@nestjs/common';
import { and, asc, eq, gte, inArray, isNull, lt } from 'drizzle-orm';

import {
  EVENT_TEXT_MAX_CHARS,
  GOAL_MODALITY,
  type AvailabilityWindow,
  type CoachedModality,
  type CoachingAction,
  type DeclaredGoalKind,
  type ModalityExperience,
  type NutritionPlanStructure,
  type StudentPreference,
  type TrainingPlanStructure,
} from '@movivo/shared';

import {
  nutritionPlans,
  planSessions,
  scheduledSessions,
  studentConstraints,
  studentPreferences,
  studentProfiles,
  trainingPlans,
} from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { ExerciseCatalogProvider } from '../catalog/exercises/exercise-catalog-provider.service';
import type { CommandResult } from '../coaching/decision/decision-executor.service';
import { DomainEventRecorder } from '../domain-events/domain-event-recorder';
import { sessionLoad } from '../planning/calc/load';
import { nextDeliveredVersion, nextPlanVersion } from '../planning/plan-versions';
import { menuDayKcal, rescaleOption } from '../planning/calc/menu';
import { changePrimaryGoal } from '../student-state/declared-goal';
import { withVenues, type VenueChange } from '../student-state/training-venue';
import { replacedBy } from '../student-state/replaced-constraint';
import { ScheduleService } from '../training/schedule.service';
import { shortenedTo } from '../training/session-adjustment';

type Action<T extends CoachingAction['type']> = Extract<CoachingAction, { type: T }>;

@Injectable()
export class DomainCommands {
  constructor(
    private readonly schedule: ScheduleService,
    private readonly events: DomainEventRecorder,
    private readonly catalog: ExerciseCatalogProvider,
  ) {}

  async recordConstraint(
    tx: TenantTransaction,
    userId: string,
    action: Action<'RECORD_CONSTRAINT'>,
    today: string,
  ): Promise<CommandResult> {
    const { constraint } = action;
    const active = await tx
      .select()
      .from(studentConstraints)
      .where(
        and(
          eq(studentConstraints.userId, userId),
          eq(studentConstraints.kind, constraint.kind),
          isNull(studentConstraints.supersededAt),
        ),
      );
    const replace = active.filter(({ constraint: before }) => replacedBy(before, constraint));
    if (replace.length > 0) {
      await tx
        .update(studentConstraints)
        .set({ supersededAt: new Date() })
        .where(
          inArray(
            studentConstraints.id,
            replace.map((c) => c.id),
          ),
        );
    }
    const [row] = await tx
      .insert(studentConstraints)
      .values({
        userId,
        kind: constraint.kind,
        constraint,
        origin: 'DECLARED',
        validFrom: today,
        validUntil:
          constraint.kind === 'AVAILABILITY_OVERRIDE' ? addDays(constraint.weekStart, 6) : null,
      })
      .returning({ id: studentConstraints.id });
    await this.events.record(tx, {
      userId,
      type: 'ConstraintChanged',
      payload: { kind: constraint.kind, constraintId: row?.id ?? null },
    });
    return { command: 'state.record_constraint', result: { constraintId: row?.id ?? null } };
  }

  async rescheduleWeek(
    tx: TenantTransaction,
    userId: string,
    action: Action<'RESCHEDULE_WEEK'>,
    decisionId: string,
  ): Promise<CommandResult> {
    const result = await this.schedule.applyReschedule(tx, userId, action, decisionId);
    return { command: 'training.reschedule', result };
  }

  async changeRoutine(
    tx: TenantTransaction,
    userId: string,
    action: Action<'RECORD_CONSTRAINT'>,
    change: {
      addModality: ModalityExperience | null;
      removeModalities?: readonly CoachedModality[];
      goal?: DeclaredGoalKind | null;
      venues?: readonly VenueChange[];
      instruction: string;
    },
    today: string,
  ): Promise<CommandResult> {
    const recorded = await this.recordConstraint(tx, userId, action, today);
    const removed = change.removeModalities ?? [];
    if (removed.length > 0) {
      const [row] = await tx
        .select({ profile: studentProfiles.profile, version: studentProfiles.version })
        .from(studentProfiles)
        .where(eq(studentProfiles.userId, userId));
      const kept = (row?.profile.modalities ?? []).filter((m) => !removed.includes(m.modality));
      if (row && (kept.length > 0 || change.addModality)) {
        await tx
          .update(studentProfiles)
          .set({ profile: { ...row.profile, modalities: kept }, version: row.version + 1 })
          .where(eq(studentProfiles.userId, userId));
      }
    }
    if (change.addModality) await this.addModality(tx, userId, change.addModality);
    if (change.venues?.length) await this.changeVenues(tx, userId, change.venues);
    const goalChanged = change.goal ? await this.changeGoal(tx, userId, change.goal, today) : false;
    await this.events.record(tx, {
      userId,
      type: 'RoutineChangeRequested',
      payload: {
        instruction: change.instruction.slice(0, EVENT_TEXT_MAX_CHARS),
        modalityAdded: change.addModality?.modality ?? null,
        modalitiesRemoved: removed.join(',') || null,
        goalChangedTo: goalChanged ? (change.goal ?? null) : null,
      },
    });
    return {
      command: 'training.change_routine',
      result: { ...recorded.result, modalityAdded: change.addModality?.modality ?? null },
    };
  }

  async changeGoal(
    tx: TenantTransaction,
    userId: string,
    goal: DeclaredGoalKind,
    today: string,
  ): Promise<boolean> {
    const changed = await changePrimaryGoal(tx, userId, goal, today);
    const modality = GOAL_MODALITY[goal];
    if (changed && modality) {
      await this.addModality(tx, userId, { modality, level: 'BEGINNER', wantsToStart: true });
    }
    return changed;
  }

  private async changeVenues(
    tx: TenantTransaction,
    userId: string,
    changes: readonly VenueChange[],
  ): Promise<void> {
    const [row] = await tx
      .select({ profile: studentProfiles.profile, version: studentProfiles.version })
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, userId));
    if (!row) return;
    await tx
      .update(studentProfiles)
      .set({ profile: withVenues(row.profile, changes), version: row.version + 1 })
      .where(eq(studentProfiles.userId, userId));
  }

  private async addModality(
    tx: TenantTransaction,
    userId: string,
    added: ModalityExperience,
  ): Promise<void> {
    const [row] = await tx
      .select({ profile: studentProfiles.profile, version: studentProfiles.version })
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, userId));
    const current = row?.profile.modalities ?? [];
    if (!row || current.some((m) => m.modality === added.modality)) return;
    await tx
      .update(studentProfiles)
      .set({
        profile: { ...row.profile, modalities: [...current, added] },
        version: row.version + 1,
      })
      .where(eq(studentProfiles.userId, userId));
  }

  async setModalities(
    tx: TenantTransaction,
    userId: string,
    modalities: readonly CoachedModality[],
  ): Promise<{ added: CoachedModality[]; removed: CoachedModality[] }> {
    const [row] = await tx
      .select({ profile: studentProfiles.profile, version: studentProfiles.version })
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, userId));
    if (!row) return { added: [], removed: [] };
    const current = row.profile.modalities ?? [];
    const wanted = [...new Set(modalities)];
    const next: ModalityExperience[] = wanted.map(
      (modality) =>
        current.find((m) => m.modality === modality) ?? {
          modality,
          level: 'BEGINNER',
          wantsToStart: true,
        },
    );
    const added = wanted.filter((m) => !current.some((c) => c.modality === m));
    const removed = current.map((c) => c.modality).filter((m) => !wanted.includes(m));
    if (added.length > 0 || removed.length > 0) {
      await tx
        .update(studentProfiles)
        .set({ profile: { ...row.profile, modalities: next }, version: row.version + 1 })
        .where(eq(studentProfiles.userId, userId));
    }
    return { added, removed };
  }

  async addSession(
    tx: TenantTransaction,
    userId: string,
    action: Action<'ADD_SESSION'>,
    decisionId: string,
  ): Promise<CommandResult> {
    const result = await this.schedule.applyAddSession(tx, userId, action, decisionId);
    if (!result.scheduledSessionId) {
      throw new Error('A sessão pedida não está no plano ativo.');
    }
    return { command: 'training.add_session', result };
  }

  async shortenSession(
    tx: TenantTransaction,
    userId: string,
    action: Action<'SHORTEN_SESSION'>,
    factor: number,
    decisionId: string,
  ): Promise<CommandResult> {
    const planned = and(
      eq(scheduledSessions.id, action.scheduledSessionId),
      eq(scheduledSessions.userId, userId),
      eq(scheduledSessions.status, 'PLANNED'),
    );
    const [current] = await tx
      .select({ adjustment: scheduledSessions.adjustment })
      .from(scheduledSessions)
      .where(planned);
    const [row] = await tx
      .update(scheduledSessions)
      .set({
        adjustment: shortenedTo(current?.adjustment, {
          targetMinutes: action.targetMinutes,
          factor,
        }),
        changeSource: 'COACHING',
        decisionId,
      })
      .where(planned)
      .returning({ id: scheduledSessions.id });
    return {
      command: 'training.shorten_session',
      result: { scheduledSessionId: row?.id ?? null, targetMinutes: action.targetMinutes },
    };
  }

  async substituteExercise(
    tx: TenantTransaction,
    userId: string,
    action: Action<'SUBSTITUTE_EXERCISE'>,
    decisionId: string,
    today: string,
  ): Promise<CommandResult> {
    const target = this.catalog.getById(action.toExerciseId);
    if (!target || !this.catalog.getById(action.fromExerciseId)) {
      return {
        command: 'training.substitute_exercise',
        result: { applied: false, reason: 'EXERCISE_UNKNOWN' },
      };
    }
    if (action.scope === 'NEXT_SESSION') {
      const [next] = await tx
        .select({ scheduled: scheduledSessions })
        .from(scheduledSessions)
        .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
        .where(
          and(
            eq(scheduledSessions.userId, userId),
            eq(scheduledSessions.status, 'PLANNED'),
            gte(scheduledSessions.scheduledOn, today),
            eq(planSessions.key, action.planSessionKey),
          ),
        )
        .orderBy(asc(scheduledSessions.scheduledOn))
        .limit(1);
      if (!next)
        return {
          command: 'training.substitute_exercise',
          result: { applied: false, reason: 'NO_SESSION' },
        };
      const current = next.scheduled.adjustment ?? {};
      const substitutions = [
        ...(current.substitutions ?? []).filter((s) => s.fromExerciseId !== action.fromExerciseId),
        {
          fromExerciseId: action.fromExerciseId,
          toExerciseId: action.toExerciseId,
          toName: target.name,
        },
      ];
      await tx
        .update(scheduledSessions)
        .set({ adjustment: { ...current, substitutions }, changeSource: 'COACHING', decisionId })
        .where(eq(scheduledSessions.id, next.scheduled.id));
      return {
        command: 'training.substitute_exercise',
        result: {
          applied: true,
          scope: 'NEXT_SESSION',
          scheduledSessionId: next.scheduled.id,
          fromName: this.catalog.getById(action.fromExerciseId)?.name ?? null,
          toName: target.name,
        },
      };
    }

    const published = await this.patchActiveTrainingPlan(
      tx,
      userId,
      (structure) => ({
        ...structure,
        sessions: structure.sessions.map((session) =>
          session.content.modality === 'STRENGTH'
            ? {
                ...session,
                content: {
                  ...session.content,
                  exercises: session.content.exercises.map((e) =>
                    e.exerciseId === action.fromExerciseId
                      ? { ...e, exerciseId: action.toExerciseId, name: target.name }
                      : e,
                  ),
                },
              }
            : session,
        ),
      }),
      today,
    );
    return {
      command: 'training.substitute_exercise',
      result: {
        applied: published !== null,
        scope: 'PLAN',
        planId: published,
        fromName: this.catalog.getById(action.fromExerciseId)?.name ?? null,
        toName: target.name,
      },
    };
  }

  async adjustMealGuidance(
    tx: TenantTransaction,
    userId: string,
    action: Action<'ADJUST_MEAL_GUIDANCE'>,
  ): Promise<CommandResult> {
    const [current] = await tx
      .select()
      .from(nutritionPlans)
      .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE')));
    if (!current) return { command: 'nutrition.adjust_meal_guidance', result: { applied: false } };
    const structure: NutritionPlanStructure = {
      ...current.structure,
      meals: current.structure.meals.map((meal) =>
        meal.slot === action.slot
          ? { ...meal, guidance: action.guidance, examples: action.examples }
          : meal,
      ),
    };
    const created = await this.replaceActiveNutritionPlan(tx, userId, current, structure);
    return {
      command: 'nutrition.adjust_meal_guidance',
      result: { applied: true, planId: created?.id ?? null },
    };
  }

  async adjustWeeklyVolume(
    tx: TenantTransaction,
    userId: string,
    action: Action<'ADJUST_WEEKLY_VOLUME'>,
    decisionId: string,
    today: string,
  ): Promise<CommandResult> {
    if (action.percentChange >= 0) {
      throw new Error('a redução de volume exige variação negativa');
    }
    const factor = Math.max(0.2, 1 + action.percentChange / 100);
    const until = addDays(today, action.weeks * 7);
    const rows = await tx
      .select({
        id: scheduledSessions.id,
        content: planSessions.content,
        minutes: planSessions.estimatedMinutes,
        adjustment: scheduledSessions.adjustment,
      })
      .from(scheduledSessions)
      .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
      .where(
        and(
          eq(scheduledSessions.userId, userId),
          eq(scheduledSessions.status, 'PLANNED'),
          gte(scheduledSessions.scheduledOn, today),
          lt(scheduledSessions.scheduledOn, until),
        ),
      );
    const targets = rows.filter((row) => row.content.modality === action.modality);
    for (const row of targets) {
      const current = row.adjustment?.shorten?.factor ?? 1;
      const applied = Math.min(current, factor);
      await tx
        .update(scheduledSessions)
        .set({
          adjustment: {
            ...row.adjustment,
            shorten: {
              targetMinutes: Math.max(10, Math.round(row.minutes * applied)),
              factor: applied,
            },
          },
          changeSource: 'COACHING',
          decisionId,
        })
        .where(eq(scheduledSessions.id, row.id));
    }
    return {
      command: 'training.adjust_weekly_volume',
      result: { sessions: targets.length, percentChange: action.percentChange },
    };
  }

  async adjustEnergyTarget(
    tx: TenantTransaction,
    userId: string,
    action: Action<'ADJUST_ENERGY_TARGET'>,
  ): Promise<CommandResult> {
    const [current] = await tx
      .select()
      .from(nutritionPlans)
      .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE')));
    if (!current) return { command: 'nutrition.adjust_energy', result: { applied: false } };
    const shift = (targets: NutritionPlanStructure['trainingDay']) => ({
      ...targets,
      energyKcal: {
        min: targets.energyKcal.min + action.deltaKcal,
        max: targets.energyKcal.max + action.deltaKcal,
      },
      carbsG: Math.max(20, targets.carbsG + Math.round(action.deltaKcal / 4)),
    });
    const shifted = {
      trainingDay: shift(current.structure.trainingDay),
      restDay: shift(current.structure.restDay),
    };
    const factor =
      menuDayKcal({ ...current.structure, ...shifted }) / menuDayKcal(current.structure);
    const meals = current.structure.meals.map((meal) =>
      meal.options
        ? { ...meal, options: meal.options.map((option) => rescaleOption(option, factor)) }
        : meal,
    );
    const learned = current.structure.energyAdjustmentKcal;
    const structure: NutritionPlanStructure = {
      ...current.structure,
      ...shifted,
      ...(learned === undefined ? {} : { energyAdjustmentKcal: learned + action.deltaKcal }),
      meals,
    };
    if (Math.min(structure.trainingDay.energyKcal.min, structure.restDay.energyKcal.min) < 1_200) {
      return {
        command: 'nutrition.adjust_energy',
        result: { applied: false, reason: 'abaixo do piso de energia' },
      };
    }
    const created = await this.replaceActiveNutritionPlan(tx, userId, current, structure);
    return {
      command: 'nutrition.adjust_energy',
      result: { applied: true, planId: created?.id ?? null, deltaKcal: action.deltaKcal },
    };
  }

  async recordPreference(
    tx: TenantTransaction,
    userId: string,
    preference: StudentPreference,
    evidence: readonly string[],
  ): Promise<CommandResult> {
    const active = await tx
      .select()
      .from(studentPreferences)
      .where(
        and(
          eq(studentPreferences.userId, userId),
          eq(studentPreferences.domain, preference.domain),
          eq(studentPreferences.key, preference.key),
          isNull(studentPreferences.supersededAt),
        ),
      );
    if (active.some((row) => row.origin === 'DECLARED' && preference.origin !== 'DECLARED')) {
      return {
        command: 'state.record_preference',
        result: { applied: false, reason: 'o aluno já declarou esta preferência' },
      };
    }
    if (active.length > 0) {
      await tx
        .update(studentPreferences)
        .set({ supersededAt: new Date() })
        .where(
          inArray(
            studentPreferences.id,
            active.map((row) => row.id),
          ),
        );
    }
    await tx.insert(studentPreferences).values({
      userId,
      domain: preference.domain,
      key: preference.key,
      value: preference.value,
      strength: preference.strength,
      origin: preference.origin,
      confidence: preference.confidence,
      evidence: [...evidence],
    });
    return {
      command: 'state.record_preference',
      result: { applied: true, key: preference.key, strength: preference.strength },
    };
  }

  private async replaceActiveNutritionPlan(
    tx: TenantTransaction,
    userId: string,
    current: typeof nutritionPlans.$inferSelect,
    structure: NutritionPlanStructure,
  ): Promise<{ id: string; version: number } | undefined> {
    await tx
      .update(nutritionPlans)
      .set({ status: 'SUPERSEDED' })
      .where(eq(nutritionPlans.id, current.id));
    const [created] = await tx
      .insert(nutritionPlans)
      .values({
        userId,
        version: await nextPlanVersion(tx, userId, 'nutrition'),
        deliveredVersion: await nextDeliveredVersion(tx, userId, 'nutrition'),
        status: 'ACTIVE',
        goalId: current.goalId,
        structure,
        startsOn: current.startsOn,
        methodologyVersions: current.methodologyVersions,
        publishedAt: new Date(),
      })
      .returning({ id: nutritionPlans.id, version: nutritionPlans.version });
    await this.events.record(tx, {
      userId,
      type: 'NutritionPlanPublished',
      payload: { planId: created?.id ?? null, version: created?.version ?? null },
    });
    return created;
  }

  async amendTrainingPlan(
    tx: TenantTransaction,
    userId: string,
    structure: TrainingPlanStructure,
    today: string,
  ): Promise<{ planId: string } | null> {
    const planId = await this.patchActiveTrainingPlan(
      tx,
      userId,
      () => structure,
      today,
      'PROFESSIONAL_AMENDMENT',
    );
    return planId ? { planId } : null;
  }

  async amendNutritionPlan(
    tx: TenantTransaction,
    userId: string,
    structure: NutritionPlanStructure,
  ): Promise<{ planId: string } | null> {
    const [current] = await tx
      .select()
      .from(nutritionPlans)
      .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE')));
    if (!current) return null;
    const created = await this.replaceActiveNutritionPlan(tx, userId, current, structure);
    return created ? { planId: created.id } : null;
  }

  private async patchActiveTrainingPlan(
    tx: TenantTransaction,
    userId: string,
    mutate: (structure: TrainingPlanStructure) => TrainingPlanStructure,
    today: string,
    reason: 'EXERCISE_SUBSTITUTION' | 'PROFESSIONAL_AMENDMENT' = 'EXERCISE_SUBSTITUTION',
  ): Promise<string | null> {
    const [current] = await tx
      .select()
      .from(trainingPlans)
      .where(and(eq(trainingPlans.userId, userId), eq(trainingPlans.status, 'ACTIVE')));
    if (!current) return null;
    const structure = mutate(current.structure);
    await tx
      .update(trainingPlans)
      .set({ status: 'SUPERSEDED' })
      .where(eq(trainingPlans.id, current.id));
    const [created] = await tx
      .insert(trainingPlans)
      .values({
        userId,
        version: await nextPlanVersion(tx, userId, 'training'),
        deliveredVersion: await nextDeliveredVersion(tx, userId, 'training'),
        status: 'ACTIVE',
        goalId: current.goalId,
        structure,
        startsOn: current.startsOn,
        methodologyVersions: current.methodologyVersions,
        publishedAt: new Date(),
      })
      .returning({ id: trainingPlans.id, version: trainingPlans.version });
    if (!created) return null;
    const inserted = await tx
      .insert(planSessions)
      .values(
        structure.sessions.map((session) => ({
          userId,
          planId: created.id,
          key: session.key,
          modality: session.content.modality,
          title: session.title,
          priority: session.priority,
          weeklyFrequency: session.weeklyFrequency,
          estimatedMinutes: session.estimatedMinutes,
          estimatedLoad: sessionLoad(session),
          content: session.content,
        })),
      )
      .returning({ id: planSessions.id, key: planSessions.key });
    const idByKey = new Map(inserted.map((row) => [row.key, row.id]));
    const future = await tx
      .select({ id: scheduledSessions.id, key: planSessions.key })
      .from(scheduledSessions)
      .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
      .where(
        and(
          eq(scheduledSessions.userId, userId),
          eq(scheduledSessions.planId, current.id),
          eq(scheduledSessions.status, 'PLANNED'),
          gte(scheduledSessions.scheduledOn, today),
        ),
      );
    for (const row of future) {
      const planSessionId = idByKey.get(row.key);
      if (!planSessionId) continue;
      await tx
        .update(scheduledSessions)
        .set({ planId: created.id, planSessionId })
        .where(eq(scheduledSessions.id, row.id));
    }
    await this.events.record(tx, {
      userId,
      type: 'PlanVersionPublished',
      payload: { planId: created.id, version: created.version, reason },
    });
    return created.id;
  }
}

export function windowsFor(
  weekdays: readonly AvailabilityWindow['weekday'][],
  base: readonly AvailabilityWindow[],
): AvailabilityWindow[] {
  const typical = base.length
    ? ([...base.map((w) => w.maxMinutes)].sort((a, b) => a - b)[Math.floor(base.length / 2)] ?? 60)
    : 60;
  return weekdays.map((weekday) => {
    const known = base.find((w) => w.weekday === weekday);
    return known ?? { weekday, slot: 'ANY', maxMinutes: typical };
  });
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
