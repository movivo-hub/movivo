import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import type {
  CoachedModality,
  CoachingAction,
  EditProtocolRequest,
  NutritionPlanStructure,
  PlanStatus,
  ProtocolReview,
  TrainingPlanStructure,
} from '@movivo/shared';

import { isBlocking, type Violation } from '../../core/agents/agent-task';
import { nutritionPlans, planSessions, trainingPlans } from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { studentNow } from '../../core/time/student-clock';
import type { CatalogExercise } from '../catalog/exercises/exercise-catalog';
import { ExerciseCatalogProvider } from '../catalog/exercises/exercise-catalog-provider.service';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { StudentStateReader } from '../student-state/student-state.reader';
import { withPaceReferences } from './calc/pace-reference';
import { checkTrainingPlan } from './calc/plan-check';
import { mondayOf } from './calc/week-planner';
import {
  levelOf,
  nutritionInputOf,
  paceReferenceContextOf,
  planCheckContextOf,
  scheduleContextOf,
  selectCardioCandidates,
  teamExerciseChoices,
  viableStrengthExercises,
  withCatalogNames,
} from './inputs';
import { PLAN_STATE_SLICES, todayIn } from './plan-generation.service';
import {
  goalStrategyOf,
  insertPlanSessions,
  baseWeekOf,
  latestTrainingWeek,
  scheduleWeek,
} from './plan-publisher.service';
import { planStartOn, trainedAround } from './plan-start';
import { nextDeliveredVersion } from './plan-versions';
import { parseStateView, type StateView } from './state-view';
import { outputLanguageViolations } from './tasks/common';
import { FoodCandidatesService } from '../nutrition/food-candidates.service';
import {
  foodIdsOf,
  nutritionEditValidators,
  nutritionTask,
  rebuildNutrition,
} from './tasks/nutrition';

export type PublishPlanAction = Extract<
  CoachingAction,
  { type: 'PUBLISH_TRAINING_PLAN' | 'PUBLISH_NUTRITION_PLAN' }
>;

export function isPublishPlanAction(action: CoachingAction): action is PublishPlanAction {
  return action.type === 'PUBLISH_TRAINING_PLAN' || action.type === 'PUBLISH_NUTRITION_PLAN';
}

export function protocolKindOf(action: PublishPlanAction): 'TRAINING' | 'NUTRITION' {
  return action.type === 'PUBLISH_TRAINING_PLAN' ? 'TRAINING' : 'NUTRITION';
}

export type ValidatedProtocol =
  | { kind: 'TRAINING'; structure: TrainingPlanStructure; advisories?: string[] }
  | { kind: 'NUTRITION'; structure: NutritionPlanStructure; advisories?: string[] };

