import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, isNull, lte, ne } from 'drizzle-orm';

import {
  healthRecordPayloadSchema,
  type DailyTargets,
  type NutritionPlanStructure,
  type StudentConstraint,
} from '@movivo/shared';

import type { StateContext } from '../../core/agents/agent-context';
import type { StateSlice } from '../../core/agents/agent-task';
import { hasToolMarkup } from '../../core/ai/tool-wire';
import { HealthCipherService } from '../../core/database/health-cipher.service';
import { HealthConsentService } from '../../core/database/health-consent.service';
import {
  agentOutreaches,
  bodyAssessments,
  bodyMeasurements,
  coachingDecisions,
  coachingProposals,
  conversations,
  cycleReassessments,
  executionMetrics,
  executionSets,
  foodLogs,
  goalMilestones,
  goalTasks,
  nutritionPlans,
  planSessions,
  raceFuelingProtocols,
  safetyEvents,
  scheduledSessions,
  sessionExecutions,
  studentCommitments,
  studentConstraints,
  studentDayDigests,
  studentGoals,
  studentHealthRecords,
  studentReports,
  studentPreferences,
  studentProfiles,
  studentRaces,
  studentStateSnapshots,
  trainingPlans,
  users,
  weeklyReviews,
} from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { ageOn, shiftDate, studentNow } from '../../core/time/student-clock';
import { weightOutlook } from '../planning/calc/energy';
import { planWeekOf } from '../planning/calc/rollover';
import { mondayOf } from '../planning/calc/week-planner';
import { loadRaceDays, targetsForDay, type RaceDay } from '../races/race-day';
import { lastDayOfCycle } from '../reassessment/cycle-end';
import { trainingDatesOf } from '../training/training-day';
import { contactRequests, readContactPreferences } from './contact-preferences';
import { readConversationWindow } from './conversation-window';
import { cycleEndNote } from './cycle-end-note';
import { readMemorySlice } from './memory-slice';
import { cycleView } from './menstrual-cycle';
import { hasCycleConsent, loadCycleStarts } from './menstrual-cycle.service';
import { nutritionToday } from './nutrition-today';
import { agendaOf, recentWorkout } from './recent-workouts';
import { reviewSlice } from './review-slice';
import { sessionDetails } from './session-details';
import { readStudentAccount } from './student-account';

const DAY_MS = 86_400_000;
const OBSERVATION_DAYS = 14;
const OBSERVATION_LIMIT = 60;
const COMMITMENT_LIMIT = 8;
const OUTREACH_LIMIT = 8;
const DIGEST_DAYS = 7;
const CONVERSATION_TURNS = 12;
const CONVERSATION_DAYS = 14;
const TURN_CHARS = 500;
const FOLLOW_UP_DAYS = 21;
const TRAINING_HISTORY_DAYS = 21;
const SCHEDULE_DAYS = 7;
const NUTRITION_DAYS = 7;
const ADHERENCE_DAYS = 28;

interface ReadClock {
  now: Date;
  today: string;
  timezone: string;
}

@Injectable()
export class StudentStateReader {
  constructor(
    private readonly db: TenantDatabase,
    private readonly cipher: HealthCipherService,
    private readonly consent: HealthConsentService,
  ) {}

  async read(
    userId: string,
    slices: readonly StateSlice[],
    now: Date = new Date(),
  ): Promise<StateContext> {
    const wanted = new Set(slices);
    const healthAllowed =
      wanted.has('safety') ||
      wanted.has('cycle') ||
      wanted.has('bodyComposition') ||
      wanted.has('memory') ||
      wanted.has('observations') ||
      wanted.has('conversation') ||
      wanted.has('conversationWindow')
        ? await this.consent.hasActiveForUser(userId)
        : false;
    return this.db.runAsUser(userId, 'USER', async (tx) => {
      const account = await readStudentAccount(tx, userId);
      const clock = studentNow(now, account.timezone);
      const at: ReadClock = { now, today: clock.data, timezone: clock.fuso };
      const out: StateContext['slices'] = {};
      for (const slice of wanted) {
        out[slice] = await this.slice(tx, slice, userId, at, healthAllowed);
      }
      const [snapshot] = await tx
        .select({ version: studentStateSnapshots.version })
        .from(studentStateSnapshots)
        .where(eq(studentStateSnapshots.userId, userId));
      return {
        slices: out,
        version: snapshot?.version ?? 0,
        identity: account.identity,
        now: clock,
      };
    });
  }

