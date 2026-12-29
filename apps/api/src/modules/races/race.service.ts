import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, gt, gte, inArray, lte, ne } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import {
  formatRaceTime,
  personaOf,
  raceDetailsSchema,
  type PersonaKey,
  type RaceAssessment,
  type RaceDetails,
  type RaceSource,
  type RaceView,
  type ReferencePerformance,
} from '@movivo/shared';

import type { AgentContextSources } from '../../core/agents/agent-context';
import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import {
  bodyMeasurements,
  executionMetrics,
  fuelingTrials,
  planSessions,
  scheduledSessions,
  sessionExecutions,
  raceFuelingProtocols,
  studentGoals,
  studentRaces,
  users,
} from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { DomainEventBus } from '../../core/event-bus/event-bus.service';
import {
  FUELING_FEEDBACK_EVENT,
  RACE_INBOUND_EVENT,
  type RaceInboundEvent,
  type RaceInboundResult,
} from '../../core/event-bus/events';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { daysBetween } from '../../core/time/student-clock';
import { DomainEventRecorder } from '../domain-events/domain-event-recorder';
import { OutboxRelay } from '../domain-events/outbox-relay';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { todayIn } from '../planning/plan-generation.service';
import { StudentStateReader } from '../student-state/student-state.reader';
import { assessRace } from './feasibility';
import { feasibilityInputOf, measuredByTrials, pastResults, readAthlete } from './race-data';
import { applyRaceToGoal, targetEventOf, updateRunningProfile } from './race-goal';
import {
  calibrationReminderText,
  calibrationResultText,
  raceCanceledText,
  raceResultText,
  raceTitle,
  raceUpdatedText,
} from './race-messages';
import {
  explainAssessmentTask,
  fallbackExplanation,
  raceIntakeTask,
  type ExplainInput,
  type RaceIntakeOutput,
} from './race-tasks';

const DRAFT_TTL_SECONDS = 24 * 3_600;
const FOLLOW_UP_TTL_SECONDS = 24 * 3_600;
const CALIBRATION_MIN_DAYS_BEFORE = 21;
const CALIBRATION_WINDOW_DAYS = 14;
const CALIBRATION_REMINDER_HOUR = 18;
const CALIBRATION_KINDS: readonly (string | undefined)[] = [
  'TEMPO',
  'THRESHOLD',
  'INTERVALS',
  'FARTLEK',
  'MODERATE',
];
const MEANINGFUL_CHANGE = 0.02;

export interface FuelingJob {
  userId: string;
  raceId: string;
  stage: 'INITIAL' | 'FINAL';
  instruction?: string;
}

interface DraftState {
  data: Record<string, unknown>;
  asked: number;
}

export function questionsFor(assessment: RaceAssessment): string[] {
  const out: string[] = [];
  const keys = new Set(assessment.gaps.map((gap) => gap.key));
  if (keys.has('WEEKLY_VOLUME')) out.push('Quantos km você corre por semana hoje?');
  if (keys.has('BODY_WEIGHT')) out.push('Qual é o seu peso atual?');
  if (out.length < 2 && keys.has('RACE_CONDITIONS')) {
    out.push('Sabe o horário da largada e se o percurso tem muitas subidas?');
  }
  return out.slice(0, 2);
}

export function nextStepsFor(input: {
  assessment: RaceAssessment;
  primary: boolean;
  goalUpdated: boolean;
  clinical: boolean;
}): string[] {
  const steps: string[] = [];
  if (input.primary && input.goalUpdated) {
    steps.push(
      'Vou refazer o seu plano de treino e alimentação para a prova; ele chega em seguida.',
    );
  }
  if (input.primary) {
    steps.push(
      input.clinical
        ? 'O seu protocolo de suplementação da prova vai ser revisado pela nossa nutricionista com atenção antes de chegar a você.'
        : 'Em até 24 h chega o seu protocolo de suplementação da prova, revisado pela nossa nutricionista, para testarmos nos treinos antes do grande dia.',
    );
  }
  if (input.assessment.gaps.some((gap) => gap.key === 'RECENT_PERFORMANCE')) {
    steps.push('Nas primeiras semanas entra um teste de 3 a 5 km para calibrar ritmos e a meta.');
  }
  if (steps.length === 0) {
    steps.push('A prova entra no seu planejamento como prova de apoio.');
  }
  return steps;
}

@Injectable()
export class RaceService implements OnModuleInit, OnModuleDestroy {
  private unregister?: () => void;