@Injectable()
export class ProtocolReviewService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly stateReader: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly catalog: ExerciseCatalogProvider,
    private readonly foods: FoodCandidatesService,
  ) {}

  exerciseNames(ids: readonly string[]): Record<string, string> {
    const names: Record<string, string> = {};
    for (const id of ids) {
      const found = this.catalog.getById(id);
      if (found) names[id] = found.name;
    }
    return names;
  }

  async swapOptions(userId: string, now: Date = new Date()) {
    const { view } = await this.readState(userId, now);
    return viableStrengthExercises(view, levelOf(view, 'STRENGTH'), this.catalog.getAll())
      .map((e) => ({ id: e.id, name: e.name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }

  async activeAction(
    userId: string,
    kind: 'TRAINING' | 'NUTRITION',
  ): Promise<PublishPlanAction | null> {
    const table = kind === 'TRAINING' ? trainingPlans : nutritionPlans;
    const [active] = await this.db.runAsSystem((tx) =>
      tx
        .select({ id: table.id })
        .from(table)
        .where(and(eq(table.userId, userId), eq(table.status, 'ACTIVE'))),
    );
    if (!active) return null;
    return kind === 'TRAINING'
      ? { type: 'PUBLISH_TRAINING_PLAN', planId: active.id }
      : { type: 'PUBLISH_NUTRITION_PLAN', planId: active.id };
  }

  async view(
    userId: string,
    action: PublishPlanAction,
    canEdit: boolean,
    now: Date = new Date(),
    amend = false,
  ): Promise<ProtocolReview> {
    const kind = protocolKindOf(action);
    const plan = await this.plan(userId, action);
    const strategy = await this.strategyOf(userId, plan.goalId);
    const { view, today, clock } = await this.readState(userId, now);
    const base = {
      planId: plan.id,
      version:
        plan.deliveredVersion ??
        (await this.db.runAsSystem((tx) =>
          nextDeliveredVersion(tx, userId, kind === 'TRAINING' ? 'training' : 'nutrition'),
        )),
      status: plan.status as PlanStatus,
      editable: canEdit && plan.status === (amend ? 'ACTIVE' : 'DRAFT'),
      strategy: strategy
        ? {
            title: strategy.title,
            modalityFocus: strategy.modalityFocus,
            energyStrategy: strategy.energyStrategy,
            studentMessage: strategy.studentMessage,
          }
        : null,
      startsOn: plan.status === 'ACTIVE' ? plan.startsOn : today,
    };
    if (kind === 'NUTRITION') {
      const structure = plan.structure as NutritionPlanStructure;
      const [allowed, inPlan] = await Promise.all([
        this.foods.forStudent(userId, view.dietaryRestrictions),
        this.foods.byIds(foodIdsOf(structure)),
      ]);
      const foodOptions = [...new Map([...inPlan, ...allowed].map((f) => [f.id, f])).values()]
        .map(({ id, name, category, energyKcal, proteinG, carbsG, fatG }) => ({
          id,
          name,
          category,
          energyKcal,
          proteinG,
          carbsG,
          fatG,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      return { kind, ...base, structure, foodOptions };
    }
    const structure = plan.structure as TrainingPlanStructure;
    const schedule = scheduleContextOf(
      view,
      (await this.methodology.publishedOf('HYBRID'))?.parameters,
      (await this.methodology.publishedOf('RUNNING'))?.parameters,
    );
    const from =
      plan.status === 'ACTIVE'
        ? today
        : planStartOn(clock, (await this.activeAction(userId, 'TRAINING')) !== null);
    const weekStart = mondayOf(from);
    const trained = await this.db.runAsSystem((tx) =>
      trainedAround(tx, userId, { weekStart, today, from }),
    );
    const week = scheduleWeek(structure, schedule, weekStart, from, trained);
    const byKey = new Map(structure.sessions.map((s) => [s.key, s]));
    const model = baseWeekOf(structure, schedule, weekStart);
    return {
      kind,
      ...base,
      startsOn: plan.status === 'ACTIVE' ? plan.startsOn : from,
      structure,
      weekModel: {
        sessions: model.sessions.map((s) => ({
          weekday: s.weekday,
          slot: s.slot,
          sessionKey: s.planSessionKey,
          occurrence: s.occurrence,
        })),
        dropped: model.dropped.map((d) => ({
          sessionKey: d.planSessionKey,
          occurrence: d.occurrence,
          reason: d.reason,
        })),
      },
      weekPreview: {
        weekStart,
        startsOn: from,
        sessions: week.assignments.flatMap((a) => {
          const session = byKey.get(a.planSessionKey);
          return session
            ? [
                {
                  date: a.date,
                  slot: a.slot,
                  sessionKey: a.planSessionKey,
                  occurrence: a.occurrence,
                  title: session.title,
                  modality: session.content.modality,
                  priority: session.priority,
                },
              ]
            : [];
        }),
        dropped: week.dropped.map((d) => ({
          sessionKey: d.planSessionKey,
          title: byKey.get(d.planSessionKey)?.title ?? d.planSessionKey,
          reason: d.reason,
        })),
      },
      exerciseOptions: exerciseOptionsOf(teamExerciseChoices(this.catalog.getAll())),
    };
  }

  async validate(
    userId: string,
    action: PublishPlanAction,
    request: EditProtocolRequest,
    now: Date = new Date(),
    amend = false,
  ): Promise<ValidatedProtocol> {
    if (request.kind !== protocolKindOf(action)) {
      throw new BadRequestException('A edição não corresponde ao tipo de protocolo do caso.');
    }
    const plan = await this.plan(userId, action);
    if (plan.status !== (amend ? 'ACTIVE' : 'DRAFT')) {
      throw new ConflictException(
        amend
          ? 'O protocolo ativo mudou. Recarregue a tela.'
          : 'O protocolo não está mais em revisão.',
      );
    }
    const { view, today, slices } = await this.readState(userId, now);

    if (request.kind === 'TRAINING') {
      const original = plan.structure as TrainingPlanStructure;
      const focus = [...original.modalityPriorities]
        .sort((a, b) => a.priority - b.priority)
        .map((p) => p.modality as CoachedModality);
      const runningParameters = (await this.methodology.publishedOf('RUNNING'))?.parameters;
      const checkContext = planCheckContextOf(
        view,
        focus,
        (await this.methodology.publishedOf('HYBRID'))?.parameters,
        runningParameters,
        today,
      );
      const violations = [
        ...this.strengthViolations(request.structure, view),
        ...checkTrainingPlan(request.structure, checkContext),
        ...outputLanguageViolations(request.structure),
      ];
      rejectIfAny(violations);
      const catalog = this.catalog.getAll();
      return {
        kind: 'TRAINING',
        ...advisoriesOf(violations),
        structure: withPaceReferences(
          {
            ...request.structure,
            sessions: withCatalogNames(request.structure.sessions, catalog),
          },
          paceReferenceContextOf(view, runningParameters),
        ),
      };
    }

    const doc = await this.methodology.publishedOf('NUTRITION');
    if (!doc) throw new ConflictException('A metodologia de nutrição não está publicada.');
    const strategy = await this.strategyOf(userId, plan.goalId);
    const base = nutritionInputOf(view, doc.parameters, {
      strategy: request.structure.strategy,
      week: await this.db.runAsSystem((tx) => latestTrainingWeek(tx, userId)),
      enduranceFocus: (strategy?.modalityFocus[0] ?? 'STRENGTH') !== 'STRENGTH',
      learnedKcal: request.structure.energyAdjustmentKcal ?? 0,
    });
    if (!base) {
      throw new ConflictException('Faltam dados do aluno para conferir o plano alimentar.');
    }
    const input = {
      ...base,
      foods: await this.foods.byIds(foodIdsOf(request.structure)),
    };
    const context = { state: slices, methodology: { NUTRITION: doc.parameters } };
    const violations: Violation[] = [];
    for (const validator of nutritionEditValidators) {
      violations.push(...(await validator(input, request.structure, context)));
    }
    const rebuilt = rebuildNutrition(request.structure, input);
    violations.push(...rebuilt.violations);
    rejectIfAny(violations);
    return { kind: 'NUTRITION', ...advisoriesOf(violations), structure: rebuilt.structure };
  }

  async replaceDraft(
    tx: TenantTransaction,
    userId: string,
    action: PublishPlanAction,
    edited: ValidatedProtocol,
  ): Promise<void> {
    if (edited.kind === 'TRAINING') {
      const updated = await tx
        .update(trainingPlans)
        .set({ structure: edited.structure })
        .where(
          and(
            eq(trainingPlans.id, action.planId),
            eq(trainingPlans.userId, userId),
            eq(trainingPlans.status, 'DRAFT'),
          ),
        )
        .returning({ id: trainingPlans.id });
      if (updated.length === 0)
        throw new ConflictException('O protocolo não está mais em revisão.');
      await tx.delete(planSessions).where(eq(planSessions.planId, action.planId));
      await insertPlanSessions(tx, userId, action.planId, edited.structure.sessions);
      return;
    }
    const updated = await tx
      .update(nutritionPlans)
      .set({ structure: edited.structure })
      .where(
        and(
          eq(nutritionPlans.id, action.planId),
          eq(nutritionPlans.userId, userId),
          eq(nutritionPlans.status, 'DRAFT'),
        ),
      )
      .returning({ id: nutritionPlans.id });
    if (updated.length === 0) throw new ConflictException('O protocolo não está mais em revisão.');
  }

  private strengthViolations(structure: TrainingPlanStructure, view: StateView): Violation[] {
    const level = levelOf(view, 'STRENGTH');
    const catalog = this.catalog.getAll();
    const automatic = new Set([
      ...viableStrengthExercises(view, level, catalog).map((e) => e.id),
      ...selectCardioCandidates(view, level, catalog).map((e) => e.id),
    ]);
    const choices = new Map(teamExerciseChoices(catalog).map((e) => [e.id, e]));
    const violations: Violation[] = [];
    structure.sessions.forEach((session, si) => {
      if (session.content.modality !== 'STRENGTH') return;
      session.content.exercises.forEach((exercise, ei) => {
        const path = `sessions.${si}.content.exercises.${ei}`;
        const found = choices.get(exercise.exerciseId);
        if (!found) {
          violations.push({
            path: `${path}.exerciseId`,
            message: `"${exercise.name}" não existe no catálogo de exercícios`,
          });
          return;
        }
        if (!automatic.has(found.id)) {
          violations.push({
            path: `${path}.exerciseId`,
            message: `"${found.name}" está fora da lista automática do aluno (local, nível, restrições ou rejeição) e foi mantido por escolha da equipe`,
            severity: 'ADVISORY',
          });
        }
        if ((found.measurement ?? 'REPS') === 'DURATION' && exercise.reps) {
          violations.push({
            path: `${path}.reps`,
            message: `"${found.name}" é prescrito por tempo`,
          });
        } else if ((found.measurement ?? 'REPS') === 'REPS' && exercise.durationSeconds) {
          violations.push({
            path: `${path}.durationSeconds`,
            message: `"${found.name}" é prescrito por repetições`,
          });
        }
      });
    });
    return violations;
  }

  private async readState(userId: string, now: Date) {
    const slices = [...new Set([...PLAN_STATE_SLICES, ...nutritionTask.state])];
    const state = await this.stateReader.read(userId, slices, now);
    const view = parseStateView(state.slices as Record<string, unknown>);
    const timezone = (state.slices.identity as { timezone?: string | null } | undefined)?.timezone;
    return {
      view,
      slices: state.slices as Record<string, unknown>,
      today: todayIn(timezone ?? null, now),
      clock: studentNow(now, timezone),
    };
  }

  private async plan(userId: string, action: PublishPlanAction) {
    const table = action.type === 'PUBLISH_TRAINING_PLAN' ? trainingPlans : nutritionPlans;
    const [plan] = await this.db.runAsSystem((tx) =>
      tx
        .select({
          id: table.id,
          version: table.version,
          deliveredVersion: table.deliveredVersion,
          status: table.status,
          goalId: table.goalId,
          startsOn: table.startsOn,
          structure: table.structure,
        })
        .from(table)
        .where(and(eq(table.id, action.planId), eq(table.userId, userId))),
    );
    if (!plan) throw new ConflictException('O protocolo deste caso não existe mais.');
    return plan;
  }

  private strategyOf(userId: string, goalId: string | null) {
    return goalId ? this.db.runAsSystem((tx) => goalStrategyOf(tx, userId, goalId)) : null;
  }
}

export function exerciseOptionsOf(
  exercises: readonly Pick<
    CatalogExercise,
    'id' | 'name' | 'measurement' | 'muscleGroups' | 'equipment'
  >[],
): Extract<ProtocolReview, { kind: 'TRAINING' }>['exerciseOptions'] {
  return exercises
    .map((e) => ({
      id: e.id,
      name: e.name,
      measurement: e.measurement ?? 'REPS',
      muscleGroups: [...e.muscleGroups],
      equipment: [...e.equipment],
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

function advisoriesOf(violations: readonly Violation[]): { advisories?: string[] } {
  const advisories = violations.filter((v) => !isBlocking(v)).map((v) => v.message);
  return advisories.length > 0 ? { advisories } : {};
}

export function rejectIfAny(violations: readonly Violation[]): void {
  const blocking = violations.filter(isBlocking);
  if (blocking.length === 0) return;
  throw new BadRequestException({
    code: 'PROTOCOL_INVALID',
    message: 'O protocolo editado não passou na conferência.',
    issues: blocking.slice(0, 20).map((v) => ({ path: v.path, message: v.message })),
  });
}
