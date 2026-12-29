import { Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, isNull } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';

import { sessionLoad, type CoachingProposal, type StudentPreference } from '@movivo/shared';

import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import {
  bodyMeasurements,
  dailyCheckIns,
  executionSets,
  nutritionPlans,
  planSessions,
  sessionExecutions,
  studentPreferences,
  studentProfiles,
  trainingPlans,
} from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { ExerciseCatalogProvider } from '../catalog/exercises/exercise-catalog-provider.service';
import { DecisionExecutor } from '../coaching/decision/decision-executor.service';
import { DomainEventRecorder } from '../domain-events/domain-event-recorder';
import { FOOD_CHANGE_DOMAIN, planMentionsFood, planOffersAllergen } from '../planning/food-change';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { addDays } from '../planning/calc/week-planner';
import { todayIn } from '../planning/plan-generation.service';
import { fold } from '../planning/tasks/common';
import { CommitmentService } from '../student-state/commitment.service';
import {
  CONTACT_DOMAIN,
  MESSAGE_VOLUME,
  NUTRITION_FOLLOW_UP,
} from '../student-state/contact-preferences';
import { FoodAllergyService } from '../student-state/food-allergy.service';
import { StudentStateReader } from '../student-state/student-state.reader';
import { saveDailyCheckIn } from '../training/daily-check-in';
import { cameFromChat } from '../training/workout-log';
import { WorkoutLogService } from '../training/workout-log.service';
import { DomainCommands } from './domain-commands.service';
import { KEEP_ORDER_AFTER_MISS } from '../student-state/onboarding-projection';
import {
  recordUpdateTask,
  type FoodOperation,
  type RecordOperation,
  type RecordUpdateInput,
} from './record-update-task';

const WORKOUT_WINDOW_DAYS = 14;
const MAX_WORKOUTS = 8;

export interface RecordUpdateResult {
  status: 'EXECUTED' | 'ASKED' | 'INFORMED';
  reply: string;
  unsupported: string | null;
}

export const RECORD_UPDATE_UNCLEAR_MESSAGE =
  'Quero corrigir isso para você, mas não consegui identificar exatamente o quê. Me diga qual registro (o treino e o exercício, o check-in ou o dado do cadastro) e o valor certo, em números.';

export function unsupportedMessage(_what: string): string {
  return 'Essa mudança eu não consigo fazer direto por aqui, então passei o seu pedido para a equipe da MOVIVO, que ajusta e te avisa.';
}

const num = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function setLabel(set: { reps: number | null; loadKg: number | null }): string {
  const load = set.loadKg !== null ? `${num(set.loadKg)} kg` : null;
  const reps = set.reps !== null ? `${num(set.reps)} repetições` : null;
  return [load, reps].filter(Boolean).join(' × ') || 'sem registro';
}

const CHECKIN_LABELS = {
  energy: 'disposição',
  sleep: 'sono',
  soreness: 'corpo',
  mood: 'ânimo',
  stress: 'tranquilidade',
} as const;
const NUTRITION_LABELS = { ON_TRACK: 'dentro do plano', PARTIAL: 'em parte', OFF: 'fora do plano' };
const RESTRICTION_LABELS: Record<
  Extract<RecordOperation, { type: 'DIETARY_RESTRICTION' }>['restriction'],
  string
> = {
  VEGETARIAN: 'alimentação vegetariana',
  VEGAN: 'alimentação vegana',
  LACTOSE_FREE: 'sem lactose',
  GLUTEN_FREE: 'sem glúten',
  HALAL: 'halal',
  KOSHER: 'kosher',
  OTHER: 'restrição alimentar',
};
const CONTACT_LABELS = {
  FEWER:
    'Vou te mandar menos mensagens, e mais curtas: ficam o link nos dias de treino, a conversa de domingo e as respostas ao que você mandar',
  NORMAL: 'Volto a te acompanhar no ritmo de antes',
  OFF: 'Não pergunto mais sobre a sua alimentação. Quando quiser voltar, é só me dizer',
  ON: 'Volto a acompanhar a sua alimentação com você',
};
const COOKING_LABELS = { NONE: 'não cozinha', BASIC: 'cozinha o básico', GOOD: 'cozinha bem' };

export const FOOD_PLAN_REBUILD_MESSAGE =
  'Vou ajustar o seu plano alimentar com isso e te mando o PDF novo por aqui assim que ficar pronto.';