  constructor(
    private readonly db: TenantDatabase,
    private readonly runner: AgentRunner,
    private readonly state: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly events: DomainEventRecorder,
    private readonly bus: DomainEventBus,
    private readonly outbox: OutboxRelay,
    private readonly queues: QueueManager,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RaceService.name);
  }

  onModuleInit(): void {
    this.unregister = this.bus.register<RaceInboundEvent, RaceInboundResult>(
      RACE_INBOUND_EVENT,
      (event) => this.inbound(event),
    );
  }

  onModuleDestroy(): void {
    this.unregister?.();
  }

  async inbound(event: RaceInboundEvent): Promise<RaceInboundResult> {
    const notHandled: RaceInboundResult = {
      handled: false,
      status: 'ANSWERED',
      reply: null,
      intent: 'RACE_PLANNING',
    };
    if (event.kind === 'FEEDBACK') {
      return (
        (await this.bus.request<RaceInboundEvent, RaceInboundResult>(
          FUELING_FEEDBACK_EVENT,
          event,
        )) ?? { ...notHandled, intent: 'FUELING_FEEDBACK' }
      );
    }
    if (event.kind === 'PENDING') {
      const feedback = await this.bus.request<RaceInboundEvent, RaceInboundResult>(
        FUELING_FEEDBACK_EVENT,
        event,
      );
      if (feedback?.handled) return feedback;
      const [draft, followUp] = await Promise.all([
        this.redis.get(this.draftKey(event.userId)),
        this.redis.get(this.followUpKey(event.userId)),
      ]);
      if (!draft && !followUp) return notHandled;
    }
    return this.intake(event);
  }

  private async intake(event: RaceInboundEvent): Promise<RaceInboundResult> {
    const { userId } = event;
    const now = new Date(event.now);
    const today = await this.todayOf(userId, now);
    const races = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({
          id: studentRaces.id,
          details: studentRaces.details,
          priority: studentRaces.priority,
          status: studentRaces.status,
        })
        .from(studentRaces)
        .where(
          and(
            eq(studentRaces.userId, userId),
            ne(studentRaces.status, 'CANCELED'),
            gte(studentRaces.raceDate, addDays(today, -21)),
          ),
        )
        .orderBy(asc(studentRaces.raceDate))
        .limit(6),
    );
    const rawDraft = await this.redis.get(this.draftKey(userId));
    const draft = rawDraft ? (JSON.parse(rawDraft) as DraftState) : null;
    let decided: RaceIntakeOutput;
    try {
      decided = (
        await this.runner.run(
          raceIntakeTask,
          {
            message: event.text,
            today,
            todayWeekday: weekdayOf(today),
            races: races.map((r) => ({
              id: r.id,
              name: r.details.name,
              date: r.details.date,
              distanceMeters: r.details.distanceMeters,
              priority: r.priority as 'A' | 'B' | 'C',
            })),
            draft: draft?.data ?? null,
            clarificationsAsked: draft?.asked ?? 0,
          },
          { userId, sources: this.sources(userId, now), persona: event.persona },
        )
      ).output;
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn({ userId, taskId: error.taskId }, 'cadastro de prova sem saída válida');
      return {
        handled: true,
        status: 'ASKED',
        reply:
          'Quero te ajudar a se preparar para essa prova! Me conta a distância, a data e, se tiver, o tempo que gostaria de fazer.',
        intent: 'RACE_PLANNING',
      };
    }

    switch (decided.action) {
      case 'NONE':
        await this.redis.del(this.followUpKey(userId));
        return { handled: false, status: 'ANSWERED', reply: null, intent: 'RACE_PLANNING' };
      case 'CLARIFY': {
        const data = {
          ...(draft?.data ?? {}),
          ...compact(decided.race),
          ...compactExtras(decided),
        };
        await this.redis.set(
          this.draftKey(userId),
          JSON.stringify({ data, asked: (draft?.asked ?? 0) + 1 } satisfies DraftState),
          'EX',
          DRAFT_TTL_SECONDS,
        );
        return { handled: true, status: 'ASKED', reply: decided.reply, intent: 'RACE_PLANNING' };
      }
      case 'REGISTER': {
        await this.redis.del(this.draftKey(userId));
        const details = detailsFrom(decided, draft?.data ?? {});
        if (!details) {
          return {
            handled: true,
            status: 'ASKED',
            reply: 'Para eu montar a sua preparação, me confirma a distância e a data da prova?',
            intent: 'RACE_PLANNING',
          };
        }
        const registered = await this.register(userId, {
          details,
          reference: referenceFrom(decided),
          weeklyKm: decided.weeklyKm,
          bodyMassKg: decided.bodyMassKg,
          secondary: decided.race.secondary,
          source: 'WHATSAPP',
          now,
        });
        const reply = await this.explain(userId, event.persona, now, registered);
        return { handled: true, status: 'EXECUTED', reply, intent: 'RACE_PLANNING' };
      }
      case 'UPDATE':
      case 'CANCEL':
      case 'RESULT': {
        const race =
          races.find((r) => r.id === decided.raceId) ??
          races.find((r) => r.priority === 'A' && r.status === 'ACTIVE');
        if (!race) {
          return {
            handled: true,
            status: 'ASKED',
            reply:
              'Não encontrei essa prova no seu planejamento. Qual é a prova, a distância e a data?',
            intent: 'RACE_PLANNING',
          };
        }
        const reply =
          decided.action === 'CANCEL'
            ? await this.cancel(userId, race.id, now)
            : decided.action === 'RESULT'
              ? await this.recordResult(userId, race.id, decided.resultSeconds ?? 0, now)
              : await this.update(userId, race.id, decided, event.persona, now);
        return { handled: true, status: 'EXECUTED', reply, intent: 'RACE_PLANNING' };
      }
    }
  }

  async register(
    userId: string,
    input: {
      details: RaceDetails;
      reference: ReferencePerformance | null;
      weeklyKm: number | null;
      bodyMassKg: number | null;
      secondary: boolean;
      source: RaceSource;
      now: Date;
    },
  ): Promise<{
    raceId: string;
    details: RaceDetails;
    assessment: RaceAssessment;
    primary: boolean;
    goalUpdated: boolean;
    clinical: boolean;
  }> {
    const { details, now } = input;
    const today = await this.todayOf(userId, now);
    const running = await this.methodology.publishedOf('RUNNING');
    const priority = input.secondary ? 'B' : 'A';
    const result = await this.db.runAsUser(userId, 'USER', async (tx) => {
      if (priority === 'A') {
        await tx
          .update(studentRaces)
          .set({ priority: 'B' })
          .where(
            and(
              eq(studentRaces.userId, userId),
              eq(studentRaces.status, 'ACTIVE'),
              eq(studentRaces.priority, 'A'),
            ),
          );
      }
      await this.recordStudentData(tx, userId, details, input, today);
      const athlete = await readAthlete(tx, userId, today);
      const assessment = assessRace(
        feasibilityInputOf({
          today,
          details,
          reference: input.reference,
          athlete,
          results: await pastResults(tx, userId),
          runningParams: running?.parameters,
          measured: { sweatRate: false, giTolerance: false },
        }),
        now,
      );
      const [row] = await tx
        .insert(studentRaces)
        .values({
          userId,
          status: 'ACTIVE',
          priority,
          source: input.source,
          kind: details.kind,
          raceDate: details.date,
          distanceMeters: details.distanceMeters,
          goalType: details.goalType,
          details,
          reference: input.reference,
          assessment,
          classification: assessment.classification,
          recommendedTargetSeconds: assessment.recommendedTargetSeconds,
        })
        .returning({ id: studentRaces.id });
      if (!row) throw new Error('falha ao registrar a prova');
      let goalUpdated = false;
      if (priority === 'A' && input.source === 'ANAMNESIS') {
        await this.updateGoalTarget(tx, userId, details, assessment);
      } else if (priority === 'A') {
        goalUpdated = await applyRaceToGoal(tx, userId, details, assessment, today);
        if (goalUpdated) {
          await this.events.record(tx, {
            userId,
            type: 'RaceRegistered',
            payload: { raceId: row.id, change: 'REGISTERED' },
          });
        }
      }
      return { raceId: row.id, assessment, goalUpdated, clinical: athlete.clinical };
    });
    await this.outbox.flushSoon();
    if (priority === 'A')
      await this.enqueueFueling({ userId, raceId: result.raceId, stage: 'INITIAL' });
    this.logger.info(
      {
        event: 'race_registered',
        userId,
        classification: result.assessment.classification,
        readiness: result.assessment.readiness,
        source: input.source,
      },
      'prova registrada',
    );
    return { ...result, details, primary: priority === 'A' };
  }

  private async update(
    userId: string,
    raceId: string,
    decided: RaceIntakeOutput,
    persona: PersonaKey,
    now: Date,
  ): Promise<string> {
    const today = await this.todayOf(userId, now);
    const running = await this.methodology.publishedOf('RUNNING');
    const outcome = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [race] = await tx
        .select()
        .from(studentRaces)
        .where(and(eq(studentRaces.id, raceId), eq(studentRaces.userId, userId)));
      if (!race) return null;
      const patch = compact(decided.race);
      const merged = raceDetailsSchema.safeParse({
        ...race.details,
        ...(patch.name ? { name: patch.name } : {}),
        ...(patch.date ? { date: patch.date } : {}),
        ...(patch.distanceMeters ? { distanceMeters: patch.distanceMeters } : {}),
        ...(patch.kind ? { kind: patch.kind } : {}),
        ...(patch.startTime ? { startTime: patch.startTime } : {}),
        ...(patch.climate ? { climate: patch.climate } : {}),
        ...(patch.elevationGainMeters !== undefined
          ? { elevationGainMeters: patch.elevationGainMeters }
          : {}),
        ...(patch.targetSeconds
          ? { declaredTargetSeconds: patch.targetSeconds, goalType: 'TIME' }
          : {}),
        ...(patch.goalType === 'FINISH'
          ? { goalType: 'FINISH', declaredTargetSeconds: undefined }
          : {}),
      });
      if (!merged.success) return null;
      const details = merged.data;
      const reference = referenceFrom(decided) ?? race.reference;
      await this.recordStudentData(
        tx,
        userId,
        details,
        { reference, weeklyKm: decided.weeklyKm, bodyMassKg: decided.bodyMassKg },
        today,
      );
      const athlete = await readAthlete(tx, userId, today);
      const measured = await measuredByTrials(tx, userId, raceId);
      const assessment = assessRace(
        feasibilityInputOf({
          today,
          details,
          reference,
          athlete,
          results: await pastResults(tx, userId),
          runningParams: running?.parameters,
          measured,
        }),
        now,
      );
      await tx
        .update(studentRaces)
        .set({
          details,
          reference,
          kind: details.kind,
          raceDate: details.date,
          distanceMeters: details.distanceMeters,
          goalType: details.goalType,
          assessment,
          classification: assessment.classification,
          recommendedTargetSeconds: assessment.recommendedTargetSeconds,
        })
        .where(eq(studentRaces.id, raceId));
      const structural =
        details.date !== race.details.date ||
        details.distanceMeters !== race.details.distanceMeters ||
        details.kind !== race.details.kind ||
        assessment.recommendedTargetSeconds !== race.recommendedTargetSeconds ||
        assessment.recommendedGoal !== race.assessment?.recommendedGoal;
      const primary = race.priority === 'A' && race.status === 'ACTIVE';
      let goalUpdated = false;
      if (primary && structural) {
        goalUpdated = await applyRaceToGoal(tx, userId, details, assessment, today);
        if (goalUpdated) {
          await this.events.record(tx, {
            userId,
            type: 'RaceRegistered',
            payload: { raceId, change: 'UPDATED' },
          });
        }
      }
      const fuelingChanged =
        details.date !== race.details.date ||
        details.distanceMeters !== race.details.distanceMeters ||
        details.climate !== race.details.climate ||
        details.startTime !== race.details.startTime ||
        decided.bodyMassKg !== null;
      return {
        details,
        assessment,
        before: race.assessment,
        primary,
        structural,
        goalUpdated,
        fuelingChanged,
        clinical: athlete.clinical,
      };
    });
    if (!outcome) return 'Não consegui atualizar essa prova. Pode me dizer de novo o que mudou?';
    await this.outbox.flushSoon();
    if (outcome.primary && outcome.fuelingChanged) {
      await this.enqueueFueling({ userId, raceId, stage: 'INITIAL' }, true);
    }
    const changedAssessment =
      outcome.before?.classification !== outcome.assessment.classification ||
      outcome.before?.recommendedTargetSeconds !== outcome.assessment.recommendedTargetSeconds ||
      outcome.before?.readiness !== outcome.assessment.readiness;
    if (!changedAssessment) return raceUpdatedText(outcome.details);
    return this.explain(userId, persona, now, {
      raceId,
      details: outcome.details,
      assessment: outcome.assessment,
      primary: outcome.primary,
      goalUpdated: outcome.goalUpdated,
      clinical: outcome.clinical,
    });
  }

  async cancel(userId: string, raceId: string, now: Date): Promise<string> {
    const today = await this.todayOf(userId, now);
    const details = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [race] = await tx
        .select({
          details: studentRaces.details,
          priority: studentRaces.priority,
          status: studentRaces.status,
        })
        .from(studentRaces)
        .where(and(eq(studentRaces.id, raceId), eq(studentRaces.userId, userId)));
      if (!race || race.status !== 'ACTIVE') return null;
      await tx.update(studentRaces).set({ status: 'CANCELED' }).where(eq(studentRaces.id, raceId));
      await this.closeFueling(tx, raceId);
      if (race.priority === 'A' && (await applyRaceToGoal(tx, userId, null, null, today))) {
        await this.events.record(tx, {
          userId,
          type: 'RaceRegistered',
          payload: { raceId, change: 'CANCELED' },
        });
      }
      return race.details;
    });
    await this.outbox.flushSoon();
    return details
      ? raceCanceledText(details)
      : 'Essa prova já não estava ativa no seu planejamento.';
  }

  async recordResult(
    userId: string,
    raceId: string,
    resultSeconds: number,
    now: Date,
  ): Promise<string> {
    const today = await this.todayOf(userId, now);
    const outcome = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [race] = await tx
        .select()
        .from(studentRaces)
        .where(and(eq(studentRaces.id, raceId), eq(studentRaces.userId, userId)));
      if (!race || resultSeconds <= 0) return null;
      await tx
        .update(studentRaces)
        .set({ status: 'COMPLETED', resultSeconds })
        .where(eq(studentRaces.id, raceId));
      await this.closeFueling(tx, raceId);
      if (race.details.distanceMeters === 5_000) {
        await updateRunningProfile(tx, userId, {
          needsRunning: false,
          weeklyKm: null,
          recent5kSeconds: resultSeconds,
        });
      }
      if (
        race.status === 'ACTIVE' &&
        race.priority === 'A' &&
        (await applyRaceToGoal(tx, userId, null, null, today))
      ) {
        await this.events.record(tx, {
          userId,
          type: 'RaceRegistered',
          payload: { raceId, change: 'COMPLETED' },
        });
      }
      return { details: race.details, planned: race.recommendedTargetSeconds };
    });
    await this.outbox.flushSoon();
    if (!outcome) return 'Não encontrei essa prova para registrar o resultado.';
    this.logger.info({ event: 'race_result', userId, raceId }, 'resultado da prova registrado');
    return raceResultText(outcome.details, resultSeconds, outcome.planned);
  }

  private async closeFueling(tx: TenantTransaction, raceId: string): Promise<void> {
    await tx
      .update(raceFuelingProtocols)
      .set({ status: 'SUPERSEDED' })
      .where(
        and(
          eq(raceFuelingProtocols.raceId, raceId),
          inArray(raceFuelingProtocols.status, ['PENDING_REVIEW', 'ACTIVE']),
        ),
      );
    await tx
      .update(fuelingTrials)
      .set({ status: 'SKIPPED' })
      .where(and(eq(fuelingTrials.raceId, raceId), eq(fuelingTrials.status, 'PLANNED')));
  }

  private async recordStudentData(
    tx: TenantTransaction,
    userId: string,
    details: RaceDetails,
    input: {
      reference: ReferencePerformance | null;
      weeklyKm: number | null;
      bodyMassKg: number | null;
    },
    today: string,
  ): Promise<void> {
    const runningRace = details.kind === 'ROAD_RUN' || details.kind === 'TRAIL_RUN';
    await updateRunningProfile(tx, userId, {
      needsRunning: runningRace,
      weeklyKm: input.weeklyKm,
      recent5kSeconds:
        input.reference?.distanceMeters === 5_000 && input.reference.source === 'DECLARED'
          ? input.reference.seconds
          : null,
    });
    if (input.bodyMassKg !== null) {
      await tx.insert(bodyMeasurements).values({
        userId,
        kind: 'WEIGHT',
        value: input.bodyMassKg,
        method: 'SCALE',
        measuredOn: today,
      });
    }
  }

  private async explain(
    userId: string,
    persona: PersonaKey,
    now: Date,
    registered: {
      raceId: string;
      details: RaceDetails;
      assessment: RaceAssessment;
      primary: boolean;
      goalUpdated: boolean;
      clinical: boolean;
    },
  ): Promise<string> {
    const input: ExplainInput = {
      race: registered.details,
      assessment: registered.assessment,
      nextSteps: nextStepsFor(registered),
      questions: questionsFor(registered.assessment),
    };
    if (input.questions.length > 0) {
      await this.redis.set(
        this.followUpKey(userId),
        registered.raceId,
        'EX',
        FOLLOW_UP_TTL_SECONDS,
      );
    }
    try {
      return (
        await this.runner.run(explainAssessmentTask, input, {
          userId,
          sources: this.sources(userId, now),
          persona,
        })
      ).output.reply;
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn({ userId, taskId: error.taskId }, 'explicação da prova pela reserva');
      return fallbackExplanation(input);
    }
  }

  async syncFromGoal(
    userId: string,
    now: Date = new Date(),
    options: { notify?: boolean } = {},
  ): Promise<string | null> {
    const today = await this.todayOf(userId, now);
    const [goal] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ declared: studentGoals.declared })
        .from(studentGoals)
        .where(and(eq(studentGoals.userId, userId), eq(studentGoals.status, 'ACTIVE')))
        .orderBy(desc(studentGoals.version))
        .limit(1),
    );
    const event = goal?.declared.targetEvent;
    if (!event || event.date <= today || event.kind === 'STRENGTH_EVENT') return null;
    const [existing] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ id: studentRaces.id })
        .from(studentRaces)
        .where(and(eq(studentRaces.userId, userId), eq(studentRaces.status, 'ACTIVE')))
        .limit(1),
    );
    if (existing) return null;
    const kind =
      event.kind === 'HYROX_RACE'
        ? 'HYROX'
        : event.kind === 'RUNNING_RACE'
          ? 'ROAD_RUN'
          : 'OTHER_ENDURANCE';
    const details = raceDetailsSchema.safeParse({
      kind,
      name: event.name,
      date: event.date,
      distanceMeters: event.distanceMeters ?? (kind === 'HYROX' ? 8_000 : undefined),
      goalType: event.targetSeconds ? 'TIME' : 'FINISH',
      ...(event.targetSeconds ? { declaredTargetSeconds: event.targetSeconds } : {}),
    });
    if (!details.success) return null;
    const registered = await this.register(userId, {
      details: details.data,
      reference: null,
      weeklyKm: null,
      bodyMassKg: null,
      secondary: false,
      source: 'ANAMNESIS',
      now,
    });
    const adjusted =
      registered.assessment.classification === 'IMPROBABLE' ||
      registered.assessment.classification === 'INCOMPATIBLE';
    if (options.notify && adjusted) {
      const [user] = await this.db.runAsUser(userId, 'USER', (tx) =>
        tx.select({ sex: users.biologicalSex }).from(users).where(eq(users.id, userId)),
      );
      const reply = await this.explain(userId, personaOf(user?.sex ?? null), now, registered);
      await this.send(userId, `race-anamnesis_${registered.raceId}`, reply);
    }
    return registered.raceId;
  }

  async reassess(userId: string, now: Date = new Date()): Promise<number> {
    const today = await this.todayOf(userId, now);
    const running = await this.methodology.publishedOf('RUNNING');
    const changes = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const races = await tx
        .select()
        .from(studentRaces)
        .where(
          and(
            eq(studentRaces.userId, userId),
            eq(studentRaces.status, 'ACTIVE'),
            gte(studentRaces.raceDate, today),
          ),
        );
      if (races.length === 0) return [];
      const athlete = await readAthlete(tx, userId, today);
      const results = await pastResults(tx, userId);
      const out: { details: RaceDetails; before: number | null; after: number | null }[] = [];
      for (const race of races) {
        const assessment = assessRace(
          feasibilityInputOf({
            today,
            details: race.details,
            reference: race.reference,
            athlete,
            results,
            runningParams: running?.parameters,
            measured: await measuredByTrials(tx, userId, race.id),
          }),
          now,
        );
        await tx
          .update(studentRaces)
          .set({
            assessment,
            classification: assessment.classification,
            recommendedTargetSeconds: assessment.recommendedTargetSeconds,
          })
          .where(eq(studentRaces.id, race.id));
        const before = race.recommendedTargetSeconds;
        const after = assessment.recommendedTargetSeconds;
        const moved =
          before !== null &&
          after !== null &&
          Math.abs(after - before) / before >= MEANINGFUL_CHANGE;
        if (race.priority === 'A' && (moved || (before === null) !== (after === null))) {
          await this.updateGoalTarget(tx, userId, race.details, assessment);
          out.push({ details: race.details, before, after });
        }
      }
      return out;
    });
    for (const change of changes) {
      if (change.after === null) continue;
      const text =
        change.before === null
          ? `Com os seus treinos registrados, já dá para traçar uma meta realista para ${raceTitle(change.details)}: ${formatRaceTime(change.after)}. O plano passa a usar essa referência.`
          : change.after < change.before
            ? `Boa notícia: pela sua evolução nos treinos, a meta realista para ${raceTitle(change.details)} melhorou de ${formatRaceTime(change.before)} para ${formatRaceTime(change.after)}.`
            : `Ajustei a meta realista para ${raceTitle(change.details)} de ${formatRaceTime(change.before)} para ${formatRaceTime(change.after)}, pelo que as últimas semanas mostraram. Segurança primeiro: o plano acompanha o seu momento.`;
      await this.send(userId, `race-target-${today}-${change.details.date}`, text);
    }
    return changes.length;
  }

  private async updateGoalTarget(
    tx: TenantTransaction,
    userId: string,
    details: RaceDetails,
    assessment: RaceAssessment,
  ): Promise<void> {
    const [goal] = await tx
      .select({ id: studentGoals.id, declared: studentGoals.declared })
      .from(studentGoals)
      .where(and(eq(studentGoals.userId, userId), eq(studentGoals.status, 'ACTIVE')))
      .orderBy(desc(studentGoals.version))
      .limit(1);
    if (!goal?.declared.targetEvent) return;
    await tx
      .update(studentGoals)
      .set({ declared: { ...goal.declared, targetEvent: targetEventOf(details, assessment) } })
      .where(eq(studentGoals.id, goal.id));
  }

  async calibrate(userId: string, local: { date: string; hour: number }): Promise<boolean> {
    const today = local.date;
    const reminder = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [race] = await tx
        .select()
        .from(studentRaces)
        .where(
          and(
            eq(studentRaces.userId, userId),
            eq(studentRaces.status, 'ACTIVE'),
            eq(studentRaces.priority, 'A'),
          ),
        );
      const needs =
        race &&
        (race.kind === 'ROAD_RUN' || race.kind === 'TRAIL_RUN') &&
        race.assessment?.gaps.some((gap) => gap.key === 'RECENT_PERFORMANCE') &&
        daysBetween(today, race.raceDate) >= CALIBRATION_MIN_DAYS_BEFORE;
      if (!race || !needs) return null;
      let sessionId = race.calibrationSessionId;
      if (sessionId) {
        const [current] = await tx
          .select({ date: scheduledSessions.scheduledOn, status: scheduledSessions.status })
          .from(scheduledSessions)
          .where(eq(scheduledSessions.id, sessionId));
        if (!current || (current.date < today && current.status === 'PLANNED')) sessionId = null;
      }
      if (!sessionId) {
        const options = await tx
          .select({
            id: scheduledSessions.id,
            content: planSessions.content,
          })
          .from(scheduledSessions)
          .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
          .where(
            and(
              eq(scheduledSessions.userId, userId),
              eq(scheduledSessions.status, 'PLANNED'),
              gt(scheduledSessions.scheduledOn, today),
              lte(scheduledSessions.scheduledOn, addDays(today, CALIBRATION_WINDOW_DAYS)),
            ),
          )
          .orderBy(asc(scheduledSessions.scheduledOn));
        const trialSessions = await tx
          .select({ id: fuelingTrials.scheduledSessionId })
          .from(fuelingTrials)
          .where(and(eq(fuelingTrials.userId, userId), eq(fuelingTrials.status, 'PLANNED')));
        const busy = new Set(trialSessions.map((t) => t.id));
        const chosen = options.find(
          (o) =>
            !busy.has(o.id) &&
            o.content.modality === 'RUNNING' &&
            CALIBRATION_KINDS.includes(o.content.kind),
        );
        if (!chosen) return null;
        sessionId = chosen.id;
        await tx
          .update(studentRaces)
          .set({ calibrationSessionId: sessionId, calibrationRemindedAt: null })
          .where(eq(studentRaces.id, race.id));
      }
      if (local.hour < CALIBRATION_REMINDER_HOUR || race.calibrationRemindedAt) return null;
      const [session] = await tx
        .select({ title: planSessions.title, date: scheduledSessions.scheduledOn })
        .from(scheduledSessions)
        .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
        .where(eq(scheduledSessions.id, sessionId));
      if (session?.date !== addDays(today, 1)) return null;
      await tx
        .update(studentRaces)
        .set({ calibrationRemindedAt: new Date() })
        .where(eq(studentRaces.id, race.id));
      return { sessionId, title: session.title };
    });
    if (!reminder) return false;
    await this.send(
      userId,
      `race-calibration_${reminder.sessionId}`,
      calibrationReminderText(reminder.title),
    );
    return true;
  }

  async onCalibrationExecuted(
    userId: string,
    executionId: string,
    now: Date = new Date(),
  ): Promise<boolean> {
    const recorded = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [execution] = await tx
        .select({
          scheduledSessionId: sessionExecutions.scheduledSessionId,
          performedOn: sessionExecutions.performedOn,
          metrics: executionMetrics.metrics,
        })
        .from(sessionExecutions)
        .leftJoin(executionMetrics, eq(executionMetrics.executionId, sessionExecutions.id))
        .where(and(eq(sessionExecutions.id, executionId), eq(sessionExecutions.userId, userId)));
      if (!execution?.scheduledSessionId) return null;
      const [race] = await tx
        .select({ id: studentRaces.id })
        .from(studentRaces)
        .where(
          and(
            eq(studentRaces.userId, userId),
            eq(studentRaces.calibrationSessionId, execution.scheduledSessionId),
          ),
        );
      if (!race) return null;
      await tx
        .update(studentRaces)
        .set({ calibrationSessionId: null })
        .where(eq(studentRaces.id, race.id));
      const meters = execution.metrics?.distanceMeters ?? 0;
      const seconds = execution.metrics?.movingSeconds ?? execution.metrics?.elapsedSeconds ?? 0;
      if (meters < 2_500 || meters > 6_000 || seconds <= 0) return { usable: false as const };
      const reference: ReferencePerformance = {
        distanceMeters: Math.round(meters),
        seconds: Math.round(seconds),
        on: execution.performedOn,
        source: 'TEST',
      };
      await tx.update(studentRaces).set({ reference }).where(eq(studentRaces.id, race.id));
      return { usable: true as const, reference };
    });
    if (!recorded) return false;
    if (!recorded.usable) {
      await this.send(
        userId,
        `race-calibration-unusable_${executionId}`,
        'Recebi o treino do teste. Para usar como referência, me conta só o tempo dos 3 km fortes (sem o aquecimento), por exemplo: "fiz os 3 km em 17 min".',
      );
      return true;
    }
    await this.send(
      userId,
      `race-calibration-done_${executionId}`,
      calibrationResultText(recorded.reference.distanceMeters, recorded.reference.seconds),
    );
    await this.reassess(userId, now);
    return true;
  }

  async list(userId: string): Promise<RaceView[]> {
    return this.db.runAsSystem(async (tx) => {
      const races = await tx
        .select()
        .from(studentRaces)
        .where(eq(studentRaces.userId, userId))
        .orderBy(desc(studentRaces.raceDate));
      const views: RaceView[] = [];
      for (const race of races) {
        const [protocol] = await tx
          .select()
          .from(raceFuelingProtocols)
          .where(
            and(
              eq(raceFuelingProtocols.raceId, race.id),
              inArray(raceFuelingProtocols.status, ['ACTIVE', 'PENDING_REVIEW']),
            ),
          )
          .orderBy(desc(raceFuelingProtocols.version))
          .limit(1);
        const trials = await tx
          .select()
          .from(fuelingTrials)
          .where(eq(fuelingTrials.raceId, race.id))
          .orderBy(asc(fuelingTrials.createdAt), asc(fuelingTrials.stage));
        views.push({
          id: race.id,
          status: race.status as RaceView['status'],
          priority: race.priority as RaceView['priority'],
          source: race.source as RaceView['source'],
          details: race.details,
          reference: race.reference,
          assessment: race.assessment,
          resultSeconds: race.resultSeconds,
          fueling: protocol ? protocolView(protocol) : null,
          trials: trials.map((trial) => ({
            id: trial.id,
            stage: trial.stage,
            focus: trial.focus as RaceView['trials'][number]['focus'],
            status: trial.status as RaceView['trials'][number]['status'],
            scheduledOn: trial.scheduledOn,
            plan: trial.plan,
            feedback: trial.feedback,
            adjustment: trial.adjustment,
          })),
          createdAt: race.createdAt.toISOString(),
        });
      }
      return views;
    });
  }

  async enqueueFueling(job: FuelingJob, fresh = false): Promise<void> {
    const suffix = fresh ? `_${Date.now()}` : '';
    await this.queues.enqueue(QUEUE.raceFueling, 'generate', job, {
      jobId: `race-fueling_${job.raceId}_${job.stage}${suffix}`,
    });
  }

  private async send(userId: string, dedupeId: string, text: string): Promise<void> {
    await this.queues.enqueue(
      QUEUE.whatsappOutbound,
      'race',
      { userId, type: 'CONVERSATION_MESSAGE', dedupeId, text },
      { jobId: dedupeId },
    );
  }

  private async todayOf(userId: string, now: Date): Promise<string> {
    const [user] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx.select({ tz: users.timezone }).from(users).where(eq(users.id, userId)),
    );
    return todayIn(user?.tz ?? null, now);
  }

  private sources(userId: string, now: Date): AgentContextSources {
    return {
      methodology: (domains) => this.methodology.render(domains),
      state: (slices) => this.state.read(userId, slices, now),
    };
  }

  private draftKey(userId: string): string {
    return this.keys.forUser(userId, 'races', 'draft');
  }

  private followUpKey(userId: string): string {
    return this.keys.forUser(userId, 'races', 'follow-up');
  }
}