  private slice(
    tx: TenantTransaction,
    slice: StateSlice,
    userId: string,
    at: ReadClock,
    healthAllowed: boolean,
  ): Promise<unknown> {
    const { today } = at;
    switch (slice) {
      case 'identity':
        return this.identity(tx, userId, today);
      case 'goals':
        return this.goals(tx, userId, today);
      case 'availability':
        return this.constraintsOf(tx, userId, ['AVAILABILITY', 'AVAILABILITY_OVERRIDE'], today);
      case 'restrictions':
        return this.constraintsOf(tx, userId, ['EQUIPMENT', 'DIETARY_RESTRICTION'], today);
      case 'preferences':
        return this.preferences(tx, userId);
      case 'training':
        return this.training(tx, userId, today);
      case 'nutrition':
        return this.nutrition(tx, userId, today);
      case 'body':
        return this.body(tx, userId);
      case 'bodyComposition':
        return this.bodyComposition(tx, userId, healthAllowed);
      case 'adherence':
        return this.adherence(tx, userId, today);
      case 'safety':
        return this.safety(tx, userId, healthAllowed);
      case 'recentDecisions':
        return this.recentDecisions(tx, userId);
      case 'followUp':
        return this.followUp(tx, userId, at);
      case 'cycle':
        return this.cycle(tx, userId, today, healthAllowed);
      case 'memory':
        return readMemorySlice(tx, userId, at, healthAllowed, (content) =>
          this.cipher.decryptHealth(content),
        );
      case 'conversation':
        return this.conversation(tx, userId, at.now, healthAllowed);
      case 'conversationWindow':
        return readConversationWindow(tx, userId, at, healthAllowed, {
          text: (content) => this.cipher.decryptText(content),
          health: (content) => this.cipher.decryptHealth(content),
        });
      case 'observations':
        return this.observations(tx, userId, today, healthAllowed);
      case 'commitments':
        return this.commitments(tx, userId);
      case 'outreach':
        return this.outreach(tx, userId);
      case 'dayDigests':
        return this.dayDigests(tx, userId, today);
    }
  }