export const FOOD_PLAN_UNCHANGED_MESSAGE =
  'O seu plano alimentar atual não tem isso, então ele continua igual. Já vale para as próximas sugestões e para os próximos planos.';
export const FOOD_CONTEXT_MESSAGE =
  'Isso já vale para as próximas sugestões e para o seu próximo plano alimentar. Se quiser trocar algo do cardápio atual, é só me pedir.';

const enumerate = new Intl.ListFormat('pt-BR');
export const leaveOutMessage = (foods: readonly string[]) =>
  `Até ele chegar, não coma nada com ${enumerate.format(foods)}, mesmo que apareça no plano de agora.`;

export type FoodChange =
  | { kind: 'RESTRICTION'; label: string }
  | { kind: 'ALLERGY'; food: string }
  | { kind: 'DISLIKE'; food: string };

export function foodChangeOf(operation: RecordOperation): FoodChange | null {
  if (operation.type === 'DIETARY_RESTRICTION') {
    return {
      kind: 'RESTRICTION',
      label: operation.description ?? RESTRICTION_LABELS[operation.restriction],
    };
  }
  if (operation.type === 'FOOD_ALLERGY') return { kind: 'ALLERGY', food: operation.allergen };
  if (operation.type === 'FOOD_PREFERENCE' && operation.value === 'DISLIKES') {
    return { kind: 'DISLIKE', food: operation.food };
  }
  return null;
}

function changeText(change: FoodChange): string {
  if (change.kind === 'RESTRICTION') return `passou a seguir ${change.label}`;
  return `${change.kind === 'ALLERGY' ? 'não pode comer' : 'não come'} ${change.food}`;
}

function touchesPlan(change: FoodChange, planStructure: unknown): boolean {
  if (change.kind === 'RESTRICTION') return true;
  return change.kind === 'ALLERGY'
    ? planOffersAllergen(planStructure, change.food)
    : planMentionsFood(planStructure, change.food);
}

export function foodChangesToApply(
  changes: readonly FoodChange[],
  planStructure: unknown,
): string[] {
  if (planStructure === null || planStructure === undefined) return [];
  return changes.filter((change) => touchesPlan(change, planStructure)).map(changeText);
}

export function foodPreferenceKey(food: string): string {
  const slug = fold(food)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `food:${slug}`;
}

const proposal = (action: CoachingProposal['action'], rationale: string): CoachingProposal => ({
  action,
  rationale: [rationale],
  evidence: [],
  assumptions: [],
  uncertainty: 'LOW',
  expectedOutcome: 'O registro do aluno reflete o que ele informou.',
});

interface Snapshot {
  input: Omit<RecordUpdateInput, 'message'>;
  executionIds: Map<string, string>;
  weightIds: Map<string, string>;
}