export function protocolView(
  row: typeof raceFuelingProtocols.$inferSelect,
): NonNullable<RaceView['fueling']> {
  return {
    id: row.id,
    version: row.version,
    stage: row.stage as 'INITIAL' | 'FINAL',
    status: row.status as NonNullable<RaceView['fueling']>['status'],
    limits: row.limits,
    protocol: row.protocol,
    releaseAt: row.releaseAt?.toISOString() ?? null,
    clinical: row.clinical,
    exceptionCaseId: row.exceptionCaseId,
    createdAt: row.createdAt.toISOString(),
  };
}

const WEEKDAY_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

function weekdayOf(day: string): (typeof WEEKDAY_CODES)[number] {
  return WEEKDAY_CODES[new Date(`${day}T00:00:00Z`).getUTCDay()] ?? 'MON';
}

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function compact<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== null && v !== undefined),
  ) as Partial<T>;
}

function compactExtras(decided: RaceIntakeOutput): Record<string, unknown> {
  return compact({
    reference: decided.reference,
    weeklyKm: decided.weeklyKm,
    bodyMassKg: decided.bodyMassKg,
  });
}

function referenceFrom(decided: RaceIntakeOutput): ReferencePerformance | null {
  const ref = decided.reference;
  return ref
    ? {
        distanceMeters: ref.distanceMeters,
        seconds: ref.seconds,
        ...(ref.on ? { on: ref.on } : {}),
        source: 'DECLARED',
      }
    : null;
}

export function detailsFrom(
  decided: RaceIntakeOutput,
  draft: Record<string, unknown>,
): RaceDetails | null {
  const r = { ...draft, ...compact(decided.race) } as Record<string, unknown>;
  const target = typeof r.targetSeconds === 'number' ? r.targetSeconds : undefined;
  const kind = typeof r.kind === 'string' ? r.kind : 'ROAD_RUN';
  const distance = typeof r.distanceMeters === 'number' ? r.distanceMeters : undefined;
  const parsed = raceDetailsSchema.safeParse({
    kind,
    name:
      typeof r.name === 'string' && r.name.trim()
        ? r.name
        : `Prova de ${distance ? `${Math.round(distance / 100) / 10} km` : 'resistência'}`,
    date: r.date,
    distanceMeters: distance,
    ...(typeof r.startTime === 'string' ? { startTime: r.startTime } : {}),
    ...(typeof r.climate === 'string' ? { climate: r.climate } : {}),
    ...(typeof r.elevationGainMeters === 'number'
      ? { elevationGainMeters: r.elevationGainMeters }
      : {}),
    goalType: target ? 'TIME' : 'FINISH',
    ...(target ? { declaredTargetSeconds: target } : {}),
  });
  return parsed.success ? parsed.data : null;
}