  private async identity(tx: TenantTransaction, userId: string, today: string) {
    const [user] = await tx
      .select({ sex: users.biologicalSex, timezone: users.timezone })
      .from(users)
      .where(eq(users.id, userId));
    const [profile] = await tx
      .select({ profile: studentProfiles.profile })
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, userId));
    const birthDate = profile?.profile.birthDate;
    return {
      ageYears: birthDate ? ageOn(birthDate, today) : null,
      biologicalSex: user?.sex ?? null,
      heightCm: profile?.profile.heightCm ?? null,
      timezone: user?.timezone ?? null,
      lifeContext: profile?.profile.lifeContext ?? null,
      ...contactRequests(await readContactPreferences(tx, userId)),
    };
  }

  private async goals(tx: TenantTransaction, userId: string, today: string) {
    const [goal] = await tx
      .select()
      .from(studentGoals)
      .where(and(eq(studentGoals.userId, userId), eq(studentGoals.status, 'ACTIVE')))
      .orderBy(desc(studentGoals.version))
      .limit(1);
    if (!goal) return null;
    const milestones = await tx
      .select({
        ordinal: goalMilestones.ordinal,
        milestone: goalMilestones.milestone,
        dueOn: goalMilestones.dueOn,
        status: goalMilestones.status,
      })
      .from(goalMilestones)
      .where(eq(goalMilestones.goalId, goal.id))
      .orderBy(goalMilestones.ordinal);
    const tasks = await tx
      .select({
        kind: goalTasks.kind,
        title: goalTasks.title,
        target: goalTasks.target,
        progress: goalTasks.progress,
        status: goalTasks.status,
        windowEnd: goalTasks.windowEnd,
      })
      .from(goalTasks)
      .where(
        and(
          eq(goalTasks.goalId, goal.id),
          lte(goalTasks.windowStart, today),
          gte(goalTasks.windowEnd, today),
        ),
      );
    return {
      goalId: goal.id,
      declared: goal.declared,
      strategy: goal.strategy,
      startedOn: goal.startedOn,
      reviewOn: goal.reviewOn,
      milestones,
      currentTasks: tasks,
    };
  }

  private async constraintsOf(
    tx: TenantTransaction,
    userId: string,
    kinds: readonly StudentConstraint['kind'][],
    today: string,
  ) {
    const rows = await tx
      .select({
        constraint: studentConstraints.constraint,
        validUntil: studentConstraints.validUntil,
      })
      .from(studentConstraints)
      .where(and(eq(studentConstraints.userId, userId), isNull(studentConstraints.supersededAt)));
    return rows
      .filter((row) => kinds.includes(row.constraint.kind))
      .filter((row) => row.validUntil === null || row.validUntil >= today)
      .map((row) => row.constraint);
  }

  private async preferences(tx: TenantTransaction, userId: string) {
    return tx
      .select({
        domain: studentPreferences.domain,
        key: studentPreferences.key,
        value: studentPreferences.value,
        strength: studentPreferences.strength,
        origin: studentPreferences.origin,
        confidence: studentPreferences.confidence,
      })
      .from(studentPreferences)
      .where(and(eq(studentPreferences.userId, userId), isNull(studentPreferences.supersededAt)));
  }

  private async training(tx: TenantTransaction, userId: string, today: string) {
    const [profile] = await tx
      .select({ profile: studentProfiles.profile })
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, userId));
    const [plan] = await tx
      .select()
      .from(trainingPlans)
      .where(and(eq(trainingPlans.userId, userId), eq(trainingPlans.status, 'ACTIVE')));
    const sessions = plan
      ? await tx
          .select({
            key: planSessions.key,
            modality: planSessions.modality,
            title: planSessions.title,
            priority: planSessions.priority,
            weeklyFrequency: planSessions.weeklyFrequency,
            estimatedMinutes: planSessions.estimatedMinutes,
            estimatedLoad: planSessions.estimatedLoad,
            content: planSessions.content,
          })
          .from(planSessions)
          .where(eq(planSessions.planId, plan.id))
      : [];
    const exerciseNames = new Map<string, string>();
    const sessionsView = sessions.map(({ content, ...session }) => {
      if (content.modality !== 'STRENGTH') {
        return {
          ...session,
          kind: 'kind' in content ? content.kind : null,
          details: sessionDetails(content),
        };
      }
      return {
        ...session,
        focus: content.focus,
        exercises: content.exercises.map((exercise) => {
          exerciseNames.set(exercise.exerciseId, exercise.name);
          return {
            name: exercise.name,
            sets: exercise.sets,
            reps: exercise.reps ? `${exercise.reps.min}-${exercise.reps.max}` : null,
            seconds: exercise.durationSeconds ?? null,
            rir: exercise.rir ?? null,
            restSeconds: exercise.restSeconds,
            technique: exercise.technique ?? null,
          };
        }),
      };
    });
    const since = shiftDate(today, -TRAINING_HISTORY_DAYS);
    const executions = await tx
      .select({
        performedOn: sessionExecutions.performedOn,
        session: planSessions.title,
        modality: sessionExecutions.modality,
        status: sessionExecutions.status,
        rpe: sessionExecutions.rpe,
        durationMinutes: sessionExecutions.durationMinutes,
        load: sessionExecutions.load,
        painReports: sessionExecutions.painReports,
        loggedLate: sessionExecutions.loggedLate,
        feedback: sessionExecutions.feedback,
        metrics: executionMetrics.metrics,
        content: planSessions.content,
        adjustment: scheduledSessions.adjustment,
      })
      .from(sessionExecutions)
      .leftJoin(planSessions, eq(planSessions.id, sessionExecutions.planSessionId))
      .leftJoin(scheduledSessions, eq(scheduledSessions.id, sessionExecutions.scheduledSessionId))
      .leftJoin(executionMetrics, eq(executionMetrics.executionId, sessionExecutions.id))
      .where(and(eq(sessionExecutions.userId, userId), gte(sessionExecutions.performedOn, since)))
      .orderBy(desc(sessionExecutions.performedOn));
    const recentSets = await tx
      .select({
        exerciseId: executionSets.exerciseId,
        setNumber: executionSets.setNumber,
        reps: executionSets.reps,
        loadKg: executionSets.loadKg,
        performedOn: sessionExecutions.performedOn,
      })
      .from(executionSets)
      .innerJoin(sessionExecutions, eq(sessionExecutions.id, executionSets.executionId))
      .where(and(eq(executionSets.userId, userId), gte(sessionExecutions.performedOn, since)))
      .orderBy(desc(sessionExecutions.performedOn), asc(executionSets.setNumber))
      .limit(400);
    const lastLoads: { exercise: string; date: string; sets: string }[] = [];
    const seenExercise = new Map<string, string>();
    for (const row of recentSets) {
      const date = String(row.performedOn);
      const known = seenExercise.get(row.exerciseId);
      if (known !== undefined && known !== date) continue;
      if (known === undefined) {
        if (lastLoads.length >= 30) continue;
        seenExercise.set(row.exerciseId, date);
        lastLoads.push({
          exercise: exerciseNames.get(row.exerciseId) ?? row.exerciseId.replace(/_/g, ' '),
          date,
          sets: '',
        });
      }
      const entry = lastLoads.find(
        (l) =>
          l.date === date &&
          l.exercise === (exerciseNames.get(row.exerciseId) ?? row.exerciseId.replace(/_/g, ' ')),
      );
      if (!entry) continue;
      const label = [
        row.loadKg !== null ? `${Number(row.loadKg)} kg` : null,
        row.reps !== null ? `${row.reps}` : null,
      ]
        .filter(Boolean)
        .join(' × ');
      entry.sets = entry.sets ? `${entry.sets}, ${label || '—'}` : label || '—';
    }
    const [reassessment] = await tx
      .select({
        status: cycleReassessments.status,
        cycleEndedOn: cycleReassessments.cycleEndedOn,
      })
      .from(cycleReassessments)
      .where(eq(cycleReassessments.userId, userId))
      .orderBy(desc(cycleReassessments.cycleEndedOn))
      .limit(1);
    const agenda = await tx
      .select({
        scheduledOn: scheduledSessions.scheduledOn,
        slot: scheduledSessions.slot,
        status: scheduledSessions.status,
        modality: planSessions.modality,
        session: planSessions.title,
        content: planSessions.content,
        minutes: planSessions.estimatedMinutes,
        adjustment: scheduledSessions.adjustment,
        opened: sessionExecutions.status,
      })
      .from(scheduledSessions)
      .leftJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
      .leftJoin(sessionExecutions, eq(sessionExecutions.scheduledSessionId, scheduledSessions.id))
      .where(
        and(
          eq(scheduledSessions.userId, userId),
          gte(scheduledSessions.scheduledOn, shiftDate(today, -SCHEDULE_DAYS)),
          lte(scheduledSessions.scheduledOn, shiftDate(today, SCHEDULE_DAYS)),
        ),
      )
      .orderBy(asc(scheduledSessions.scheduledOn));
    return {
      modalities: profile?.profile.modalities ?? [],
      externalSports: profile?.profile.externalSports ?? [],
      venues: profile?.profile.venues ?? [],
      activePlan: plan
        ? {
            planId: plan.id,
            version: plan.version,
            startsOn: plan.startsOn,
            summary: plan.structure.summary,
            phases: plan.structure.phases,
            endsOn: lastDayOfCycle(
              plan.startsOn,
              plan.structure.phases.map((phase) => phase.weeks),
            ),
            currentWeek: planWeekOf(
              { startsOn: plan.startsOn, phases: plan.structure.phases },
              mondayOf(today),
            ),
            modalityPriorities: plan.structure.modalityPriorities,
            sessions: sessionsView,
          }
        : null,
      cycleEnd: cycleEndNote(reassessment, plan?.startsOn ?? null),
      last21Days: executions.map(recentWorkout),
      lastLoads,
      ...agendaOf(agenda, today),
    };
  }

  private async nutrition(tx: TenantTransaction, userId: string, today: string) {
    const [plan] = await tx
      .select()
      .from(nutritionPlans)
      .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE')));
    const since = shiftDate(today, -NUTRITION_DAYS);
    const logs = await tx
      .select({
        loggedOn: foodLogs.loggedOn,
        meal: foodLogs.meal,
        items: foodLogs.items,
        totals: foodLogs.totals,
        confirmed: foodLogs.confirmed,
      })
      .from(foodLogs)
      .where(and(eq(foodLogs.userId, userId), gte(foodLogs.loggedOn, since)))
      .orderBy(asc(foodLogs.createdAt));
    const byDay = new Map<string, { energyKcal: number; proteinG: number; meals: number }>();
    for (const log of logs.filter((l) => l.confirmed)) {
      const day = byDay.get(log.loggedOn) ?? { energyKcal: 0, proteinG: 0, meals: 0 };
      day.energyKcal += log.totals.energyKcal;
      day.proteinG += log.totals.proteinG;
      day.meals += 1;
      byDay.set(log.loggedOn, day);
    }
    const raceDay = plan
      ? ((await loadRaceDays(tx, userId, today, today)).get(today) ?? null)
      : null;
    const targets: { trainingDay: DailyTargets; restDay: DailyTargets } | null = plan
      ? { trainingDay: plan.structure.trainingDay, restDay: plan.structure.restDay }
      : null;
    return {
      activePlan: plan
        ? {
            planId: plan.id,
            version: plan.version,
            strategy: plan.structure.strategy,
            targets,
            restDayNote: plan.structure.restDayNote ?? null,
            guidelines: plan.structure.guidelines,
            supplements: plan.structure.supplements,
            freeMeals: plan.structure.freeMeals ?? null,
            meals: plan.structure.meals.map((meal) => ({
              slot: meal.slot,
              guidance: meal.guidance,
              options: (meal.options ?? []).map((option) => ({
                title: option.title,
                totals: {
                  energyKcal: Math.round(option.totals.energyKcal),
                  proteinG: Math.round(option.totals.proteinG),
                  carbsG: Math.round(option.totals.carbsG),
                  fatG: Math.round(option.totals.fatG),
                },
                items: option.items.map((item) => ({
                  name: item.name,
                  grams: item.grams,
                  ...(item.units === undefined ? {} : { units: item.units, unit: item.unit }),
                })),
              })),
            })),
          }
        : null,
      last7Days: [...byDay.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, totals]) => ({
          day,
          energyKcal: Math.round(totals.energyKcal),
          proteinG: Math.round(totals.proteinG),
          meals: totals.meals,
        })),
      today: plan
        ? nutritionToday({
            date: today,
            trainingDay: (await trainingDatesOf(tx, userId, today)).has(today),
            raceDay,
            plan: plan.structure,
            logs: logs.filter((log) => log.confirmed && log.loggedOn === today),
          })
        : null,
      raceFueling: plan ? await this.raceFueling(tx, userId, plan.structure, today, raceDay) : null,
      outlook: plan ? await this.outlook(tx, userId, plan.structure, today) : null,
    };
  }

  private async outlook(
    tx: TenantTransaction,
    userId: string,
    plan: Pick<NutritionPlanStructure, 'trainingDay' | 'restDay' | 'energyAdjustmentKcal'>,
    today: string,
  ) {
    const { biologicalSex: sex, ageYears, heightCm } = await this.identity(tx, userId, today);
    const weightKg = (await this.body(tx, userId))['WEIGHT']?.latest;
    if (!sex || !ageYears || !heightCm || !weightKg) return null;
    const [training] = await tx
      .select({ structure: trainingPlans.structure })
      .from(trainingPlans)
      .where(and(eq(trainingPlans.userId, userId), eq(trainingPlans.status, 'ACTIVE')));
    return weightOutlook(
      { sex, ageYears, heightCm, weightKg },
      training?.structure ?? { sessions: [] },
      plan,
    );
  }

  private async raceFueling(
    tx: TenantTransaction,
    userId: string,
    plan: { trainingDay: DailyTargets; restDay: DailyTargets },
    today: string,
    day: RaceDay | null,
  ) {
    const [row] = await tx
      .select({
        raceName: studentRaces.details,
        raceDate: studentRaces.raceDate,
        stage: raceFuelingProtocols.stage,
        protocol: raceFuelingProtocols.protocol,
      })
      .from(raceFuelingProtocols)
      .innerJoin(studentRaces, eq(studentRaces.id, raceFuelingProtocols.raceId))
      .where(
        and(
          eq(raceFuelingProtocols.userId, userId),
          eq(raceFuelingProtocols.status, 'ACTIVE'),
          eq(studentRaces.status, 'ACTIVE'),
          gte(studentRaces.raceDate, today),
        ),
      )
      .orderBy(desc(raceFuelingProtocols.stage), desc(raceFuelingProtocols.version))
      .limit(1);
    if (!row) return null;
    return {
      race: row.raceName.name,
      raceDate: row.raceDate,
      stage: row.stage,
      targetsPerHour: row.protocol.targets,
      ergogenics: row.protocol.ergogenics.map((e) => ({
        kind: e.kind,
        dose: e.dose,
        timing: e.timing,
      })),
      steps: row.protocol.steps.map((step) => ({
        phase: step.phase,
        when: step.when,
        instruction: step.instruction,
      })),
      today: day
        ? {
            kind: day.kind,
            targets: targetsForDay(plan, day.kind === 'CARB_LOADING' ? 'REST' : 'TRAINING', day),
          }
        : null,
    };
  }

  private async body(tx: TenantTransaction, userId: string) {
    const rows = await tx
      .select({
        kind: bodyMeasurements.kind,
        value: bodyMeasurements.value,
        measuredOn: bodyMeasurements.measuredOn,
      })
      .from(bodyMeasurements)
      .where(eq(bodyMeasurements.userId, userId))
      .orderBy(desc(bodyMeasurements.measuredOn));
    const byKind: Record<string, { latest: number; on: string; previous: number | null }> = {};
    for (const row of rows) {
      const entry = byKind[row.kind];
      if (!entry) byKind[row.kind] = { latest: row.value, on: row.measuredOn, previous: null };
      else if (entry.previous === null) entry.previous = row.value;
    }
    return byKind;
  }

  private async bodyComposition(tx: TenantTransaction, userId: string, healthAllowed: boolean) {
    if (!healthAllowed) return null;
    const rows = await tx
      .select({ assessedOn: bodyAssessments.assessedOn, result: bodyAssessments.result })
      .from(bodyAssessments)
      .where(eq(bodyAssessments.userId, userId))
      .orderBy(desc(bodyAssessments.assessedOn), desc(bodyAssessments.createdAt))
      .limit(2);
    const [latest, previous] = rows;
    if (!latest) return null;
    const physique = latest.result.physique;
    return {
      assessedOn: latest.assessedOn,
      bodyFatRangePercent: latest.result.bodyFatRange,
      confidence: latest.result.confidence,
      comparisonWithPrevious: latest.result.comparison?.summary ?? null,
      observations: latest.result.observationsForProfessional,
      previousBodyFatRangePercent: previous?.result.bodyFatRange ?? null,
      muscleGroups: physique?.muscleGroups ?? [],
      posture: (physique?.posture ?? []).filter((p) => p.degree !== 'NONE_VISIBLE'),
      symmetry: physique?.symmetry ?? null,
      strengths: physique?.strengths ?? [],
      attentionPoints: physique?.attentionPoints ?? [],
    };
  }

  private async adherence(tx: TenantTransaction, userId: string, today: string) {
    const since = shiftDate(today, -ADHERENCE_DAYS);
    const scheduled = await tx
      .select({ status: scheduledSessions.status, priority: planSessions.priority })
      .from(scheduledSessions)
      .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
      .where(
        and(
          eq(scheduledSessions.userId, userId),
          gte(scheduledSessions.scheduledOn, since),
          lte(scheduledSessions.scheduledOn, today),
        ),
      );
    const done = scheduled.filter((s) => s.status === 'DONE' || s.status === 'PARTIAL').length;
    const key = scheduled.filter((s) => s.priority === 'KEY');
    return {
      windowDays: ADHERENCE_DAYS,
      planned: scheduled.length,
      done,
      missed: scheduled.filter((s) => s.status === 'MISSED').length,
      rate: scheduled.length > 0 ? Math.round((done / scheduled.length) * 100) / 100 : null,
      keySessionsPlanned: key.length,
      keySessionsDone: key.filter((s) => s.status === 'DONE' || s.status === 'PARTIAL').length,
    };
  }

  private async observations(
    tx: TenantTransaction,
    userId: string,
    today: string,
    healthAllowed: boolean,
  ) {
    const from = shiftDate(today, -OBSERVATION_DAYS);
    const rows = await tx
      .select()
      .from(studentReports)
      .where(and(eq(studentReports.userId, userId), gte(studentReports.onDate, from)))
      .orderBy(desc(studentReports.recordedAt))
      .limit(OBSERVATION_LIMIT);
    const items = [];
    for (const row of rows.reverse()) {
      items.push({
        date: row.onDate,
        kind: row.kind,
        score: row.score,
        value: row.valueNum,
        phase: row.phase,
        source: row.source,
        ...(healthAllowed && row.note ? { note: await this.cipher.decryptHealth(row.note) } : {}),
      });
    }
    return { items };
  }

  private async commitments(tx: TenantTransaction, userId: string) {
    const rows = await tx
      .select()
      .from(studentCommitments)
      .where(eq(studentCommitments.userId, userId))
      .orderBy(desc(studentCommitments.createdOn))
      .limit(COMMITMENT_LIMIT);
    return {
      items: rows.map((r) => ({
        source: r.source,
        text: r.text,
        status: r.status,
        createdOn: r.createdOn,
        dueOn: r.dueOn,
        ...(r.evidence ? { evidence: r.evidence } : {}),
      })),
    };
  }

  private async outreach(tx: TenantTransaction, userId: string) {
    const rows = await tx
      .select()
      .from(agentOutreaches)
      .where(eq(agentOutreaches.userId, userId))
      .orderBy(desc(agentOutreaches.sentAt))
      .limit(OUTREACH_LIMIT);
    return {
      items: rows.map((r) => ({
        kind: r.kind,
        level: r.level,
        strategy: r.strategy,
        sentAt: r.sentAt.toISOString(),
        respondedAfterHours: r.respondedAt
          ? Math.max(0, Math.round((r.respondedAt.getTime() - r.sentAt.getTime()) / 3_600_000))
          : null,
      })),
    };
  }

  private async dayDigests(tx: TenantTransaction, userId: string, today: string) {
    const from = shiftDate(today, -DIGEST_DAYS);
    const rows = await tx
      .select({ date: studentDayDigests.onDate, digest: studentDayDigests.digest })
      .from(studentDayDigests)
      .where(and(eq(studentDayDigests.userId, userId), gte(studentDayDigests.onDate, from)))
      .orderBy(asc(studentDayDigests.onDate));
    return { days: rows.map((r) => ({ date: r.date, ...r.digest })) };
  }

  private async conversation(
    tx: TenantTransaction,
    userId: string,
    now: Date,
    healthAllowed: boolean,
  ) {
    if (!healthAllowed) return { turns: [] };
    const rows = await tx
      .select({
        direction: conversations.direction,
        content: conversations.content,
        at: conversations.createdAt,
      })
      .from(conversations)
      .where(
        and(
          eq(conversations.userId, userId),
          eq(conversations.mirror, false),
          gte(conversations.createdAt, new Date(now.getTime() - CONVERSATION_DAYS * DAY_MS)),
        ),
      )
      .orderBy(desc(conversations.createdAt))
      .limit(CONVERSATION_TURNS);
    const turns = [];
    for (const row of rows.reverse()) {
      const text = (await this.cipher.decryptText(row.content)).slice(0, TURN_CHARS);
      if (row.direction !== 'INBOUND' && hasToolMarkup(text)) continue;
      turns.push({
        from: row.direction === 'INBOUND' ? 'student' : 'coach',
        at: row.at.toISOString(),
        agoMinutes: Math.max(0, Math.round((now.getTime() - row.at.getTime()) / 60_000)),
        text,
      });
    }
    return { turns };
  }

  private async safety(tx: TenantTransaction, userId: string, healthAllowed: boolean) {
    const signals = await tx
      .select({
        kind: safetyEvents.kind,
        severity: safetyEvents.severity,
        scope: safetyEvents.scope,
      })
      .from(safetyEvents)
      .where(and(eq(safetyEvents.userId, userId), eq(safetyEvents.status, 'ACTIVE')));
    if (!healthAllowed) {
      return { activeSignals: signals, healthConsent: false, healthRecords: [] };
    }
    const records = await tx
      .select({ kind: studentHealthRecords.kind, payload: studentHealthRecords.payload })
      .from(studentHealthRecords)
      .where(
        and(
          eq(studentHealthRecords.userId, userId),
          eq(studentHealthRecords.status, 'ACTIVE'),
          ne(studentHealthRecords.kind, 'MENSTRUAL_CYCLE'),
        ),
      );
    const healthRecords = [];
    for (const record of records) {
      const payload = healthRecordPayloadSchema.safeParse(
        JSON.parse(await this.cipher.decryptHealth(record.payload)),
      );
      if (payload.success) healthRecords.push({ kind: record.kind, ...payload.data });
    }
    return { activeSignals: signals, healthConsent: true, healthRecords };
  }

  private async recentDecisions(tx: TenantTransaction, userId: string) {
    return tx
      .select({
        actionType: coachingProposals.actionType,
        verdict: coachingDecisions.verdict,
        expectedOutcome: coachingProposals.expectedOutcome,
        decidedAt: coachingDecisions.createdAt,
      })
      .from(coachingDecisions)
      .innerJoin(coachingProposals, eq(coachingProposals.id, coachingDecisions.proposalId))
      .where(eq(coachingDecisions.userId, userId))
      .orderBy(desc(coachingDecisions.createdAt))
      .limit(10);
  }

  private async followUp(tx: TenantTransaction, userId: string, { today, timezone }: ReadClock) {
    const [review] = await tx
      .select({
        weekStart: weeklyReviews.weekStart,
        status: weeklyReviews.status,
        record: weeklyReviews.record,
        createdAt: weeklyReviews.createdAt,
      })
      .from(weeklyReviews)
      .where(
        and(
          eq(weeklyReviews.userId, userId),
          gte(weeklyReviews.weekStart, shiftDate(today, -FOLLOW_UP_DAYS)),
        ),
      )
      .orderBy(desc(weeklyReviews.weekStart))
      .limit(1);
    return review ? reviewSlice(review, today, timezone) : null;
  }

  private async cycle(
    tx: TenantTransaction,
    userId: string,
    today: string,
    healthAllowed: boolean,
  ) {
    if (!healthAllowed || !(await hasCycleConsent(tx, userId))) return null;
    return cycleView(await loadCycleStarts(tx, this.cipher, userId), today);
  }
}