@Injectable()
export class RecordUpdateService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly runner: AgentRunner,
    private readonly state: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly executor: DecisionExecutor,
    private readonly commands: DomainCommands,
    private readonly catalog: ExerciseCatalogProvider,
    private readonly events: DomainEventRecorder,
    private readonly workouts: WorkoutLogService,
    private readonly commitments: CommitmentService,
    private readonly allergies: FoodAllergyService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RecordUpdateService.name);
  }

  async handle(userId: string, text: string, now: Date = new Date()): Promise<RecordUpdateResult> {
    const snapshot = await this.snapshot(userId, now);
    let output;
    try {
      output = (
        await this.runner.run(
          recordUpdateTask,
          { message: text, ...snapshot.input },
          {
            userId,
            sources: {
              methodology: (domains) => this.methodology.render(domains),
              state: (slices) => this.state.read(userId, slices, now),
            },
          },
        )
      ).output;
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn({ userId, taskId: error.taskId }, 'pedido de atualização sem saída válida');
      return { status: 'ASKED', reply: RECORD_UPDATE_UNCLEAR_MESSAGE, unsupported: null };
    }

    const lines: string[] = [];
    let contextChanged = false;
    const foodChanges: FoodChange[] = [];
    for (const operation of output.operations) {
      const line = await this.apply(userId, operation, snapshot);
      if (!line) continue;
      lines.push(line);
      const change = foodChangeOf(operation);
      if (change) foodChanges.push(change);
      if (change || operation.type === 'FOOD_PREFERENCE') contextChanged = true;
    }
    const foodPlan =
      foodChanges.length > 0 ? await this.requestFoodRebuild(userId, foodChanges) : null;
    this.logger.info(
      {
        userId,
        event: 'records_updated_by_chat',
        operations: output.operations.map((o) => o.type),
        applied: lines.length,
      },
      'registros atualizados a pedido do aluno',
    );

    const blocks: string[] = [];
    if (lines.length > 0) {
      blocks.push(`Pronto, atualizei:\n${lines.map((line) => `- ${line}`).join('\n')}`);
      if (foodPlan === 'REBUILD') {
        const forbidden = foodChanges.flatMap((c) => (c.kind === 'ALLERGY' ? [c.food] : []));
        blocks.push(
          [
            FOOD_PLAN_REBUILD_MESSAGE,
            ...(forbidden.length > 0 ? [leaveOutMessage(forbidden)] : []),
          ].join(' '),
        );
      } else if (foodPlan === 'UNCHANGED') blocks.push(FOOD_PLAN_UNCHANGED_MESSAGE);
      else if (contextChanged) blocks.push(FOOD_CONTEXT_MESSAGE);
    }
    if (output.clarification) blocks.push(output.clarification);
    if (output.unsupported) blocks.push(unsupportedMessage(output.unsupported));
    if (blocks.length === 0) blocks.push(RECORD_UPDATE_UNCLEAR_MESSAGE);
    return {
      status: lines.length > 0 ? 'EXECUTED' : output.unsupported ? 'INFORMED' : 'ASKED',
      reply: blocks.join('\n---\n'),
      unsupported: output.unsupported,
    };
  }

  async recordWeight(
    userId: string,
    kg: number,
    now: Date = new Date(),
  ): Promise<{ status: 'EXECUTED'; reply: string | null }> {
    const snapshot = await this.snapshot(userId, now);
    const today = snapshot.input.weights.find(({ date }) => date === snapshot.input.today);
    const reply = await this.apply(
      userId,
      { type: 'WEIGHT', kg, weightRef: today?.ref ?? null },
      snapshot,
    );
    return { status: 'EXECUTED', reply };
  }

  async recordFood(
    userId: string,
    operations: readonly FoodOperation[],
    now: Date = new Date(),
  ): Promise<string[]> {
    const snapshot = await this.snapshot(userId, now);
    const recorded: string[] = [];
    for (const operation of operations) {
      if (!(await this.apply(userId, operation, snapshot))) continue;
      const change = foodChangeOf(operation);
      if (change) recorded.push(changeText(change));
      else if (operation.type === 'FOOD_PREFERENCE') recorded.push(`gosta de ${operation.food}`);
    }
    return recorded;
  }

  private async requestFoodRebuild(
    userId: string,
    changes: readonly FoodChange[],
  ): Promise<'REBUILD' | 'UNCHANGED' | null> {
    return this.db.runAsUser(userId, 'USER', async (tx) => {
      const [plan] = await tx
        .select({ structure: nutritionPlans.structure })
        .from(nutritionPlans)
        .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE')))
        .limit(1);
      if (!plan) return null;
      const toApply = foodChangesToApply(changes, plan.structure);
      if (toApply.length === 0) return 'UNCHANGED';
      await this.events.record(tx, {
        userId,
        type: 'PreferenceObserved',
        payload: { domain: FOOD_CHANGE_DOMAIN, change: toApply.join('; ').slice(0, 200) },
      });
      this.logger.info(
        { userId, event: 'nutrition_rebuild_requested_by_food_change', changes: toApply.length },
        'plano alimentar será refeito pela mudança informada no chat',
      );
      return 'REBUILD';
    });
  }

  private async snapshot(userId: string, now: Date): Promise<Snapshot> {
    const identity = (await this.state.read(userId, ['identity'], now)).slices.identity as
      { timezone?: string | null } | undefined;
    const today = todayIn(identity?.timezone ?? null, now);
    const since = addDays(today, -WORKOUT_WINDOW_DAYS);
    return this.db.runAsUser(userId, 'USER', async (tx) => {
      const executions = await tx
        .select({
          id: sessionExecutions.id,
          date: sessionExecutions.performedOn,
          modality: sessionExecutions.modality,
          rpe: sessionExecutions.rpe,
          durationMinutes: sessionExecutions.durationMinutes,
          source: sessionExecutions.source,
          title: planSessions.title,
        })
        .from(sessionExecutions)
        .leftJoin(planSessions, eq(planSessions.id, sessionExecutions.planSessionId))
        .where(and(eq(sessionExecutions.userId, userId), gte(sessionExecutions.performedOn, since)))
        .orderBy(desc(sessionExecutions.performedOn), desc(sessionExecutions.createdAt))
        .limit(MAX_WORKOUTS);
      const sets =
        executions.length > 0
          ? await tx
              .select()
              .from(executionSets)
              .where(
                and(
                  eq(executionSets.userId, userId),
                  inArray(
                    executionSets.executionId,
                    executions.map((e) => e.id),
                  ),
                ),
              )
          : [];
      const nameOf = (exerciseId: string) => this.catalog.getById(exerciseId)?.name ?? exerciseId;
      const executionIds = new Map<string, string>();
      const workouts = executions.map((execution, index) => {
        const ref = `T${index + 1}`;
        executionIds.set(ref, execution.id);
        const byExercise = new Map<string, typeof sets>();
        for (const row of sets.filter((s) => s.executionId === execution.id && s.setNumber >= 1)) {
          byExercise.set(row.exerciseId, [...(byExercise.get(row.exerciseId) ?? []), row]);
        }
        return {
          ref,
          date: execution.date,
          title: execution.title,
          modality: execution.modality,
          rpe: execution.rpe,
          durationMinutes: execution.durationMinutes,
          toldInChat: cameFromChat(execution.source),
          exercises: [...byExercise.entries()].slice(0, 24).map(([exerciseId, rows]) => ({
            exerciseId,
            name: nameOf(exerciseId),
            sets: rows
              .sort((a, b) => a.setNumber - b.setNumber)
              .slice(0, 24)
              .map((row) => ({
                setNumber: row.setNumber,
                reps: row.reps,
                loadKg: row.loadKg,
                rir: row.rir,
              })),
          })),
        };
      });

      const checkIns = await tx
        .select()
        .from(dailyCheckIns)
        .where(and(eq(dailyCheckIns.userId, userId), gte(dailyCheckIns.onDate, addDays(today, -7))))
        .orderBy(desc(dailyCheckIns.onDate))
        .limit(10);

      const weightRows = await tx
        .select({
          id: bodyMeasurements.id,
          date: bodyMeasurements.measuredOn,
          kg: bodyMeasurements.value,
        })
        .from(bodyMeasurements)
        .where(and(eq(bodyMeasurements.userId, userId), eq(bodyMeasurements.kind, 'WEIGHT')))
        .orderBy(desc(bodyMeasurements.measuredOn), desc(bodyMeasurements.createdAt))
        .limit(4);
      const weightIds = new Map<string, string>();
      const weights = weightRows.map((row, index) => {
        const ref = `P${index + 1}`;
        weightIds.set(ref, row.id);
        return { ref, date: row.date, kg: row.kg };
      });

      const [profileRow] = await tx
        .select({ profile: studentProfiles.profile })
        .from(studentProfiles)
        .where(eq(studentProfiles.userId, userId));
      const life = profileRow?.profile.lifeContext;

      const preferences = await tx
        .select({ key: studentPreferences.key, value: studentPreferences.value })
        .from(studentPreferences)
        .where(
          and(
            eq(studentPreferences.userId, userId),
            eq(studentPreferences.domain, 'FOOD'),
            isNull(studentPreferences.supersededAt),
          ),
        );

      const planExercises = await tx
        .select({ content: planSessions.content })
        .from(planSessions)
        .innerJoin(trainingPlans, eq(trainingPlans.id, planSessions.planId))
        .where(and(eq(trainingPlans.userId, userId), eq(trainingPlans.status, 'ACTIVE')));
      const known = new Map<string, string>();
      for (const row of planExercises) {
        if (row.content.modality !== 'STRENGTH') continue;
        for (const exercise of row.content.exercises) known.set(exercise.exerciseId, exercise.name);
      }
      for (const workout of workouts) {
        for (const exercise of workout.exercises) {
          if (!known.has(exercise.exerciseId)) known.set(exercise.exerciseId, exercise.name);
        }
      }

      return {
        executionIds,
        weightIds,
        input: {
          today,
          workouts,
          dailyCheckIns: checkIns.map((row) => ({
            date: row.onDate,
            energy: row.energy,
            sleep: row.sleep,
            soreness: row.soreness,
            mood: row.mood,
            stress: row.stress,
            nutrition: row.nutrition,
          })),
          weights,
          profile: profileRow
            ? {
                heightCm: profileRow.profile.heightCm,
                cookingCapacity: life?.cookingCapacity ?? null,
                mealsOutsideHomePerWeek: life?.mealsOutsideHomePerWeek ?? null,
                foodBudgetMonthlyBrl: life?.foodBudgetMonthlyBrl ?? null,
              }
            : null,
          foodPreferences: preferences
            .filter((p) => p.value === 'LIKES' || p.value === 'DISLIKES')
            .slice(0, 40)
            .map((p) => ({
              food: p.key.replace(/^food:/, '').replaceAll('_', ' '),
              value: p.value as 'LIKES' | 'DISLIKES',
            })),
          knownExercises: [...known.entries()]
            .slice(0, 120)
            .map(([exerciseId, name]) => ({ exerciseId, name })),
        },
      };
    });
  }

  private async apply(
    userId: string,
    operation: RecordOperation,
    snapshot: Snapshot,
  ): Promise<string | null> {
    const { input } = snapshot;
    switch (operation.type) {
      case 'WORKOUT_SET': {
        const executionId = snapshot.executionIds.get(operation.workoutRef);
        const workout = input.workouts.find((w) => w.ref === operation.workoutRef);
        const exercise = workout?.exercises.find((e) => e.exerciseId === operation.exerciseId);
        if (!executionId || !workout || !exercise) return null;
        const before = exercise.sets.find((s) => s.setNumber === operation.setNumber) ?? null;
        const after = {
          reps: operation.reps ?? before?.reps ?? null,
          loadKg: operation.loadKg ?? before?.loadKg ?? null,
          rir: operation.rir ?? before?.rir ?? null,
        };
        await this.db.runAsUser(userId, 'USER', (tx) =>
          tx
            .insert(executionSets)
            .values({
              userId,
              executionId,
              exerciseId: operation.exerciseId,
              setNumber: operation.setNumber,
              ...after,
              completed: true,
            })
            .onConflictDoUpdate({
              target: [
                executionSets.executionId,
                executionSets.exerciseId,
                executionSets.setNumber,
              ],
              set: { ...after, updatedAt: new Date() },
            }),
        );
        const where = `${exercise.name}, série ${operation.setNumber} do treino de ${ddmm(workout.date)}`;
        return before
          ? `${where}: de ${setLabel(before)} para ${setLabel(after)}`
          : `${where}: registrei ${setLabel(after)}`;
      }
      case 'WORKOUT_SUMMARY': {
        const executionId = snapshot.executionIds.get(operation.workoutRef);
        const workout = input.workouts.find((w) => w.ref === operation.workoutRef);
        if (!executionId || !workout) return null;
        const rpe = operation.rpe ?? workout.rpe;
        const durationMinutes = operation.durationMinutes ?? workout.durationMinutes;
        await this.db.runAsUser(userId, 'USER', (tx) =>
          tx
            .update(sessionExecutions)
            .set({
              rpe,
              durationMinutes,
              ...(rpe !== null && durationMinutes !== null
                ? { load: sessionLoad(rpe, durationMinutes) }
                : {}),
            })
            .where(
              and(eq(sessionExecutions.id, executionId), eq(sessionExecutions.userId, userId)),
            ),
        );
        const parts = [
          operation.rpe !== null && operation.rpe !== undefined
            ? `esforço ${workout.rpe !== null ? `de ${num(workout.rpe)} para ` : ''}${num(operation.rpe)}`
            : null,
          operation.durationMinutes !== null && operation.durationMinutes !== undefined
            ? `duração ${workout.durationMinutes !== null ? `de ${workout.durationMinutes} para ` : ''}${operation.durationMinutes} min`
            : null,
        ].filter(Boolean);
        return `Treino de ${ddmm(workout.date)}: ${parts.join(' e ')}`;
      }
      case 'WORKOUT_REMOVE': {
        const executionId = snapshot.executionIds.get(operation.workoutRef);
        const workout = input.workouts.find((w) => w.ref === operation.workoutRef);
        if (!executionId || !workout) return null;
        return (await this.workouts.remove(userId, executionId))
          ? `Treino de ${ddmm(workout.date)}: apaguei o registro`
          : null;
      }
      case 'DAILY_CHECKIN': {
        const { type: _type, date, ...answers } = operation;
        await this.db.runAsUser(userId, 'USER', (tx) =>
          saveDailyCheckIn(tx, userId, date, answers, 'DAILY'),
        );
        const parts = (Object.keys(CHECKIN_LABELS) as (keyof typeof CHECKIN_LABELS)[])
          .filter((key) => typeof answers[key] === 'number')
          .map((key) => {
            const score = Number(answers[key]);
            return `${CHECKIN_LABELS[key]} ${key === 'stress' ? 6 - score : score}`;
          });
        if (answers.nutrition) parts.push(`alimentação ${NUTRITION_LABELS[answers.nutrition]}`);
        return `Check-in de ${ddmm(date)}: ${parts.join(', ')}`;
      }
      case 'WEIGHT': {
        const id = operation.weightRef ? snapshot.weightIds.get(operation.weightRef) : undefined;
        const before = input.weights.find((w) => w.ref === operation.weightRef);
        if (id && before) {
          await this.db.runAsUser(userId, 'USER', (tx) =>
            tx
              .update(bodyMeasurements)
              .set({ value: operation.kg })
              .where(and(eq(bodyMeasurements.id, id), eq(bodyMeasurements.userId, userId))),
          );
          return `Peso de ${ddmm(before.date)}: de ${num(before.kg)} kg para ${num(operation.kg)} kg`;
        }
        await this.db.runAsUser(userId, 'USER', (tx) =>
          tx.insert(bodyMeasurements).values({
            userId,
            kind: 'WEIGHT',
            value: operation.kg,
            method: 'SCALE',
            measuredOn: input.today,
          }),
        );
        const previous = [...input.weights]
          .filter((w) => w.date < input.today)
          .sort((a, b) => b.date.localeCompare(a.date))[0];
        if (!previous) return `Peso de hoje: ${num(operation.kg)} kg`;
        const delta = Math.round((operation.kg - previous.kg) * 10) / 10;
        const change =
          delta === 0 ? 'o mesmo' : `${num(Math.abs(delta))} kg a ${delta < 0 ? 'menos' : 'mais'}`;
        return `Peso de hoje: ${num(operation.kg)} kg (${change} que em ${ddmm(previous.date)})`;
      }
      case 'FOOD_PREFERENCE': {
        const recorded = await this.recordPreference(userId, {
          domain: 'FOOD',
          key: foodPreferenceKey(operation.food),
          value: operation.value,
          strength: 'STRONG',
          origin: 'DECLARED',
          confidence: 95,
        });
        if (!recorded) return null;
        return operation.value === 'DISLIKES'
          ? `Anotei que você não gosta de ${operation.food}`
          : `Anotei que você gosta de ${operation.food}`;
      }
      case 'EXERCISE_PREFERENCE': {
        const name = input.knownExercises.find((e) => e.exerciseId === operation.exerciseId)?.name;
        const recorded = await this.recordPreference(userId, {
          domain: 'EXERCISE',
          key: `exercise:${operation.exerciseId}`,
          value: operation.value,
          strength: 'STRONG',
          origin: 'DECLARED',
          confidence: 95,
        });
        if (!recorded || !name) return null;
        return operation.value === 'DISLIKES'
          ? `Anotei que você não gosta de ${name}`
          : `Anotei que você gosta de ${name}`;
      }
      case 'DIETARY_RESTRICTION': {
        const action = {
          type: 'RECORD_CONSTRAINT' as const,
          constraint: {
            kind: 'DIETARY_RESTRICTION' as const,
            restriction: operation.restriction,
            ...(operation.description ? { description: operation.description } : {}),
          },
        };
        const outcome = await this.executor.decideAndRun(
          userId,
          recordUpdateTask.id,
          proposal(action, 'O aluno informou uma restrição alimentar.'),
          (tx) => this.commands.recordConstraint(tx, userId, action, input.today),
        );
        if (outcome.verdict !== 'EXECUTE') return null;
        const label = RESTRICTION_LABELS[operation.restriction] ?? 'restrição alimentar';
        return `Registrei a sua restrição: ${operation.description ?? label}`;
      }
      case 'FOOD_ALLERGY': {
        const { allergen, severity } = operation;
        if (await this.allergies.add(userId, { allergen, severity })) {
          return `${severity === 'INTOLERANCE' ? 'Intolerância' : 'Alergia'} a ${allergen}: anotada`;
        }
        const recorded = await this.recordPreference(userId, {
          domain: 'FOOD',
          key: foodPreferenceKey(allergen),
          value: 'DISLIKES',
          strength: 'STRONG',
          origin: 'DECLARED',
          confidence: 95,
        });
        return recorded ? `Anotei que você não come ${allergen}` : null;
      }
      case 'SCHEDULE_PREFERENCE': {
        const recorded = await this.recordPreference(userId, {
          domain: 'SCHEDULE',
          key: KEEP_ORDER_AFTER_MISS,
          value: operation.keepOrderAfterMiss ? 'YES' : 'NO',
          strength: 'STRONG',
          origin: 'DECLARED',
          confidence: 95,
        });
        if (!recorded) return null;
        return operation.keepOrderAfterMiss
          ? 'Combinado: se você faltar um treino, os dias seguintes continuam como estão, sem reorganizar nem repor.'
          : 'Combinado: se você faltar um treino, eu te ajudo a reorganizar o resto da semana.';
      }
      case 'CONTACT_PREFERENCE': {
        const { messages, nutrition } = operation;
        const requests = [
          { key: MESSAGE_VOLUME, value: messages },
          { key: NUTRITION_FOLLOW_UP, value: nutrition },
        ];
        const lines: string[] = [];
        for (const { key, value } of requests) {
          if (!value) continue;
          const recorded = await this.recordPreference(userId, {
            domain: CONTACT_DOMAIN,
            key,
            value,
            strength: 'STRONG',
            origin: 'DECLARED',
            confidence: 95,
          });
          if (recorded) lines.push(CONTACT_LABELS[value]);
        }
        if (nutrition === 'OFF') await this.commitments.drop(userId, 'NUTRITION');
        return lines.join('. ') || null;
      }
      case 'PROFILE': {
        const changed = await this.db.runAsUser(userId, 'USER', async (tx) => {
          const [row] = await tx
            .select()
            .from(studentProfiles)
            .where(eq(studentProfiles.userId, userId))
            .for('update');
          if (!row) return null;
          const profile = {
            ...row.profile,
            ...(operation.heightCm ? { heightCm: operation.heightCm } : {}),
            lifeContext: {
              ...row.profile.lifeContext,
              ...(operation.cookingCapacity ? { cookingCapacity: operation.cookingCapacity } : {}),
              ...(typeof operation.mealsOutsideHomePerWeek === 'number'
                ? { mealsOutsideHomePerWeek: operation.mealsOutsideHomePerWeek }
                : {}),
              ...(typeof operation.foodBudgetMonthlyBrl === 'number'
                ? { foodBudgetMonthlyBrl: operation.foodBudgetMonthlyBrl }
                : {}),
            },
          };
          await tx
            .update(studentProfiles)
            .set({ profile, version: row.version + 1 })
            .where(eq(studentProfiles.id, row.id));
          return row.profile;
        });
        if (!changed) return null;
        const parts = [
          operation.heightCm ? `altura ${operation.heightCm} cm` : null,
          operation.cookingCapacity ? COOKING_LABELS[operation.cookingCapacity] : null,
          typeof operation.mealsOutsideHomePerWeek === 'number'
            ? `${operation.mealsOutsideHomePerWeek} refeições fora de casa por semana`
            : null,
          typeof operation.foodBudgetMonthlyBrl === 'number'
            ? `orçamento de alimentação de R$ ${num(operation.foodBudgetMonthlyBrl)} por mês`
            : null,
        ].filter(Boolean);
        return `Seu cadastro: ${parts.join(', ')}`;
      }
    }
  }

  private async recordPreference(userId: string, preference: StudentPreference): Promise<boolean> {
    const outcome = await this.executor.decideAndRun(
      userId,
      recordUpdateTask.id,
      proposal({ type: 'RECORD_PREFERENCE', preference }, 'O aluno declarou esta preferência.'),
      (tx) => this.commands.recordPreference(tx, userId, preference, ['relato do aluno']),
    );
    return outcome.verdict === 'EXECUTE';
  }
}
