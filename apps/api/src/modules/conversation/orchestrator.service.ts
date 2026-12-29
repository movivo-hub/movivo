import { Inject, Injectable, Optional } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import {
  PERSONAS,
  personaOf,
  type CoachingProposal,
  type FixedChatReply,
  type PersonaKey,
  type SafetySignal,
  type SafetySignalKind,
  type StudentPreference,
  type Weekday,
} from '@movivo/shared';

import type { AgentContextSources } from '../../core/agents/agent-context';
import type { StateSlice } from '../../core/agents/agent-task';
import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import { BehaviorFlagsReader } from '../../core/behavior-flags/behavior-flags.reader';
import {
  planSessions,
  scheduledSessions,
  sessionExecutions,
  trainingPlans,
} from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { DomainEventBus } from '../../core/event-bus/event-bus.service';
import {
  RACE_INBOUND_EVENT,
  type RaceInboundEvent,
  type RaceInboundResult,
} from '../../core/event-bus/events';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { ExerciseCatalogProvider } from '../catalog/exercises/exercise-catalog-provider.service';
import type { CatalogExercise } from '../catalog/exercises/exercise-catalog';
import { rankEquivalents } from '../catalog/exercises/exercise-equivalence';
import { DecisionExecutor } from '../coaching/decision/decision-executor.service';
import {
  DecisionPipeline,
  type DecisionOutcome,
} from '../coaching/decision/decision-pipeline.service';
import { FaqService } from '../../core/attendance-rules/faq.service';
import {
  ForbiddenTopicsService,
  ForbiddenTopicsUnavailableError,
} from '../../core/attendance-rules/forbidden-topics.service';
import { L1GuardrailService } from '../../core/attendance-rules/l1-guardrail.service';
import { PublishedPolicies } from '../coaching/policy/published-policies';
import { SafetyService } from '../coaching/safety/safety.service';
import { signalOf } from '../coaching/safety/sentinel-rules';
import { OutboxRelay } from '../domain-events/outbox-relay';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { FoodChatService, type FoodChatReply } from './food-chat.service';
import { MealCoachService } from './meal-coach.service';
import { RecordUpdateService } from './record-update.service';
import type { FollowUpJob } from '../jobs/follow-up.contract';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { WHATSAPP_BUBBLE_SEPARATOR } from '../jobs/whatsapp-outbound.contract';
import { addDays, mondayOf } from '../planning/calc/week-planner';
import { isIntense } from '../planning/calc/load';
import { availabilityFromRoutine } from '../reassessment/routine-availability';
import {
  askedBefore,
  proposalAnswerOf,
  proposalQuestion,
  type ScheduleProposal,
} from './schedule-proposal';
import {
  scheduleRequestTask,
  scheduleRequestValidators,
  type ScheduleRequestInput,
  type ScheduleRequestOutput,
} from './schedule-request-task';
import { todayIn } from '../planning/plan-generation.service';
import {
  catalogProfileOf,
  contraindicationsOf,
  dislikedExerciseIds,
  exercisePreference,
  venueOf,
} from '../planning/inputs';
import { fold, healthRecords } from '../planning/tasks/common';
import { parseStateView } from '../planning/state-view';
import { TRAINING_START_PREFERENCE } from '../student-state/follow-up-start';
import { ObservationService } from '../student-state/observation.service';
import { StudentStateReader } from '../student-state/student-state.reader';
import { ScheduleService } from '../training/schedule.service';
import { shortenFactor } from '../training/session-adjustment';
import { TrainingLinkService } from '../training/training-link.service';
import { windowsFor, DomainCommands } from './domain-commands.service';
import {
  ANSWER_HOLD_EVENT,
  guardrailSummary,
  holdDomainOf,
  NEEDS_PROFESSIONAL_SUMMARY,
  safeReplySummary,
  technicalSummary,
  type AnswerHoldCause,
  type AnswerHoldDomain,
} from './answer-hold';
import {
  SAFE_ANSWER_CONCERN_MAX_CHARS,
  SAFE_ANSWER_MAX_CONCERNS,
  safeAnswerTask,
} from './safe-answer-task';
import {
  AGENT_INTENT,
  agentStatusOf,
  canRetryWithRoutes,
  heldSignals,
  withoutQuestions,
} from './agent/agent-outcome';
import { agentTopicsOf, questionsOf } from './agent/agent-topics';
import { ConversationAgentService } from './agent/conversation-agent.service';
import { answerTaskFor } from './answer-variants';
import * as msg from './messages';
import { bloodPressureOf, emergencySymptomConfirmed, textSignals } from './safety-text-rules';
import { isFoodQuestion } from './meal-words';
import {
  asksForSwap,
  declinesSwap,
  reportsDoneSwap,
  statedScopeOf,
  swapScopeOf,
  type SwapScope,
} from './swap-scope';
import { questionTopicOf, type QuestionTopic } from './question-domains';
import { modelPolicyFor, withPolicy, type Difficulty } from './model-policy';
import { PENDING_FLOW } from './pending-flows';
import { withReplyTo } from './reply-context';
import { alreadyInSlot, isSlotOnlyChange, planInstruction, slotLabel } from './routine-change';
import {
  dayLabel,
  nearestFreeDay,
  resolveDay,
  resolveSession,
  saysCannotTrain,
  type WeekSession,
} from './session-move';
import {
  isShortAnswer,
  matchPlanExercise,
  namedTarget,
  resolveRequestedTarget,
  type PlanExercise,
  type PlanMatch,
} from './swap-resolution';
import {
  KnowledgeRetrievalService,
  type EvidenceChunk,
} from '../../core/knowledge/knowledge-retrieval.service';
import {
  classifyTask,
  riskTask,
  SITUATION_GUIDANCE,
  situationViolations,
  substituteTask,
  type ClassifyOutput,
  type LegacySituationKind,
  type Situation,
} from './tasks';
import {
  acceptsTalk,
  asksForLink,
  CLINICAL_KINDS,
  EMERGENCY_KINDS,
  isExplicitHumanRequest,
  saysWorkoutNotDone,
  isLifeEvent,
  mentionsUnfinishedWorkout,
  minutesOf,
  PAIN_KINDS,
  yesOrNo,
} from './conversation-guards';
import { ExecutionService } from '../training/execution.service';
import { WorkoutLogService, type StudentClock } from '../training/workout-log.service';
import {
  FAILED,
  joinBubbles,
  multiTopicFacts,
  needsVoice,
  planRoute,
  strongestStatus,
  substantiveItems,
  withAskingRecord,
  type ItemOutcome,
} from './inbound-route';
import {
  classificationOf,
  primaryItem,
  routeInboundTask,
  type RouteItem,
  type RouteOutput,
} from './route-task';

const PROCESSED_TTL_SECONDS = 86_400;
const LEFT_WITHOUT_ANSWER_SUMMARY =
  'Mensagem do aluno ficou sem resposta: foram várias tentativas em cerca de 25 minutos, todas com falha. Leia a conversa e responda pelo painel.';
const ALERT_REPEAT_WINDOW_SECONDS = 30 * 60;
const GREETING_INTRO_TTL_SECONDS = 365 * 86_400;
const WORKOUT_LINK_TTL_SECONDS = 3 * 3600;
const PENDING_AVAILABILITY_TTL_SECONDS = 2 * 3600;
const OPEN_WORKOUT_TTL_SECONDS = 2 * 3600;
const ASKED_ONCE_TTL_SECONDS = 30 * 60;
const SCHEDULE_CLARIFY_TTL_SECONDS = 30 * 60;
const SCHEDULE_PROPOSAL_TTL_SECONDS = 30 * 60;
const TEAM_OFFER_TTL_SECONDS = 72 * 3600;
const MOVE_FAST_PATH_MAX_WORDS = 20;

export { mealByClock } from './meal-clock';
const PENDING_SWAP_TTL_SECONDS = 3 * 3600;

interface PendingSwap {
  planSessionKey: string;
  fromExerciseId: string;
  fromName: string;
  toExerciseId: string;
  toName: string;
  reason: 'EQUIPMENT' | 'DISCOMFORT' | 'PREFERENCE' | 'DIFFICULTY' | 'OTHER';
  why: string;
  requestedByStudent?: boolean;
}
function nextSessionOf(
  exercises: readonly PlanExercise[],
): { title: string; names: string[] } | null {
  const first = exercises[0];
  if (!first) return null;
  const names = exercises
    .filter((e) => e.planSessionKey === first.planSessionKey)
    .map((e) => e.name);
  return { title: first.sessionTitle ?? first.planSessionKey, names: [...new Set(names)] };
}

const WEEKDAYS: readonly Weekday[] = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const weekdayOfDate = (date: string): Weekday =>
  WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? 'MON';
const ALL_SLICES: readonly StateSlice[] = [
  'identity',
  'goals',
  'availability',
  'restrictions',
  'preferences',
  'training',
  'safety',
];

type ScheduleAgenda = Awaited<ReturnType<ConversationOrchestrator['scheduleAgenda']>>;

const MULTI_TOPIC = 'MULTI_TOPIC';

interface Speaker {
  sources: AgentContextSources;
  persona: PersonaKey;
  factsOnly?: boolean;
  difficulty?: Difficulty;
  message?: string;
}

interface RouteContext {
  userId: string;
  speaker: Speaker;
  view: ReturnType<typeof parseStateView>;
  today: string;
  weekday: Weekday;
  now: Date;
  timezone: string | null;
  raised: readonly SafetySignal[];
  searchQueries?: readonly string[];
}

export interface HandleInput {
  userId: string;
  text: string;
  messageIds: readonly string[];
  correlationId: string;
  replyTo?: string;
  receivedAt?: number;
  now?: Date;
}

export interface HandleResult {
  status: 'DUPLICATE' | 'EMERGENCY' | 'EXECUTED' | 'ASKED' | 'ESCALATED' | 'ANSWERED' | 'INFORMED';
  reply: string | null;
  intent?: string;
  situation?: { topic: QuestionTopic; situation: Situation; difficulty?: Difficulty };
  guarded?: boolean;
  facts?: Situation['facts'];
  alert?: string;
  proposal?: boolean;
  forwarded?: boolean;
  source?: FixedChatReply;
}

function proposalOf(
  action: CoachingProposal['action'],
  rationale: string,
  expectedOutcome: string,
  uncertainty: CoachingProposal['uncertainty'] = 'LOW',
): CoachingProposal {
  return {
    action,
    rationale: [rationale],
    evidence: [],
    assumptions: [],
    uncertainty,
    expectedOutcome,
  };
}

function factsOf(intent: string, situation?: Situation): HandleResult {
  const facts = situation
    ? { ...situation.facts, situacao: SITUATION_GUIDANCE[situation.kind as LegacySituationKind] }
    : {};
  return { status: 'ANSWERED', reply: null, intent, facts };
}

function foodResult(food: FoodChatReply, intent: string, { factsOnly }: Speaker): HandleResult {
  const alerts = factsOnly && food.status === 'LOGGED' ? (food.alerts ?? []) : [];
  const alert = joinBubbles(alerts);
  return {
    status: food.status === 'LOGGED' ? 'INFORMED' : 'ASKED',
    reply: food.messages
      .filter((message) => !alerts.includes(message))
      .join(WHATSAPP_BUBBLE_SEPARATOR),
    intent,
    ...(alert ? { alert } : {}),
  };
}

const FIXED_BY_HOLD: Partial<Record<AnswerHoldCause, FixedChatReply>> = {
  TECHNICAL: 'FIXED_TECHNICAL',
  GUARDRAIL: 'FIXED_ESCALATED',
};

@Injectable()
export class ConversationOrchestrator {
  constructor(
    private readonly db: TenantDatabase,
    private readonly runner: AgentRunner,
    private readonly state: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly pipeline: DecisionPipeline,
    private readonly executor: DecisionExecutor,
    private readonly safety: SafetyService,
    private readonly policies: PublishedPolicies,
    private readonly schedule: ScheduleService,
    private readonly commands: DomainCommands,
    private readonly catalog: ExerciseCatalogProvider,
    private readonly foodChat: FoodChatService,
    private readonly mealCoach: MealCoachService,
    private readonly records: RecordUpdateService,
    private readonly links: TrainingLinkService,
    private readonly executions: ExecutionService,
    private readonly workouts: WorkoutLogService,
    private readonly outbox: OutboxRelay,
    private readonly observations: ObservationService,
    private readonly queues: QueueManager,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly faq: FaqService,
    private readonly forbiddenTopics: ForbiddenTopicsService,
    private readonly guardrails: L1GuardrailService,
    private readonly flags: BehaviorFlagsReader,
    private readonly agent: ConversationAgentService,
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(KnowledgeRetrievalService)
    private readonly retrieval: KnowledgeRetrievalService | null = null,
    @Optional()
    @Inject(DomainEventBus)
    private readonly bus: DomainEventBus | null = null,
  ) {
    this.logger.setContext(ConversationOrchestrator.name);
  }

  async handle(input: HandleInput): Promise<HandleResult> {
    const processed = input.messageIds.map((id) =>
      this.keys.forUser(input.userId, 'conversation', 'processed', id),
    );
    if (processed.length > 0 && (await this.redis.exists(...processed)) === processed.length) {
      return { status: 'DUPLICATE', reply: null };
    }
    const result = await this.respond(input);
    for (const key of processed) await this.redis.set(key, '1', 'EX', PROCESSED_TTL_SECONDS);
    return result;
  }

  async leftWithoutAnswer(userId: string): Promise<void> {
    await this.openCase(
      userId,
      'NO_APPLICABLE_POLICY',
      'GENERAL',
      LEFT_WITHOUT_ANSWER_SUMMARY,
      'HIGH',
      { source: 'WHATSAPP', cause: 'LEFT_WITHOUT_ANSWER' },
    );
  }

  private async respond(input: HandleInput): Promise<HandleResult> {
    const result = await this.route(input);
    if (!result.situation) return result;
    const { situation, ...rest } = result;
    const now = input.now ?? new Date();
    const identity = (await this.state.read(input.userId, ['identity'], now)).slices.identity as
      { biologicalSex?: string | null } | undefined;
    const written = await this.answer(
      input.userId,
      input.text,
      situation.topic,
      {
        sources: withReplyTo(this.sources(input.userId, now), input.replyTo),
        persona: personaOf(identity?.biologicalSex),
        difficulty: situation.difficulty,
      },
      rest.intent ?? situation.situation.kind,
      { fallback: rest.reply ?? undefined, situation: situation.situation },
    );
    return {
      ...written,
      status: rest.status,
      intent: rest.intent ?? written.intent,
      ...(rest.guarded ? { guarded: true } : {}),
    };
  }

  async answerFoodPhoto(
    userId: string,
    question: string,
    foods: readonly string[],
    now: Date = new Date(),
  ): Promise<string> {
    const identity = (await this.state.read(userId, ['identity'], now)).slices.identity as
      { biologicalSex?: string | null } | undefined;
    const text = `${question.trim() || 'O que você acha dessa refeição?'}\n(Foto enviada pelo aluno. Alimentos vistos: ${foods.join(', ')}.)`;
    const answered = await this.answer(
      userId,
      text,
      'NUTRITION',
      { sources: this.sources(userId, now), persona: personaOf(identity?.biologicalSex) },
      'NUTRITION_QUESTION',
    );
    return answered.reply ?? msg.FALLBACK_MESSAGE;
  }

  private async route(input: HandleInput): Promise<HandleResult> {
    const { userId, text } = input;
    const now = input.now ?? new Date();
    const proposal = await this.takeScheduleProposal(userId, input.receivedAt);

    const sources = withReplyTo(this.sources(userId, now), input.replyTo);
    const stateRead = await this.state.read(userId, ALL_SLICES, now);
    const view = parseStateView(stateRead.slices as Record<string, unknown>);
    const identity = stateRead.slices.identity as
      { timezone?: string | null; biologicalSex?: string | null } | undefined;
    const timezone = identity?.timezone;
    const persona = personaOf(identity?.biologicalSex);
    const speaker: Speaker = { sources, persona };
    const today = todayIn(timezone ?? null, now);
    const weekday = WEEKDAYS[new Date(`${today}T00:00:00Z`).getUTCDay()] ?? 'MON';

    const allergens = healthRecords(stateRead.slices as Record<string, unknown>)
      .filter((record) => record.kind === 'FOOD_ALLERGY')
      .map((record) => record.summary.replace(/\s*\(.*\)\s*$/, '').trim());
    const signals = await this.detectSignals(userId, text, sources, allergens);
    const raised = signals.length > 0 ? await this.raiseSignals(userId, signals) : [];
    const safetyReply = await this.safetyReply(userId, text, raised, speaker);
    if (safetyReply) return { ...safetyReply, guarded: true };
    const wantsTeam = await this.teamOfferAnswer(userId, text);
    if (wantsTeam) return wantsTeam;

    const governed = await this.governance(userId, text);
    if (governed) return governed;

    const decided =
      proposal && (await this.scheduleProposalAnswer(userId, text, proposal, view, today, speaker));
    if (decided) return decided;

    const answered = await this.swapScopeAnswer(userId, text, today, speaker);
    if (answered) return answered;

    const confirmedWeek = await this.availabilityAnswer(userId, text, view, today, now);
    if (confirmedWeek) return confirmedWeek;

    const closed = await this.openWorkoutAnswer(userId, text, { now, today });
    if (closed) return closed;

    const clarified = await this.scheduleClarifyAnswer(userId, text, view, today, speaker);
    if (clarified) return clarified;

    const photoChecked = await this.foodChat.answerPhotoCheck(userId, text, now);
    if (photoChecked) {
      return {
        status: photoChecked.status === 'LOGGED' ? 'INFORMED' : 'ASKED',
        reply: photoChecked.messages.join(WHATSAPP_BUBBLE_SEPARATOR),
        intent: 'FOOD_CORRECTION',
      };
    }

    const mealAnswered = await this.foodChat.answerMealQuestion(userId, text, now);
    if (mealAnswered) {
      return {
        status: mealAnswered.status === 'LOGGED' ? 'INFORMED' : 'ASKED',
        reply: mealAnswered.messages.join(WHATSAPP_BUBBLE_SEPARATOR),
        intent: 'FOOD_LOG',
      };
    }

    const racePending = await this.raceRoute(userId, text, 'PENDING', persona, now);
    if (racePending) return racePending;

    const ctx: RouteContext = {
      userId,
      speaker,
      view,
      today,
      weekday,
      now,
      timezone: timezone ?? null,
      raised,
    };
    if (await this.routesTopics()) return this.routed(ctx, text, input.correlationId);
    const classified = await this.runner.run(
      classifyTask,
      { message: text, todayWeekday: weekday },
      { userId, sources },
    );
    const intent = classified.output;
    this.logger.info(
      { userId, intent: intent.intent, event: 'conversation_classified' },
      'mensagem classificada',
    );
    await this.captureReports(userId, intent, today, input.correlationId);
    return this.afterClassification(ctx, intent, text);
  }

  private async routesTopics(): Promise<boolean> {
    const flags = await this.flags.current();
    const routes = flags.conversationContext === 'turns' && flags.conversationQuality === 'v2';
    if (!routes && flags.conversationEngine === 'agent') {
      this.logger.warn(
        { event: 'conversation_engine_downgraded' },
        'motor do agente pede qualidade nova e conversa em turnos: seguem as rotas',
      );
    }
    return routes;
  }

  private async usesAgent(): Promise<boolean> {
    return (await this.flags.current()).conversationEngine === 'agent';
  }

  private async routed(
    ctx: RouteContext,
    text: string,
    correlationId: string,
  ): Promise<HandleResult> {
    const routed = (
      await this.runner.run(
        routeInboundTask,
        { message: text, todayWeekday: ctx.weekday },
        { userId: ctx.userId, sources: ctx.speaker.sources },
      )
    ).output;
    const usesAgent = await this.usesAgent();
    if (!usesAgent) return this.routedReply(ctx, text, routed, correlationId, false);
    const difficulty = routed.reasoning;
    const speaker: Speaker = { ...ctx.speaker, difficulty };
    const result = await this.routedReply({ ...ctx, speaker }, text, routed, correlationId, true);
    const { situation } = result;
    return situation ? { ...result, situation: { ...situation, difficulty } } : result;
  }

  private async routedReply(
    ctx: RouteContext,
    text: string,
    routed: RouteOutput,
    correlationId: string,
    usesAgent: boolean,
  ): Promise<HandleResult> {
    const lead = primaryItem(routed);
    const primary = classificationOf(lead, routed);
    this.logger.info(
      {
        userId: ctx.userId,
        intents: routed.items.map((item) => item.intent),
        effort: routed.reasoning,
        event: 'conversation_routed',
      },
      'mensagem separada por assunto',
    );
    await this.captureReports(ctx.userId, primary, ctx.today, correlationId);
    const substantive = substantiveItems(routed.items);
    if (substantive.length > 0 && usesAgent) {
      const swapAlone = substantive.length === 1 && substantive[0]?.intent === 'EXERCISE_SWAP';
      const handled =
        (await this.careFor(
          ctx,
          text,
          routed.items.map((item) => item.intent),
          primary.intent,
          swapAlone,
        )) ?? (await this.agentTurn(ctx, text, routed, correlationId));
      if (handled) return handled;
    }
    if (substantive.length <= 1) {
      const single = substantive[0] ?? lead;
      const searchQueries = single.question ? [single.question] : undefined;
      return this.afterClassification(
        { ...ctx, searchQueries },
        single === lead ? primary : classificationOf(single, routed),
        text,
      );
    }
    const intents = routed.items.map((item) => item.intent);
    const care = await this.careFor(ctx, text, intents, primary.intent, false);
    if (care) {
      this.logger.info(
        { userId: ctx.userId, intents, event: 'conversation_topics_dropped_for_care' },
        'assuntos da mensagem deixados para o cuidado',
      );
      return care;
    }
    return this.multiTopic(ctx, text, routed);
  }

  private async agentTurn(
    ctx: RouteContext,
    text: string,
    routed: RouteOutput,
    correlationId: string,
  ): Promise<HandleResult | null> {
    const { userId, speaker } = ctx;
    const startedAt = Date.now();
    const cited = (await this.guardrails.evaluate(text, '')).map((flag) => flag.label);
    const signals = heldSignals(routed.items, cited);
    const factsCtx: RouteContext = {
      ...ctx,
      speaker: { ...speaker, factsOnly: true, message: text },
    };
    const outcome = await this.agent.reply({
      ...ctx,
      ...speaker,
      text,
      correlationId,
      items: routed.items,
      signals,
      sensitive: cited.length > 0 || ctx.raised.length > 0,
      difficulty: routed.reasoning,
      ports: {
        flow: (intent, excerpt) =>
          this.dispatch(factsCtx, classificationOf({ ...intent, text: excerpt }, routed), excerpt),
        moveSession: (from, to) => this.moveByDate(userId, from, to, ctx.today, text),
        recordWeight: (kg) => this.records.recordWeight(userId, kg, ctx.now),
        recordWorkout: async (report) => {
          const logged = await this.workouts.record(userId, report, ctx);
          return (
            logged && { status: 'EXECUTED', reply: msg.workoutLoggedMessage(logged, ctx.today) }
          );
        },
        shoppingList: (request) => this.mealCoach.shoppingList(userId, request),
        openCase: async (summary) => {
          const domain = holdDomainOf(agentTopicsOf(routed.items).topic);
          await this.openCase(userId, 'NO_APPLICABLE_POLICY', domain, summary, 'NORMAL');
          return { status: 'ESCALATED', reply: null };
        },
        evidence: async (questions) =>
          (await this.retrieval?.evidenceForQuestions([...questions])) ?? [],
      },
    });
    const { topic, effects } = outcome;
    const oneTopic = substantiveItems(routed.items).length === 1;
    await this.stampProposal(userId, effects.literals);
    const hold = { userId, topic, domain: holdDomainOf(topic), intent: AGENT_INTENT };
    if (outcome.kind === 'FAILED') {
      const delivered = joinBubbles([...effects.confirmations, ...effects.literals]);
      const retry = canRetryWithRoutes(effects, Date.now() - startedAt);
      this.logger.warn(
        { userId, event: 'conversation_agent_failed', retry, err: outcome.error },
        'agente do chat sem resposta',
      );
      if (retry) return null;
      if (delivered && (oneTopic || questionsOf(routed.items).length === 0)) {
        return { status: 'EXECUTED', reply: delivered, intent: AGENT_INTENT };
      }
      return this.holdAnswer({
        ...hold,
        cause: 'TECHNICAL',
        summary: technicalSummary(outcome.error),
        reply: joinBubbles([
          ...effects.confirmations,
          msg.TECHNICAL_HOLD_MESSAGE,
          ...effects.literals,
        ]) as string,
        error: outcome.error,
      });
    }
    if (outcome.kind === 'UNSAFE') {
      const safe = await this.safeReply({
        ...hold,
        text,
        speaker,
        concerns: outcome.concerns,
      });
      const reply = joinBubbles([...effects.confirmations, safe.reply, ...effects.literals]);
      return { ...safe, reply };
    }
    const spoken = effects.asked ? withoutQuestions(outcome.reply) : outcome.reply;
    const opening = (effects.answered || effects.asked) && oneTopic ? null : spoken;
    const reply = joinBubbles([opening, ...effects.literals]) as string;
    if ((outcome.needsProfessional && !effects.forwarded) || signals.length > 0) {
      return this.holdAnswer({
        ...hold,
        cause: 'NEEDS_PROFESSIONAL',
        summary: signals.length > 0 ? guardrailSummary(signals) : NEEDS_PROFESSIONAL_SUMMARY,
        reply,
      });
    }
    return { status: agentStatusOf(effects), reply, intent: AGENT_INTENT };
  }

  private async afterClassification(
    ctx: RouteContext,
    intent: ClassifyOutput,
    text: string,
  ): Promise<HandleResult> {
    const care = await this.careFor(
      ctx,
      text,
      [intent.intent],
      intent.intent,
      intent.intent === 'EXERCISE_SWAP',
    );
    return care ?? this.dispatch(ctx, intent, text);
  }

  private async careFor(
    ctx: RouteContext,
    text: string,
    intents: readonly string[],
    label: string,
    swapAlone: boolean,
  ): Promise<HandleResult | null> {
    const { userId, speaker, raised } = ctx;
    if (intents.includes('LIFE_EVENT') || isLifeEvent(text)) return this.lifeEvent(ctx, text);
    const pain =
      intents.includes('PAIN_OR_SYMPTOM') || raised.some((signal) => PAIN_KINDS.has(signal.kind));
    if (pain && !swapAlone) return this.painAnswer(userId, text, speaker, label);
    if (raised.some((signal) => CLINICAL_KINDS.has(signal.kind)) && !swapAlone) {
      return this.answer(userId, text, 'HEALTH', speaker, label, {
        searchQueries: ctx.searchQueries,
      });
    }
    return null;
  }

  private lifeEvent(ctx: RouteContext, text: string): Promise<HandleResult> {
    return this.answer(ctx.userId, text, 'MOTIVATION', ctx.speaker, 'LIFE_EVENT', {
      situation: { kind: 'LIFE_EVENT', facts: {}, mustInclude: [] },
    });
  }

  private async multiTopic(
    ctx: RouteContext,
    text: string,
    routed: RouteOutput,
  ): Promise<HandleResult> {
    const plan = planRoute(routed.items);
    if (plan.dropped.length > 0 || plan.deferred.length > 0) {
      this.logger.info(
        {
          userId: ctx.userId,
          dropped: plan.dropped,
          deferred: plan.deferred.map((item) => item.intent),
          event: 'conversation_topics_set_aside',
        },
        'assuntos da mensagem deixados de lado',
      );
    }
    const records: ItemOutcome[] = [];
    const setAside: RouteItem[] = [];
    let asking: ItemOutcome | null = null;
    for (const item of plan.records) {
      if (asking) setAside.push(item);
      else {
        const outcome = await this.outcomeOf(ctx, item, routed);
        if (outcome.status === 'ASKED') asking = outcome;
        else records.push(outcome);
      }
    }
    const settled = asking ? withAskingRecord(plan, setAside) : plan;
    const flow = asking ?? (settled.flow ? await this.outcomeOf(ctx, settled.flow, routed) : null);
    const link = plan.link ? msg.linkMessage(await this.links.current(ctx.userId, ctx.now)) : null;
    const executed = [...records, ...(flow ? [flow] : [])].map((outcome) => outcome.status);
    const literal = records.map((outcome) => outcome.reply);
    if (!needsVoice(settled, records)) {
      return {
        status: strongestStatus([...executed, ...(link ? ['INFORMED'] : [])]),
        reply: joinBubbles([...literal, asking?.reply, link]),
        intent: MULTI_TOPIC,
      };
    }
    const [first, second] = plan.questions;
    const voice = await this.answer(
      ctx.userId,
      text,
      first ? questionTopicOf(first.intent) : 'GENERAL',
      ctx.speaker,
      MULTI_TOPIC,
      {
        fallback: joinBubbles(literal) ?? undefined,
        situation: {
          kind: MULTI_TOPIC,
          facts: multiTopicFacts(settled, records, flow),
          mustInclude: [],
        },
        ...(second ? { alsoTopic: questionTopicOf(second.intent) } : {}),
        searchQueries: plan.questions.map((question) => question.question ?? question.text),
      },
    );
    return {
      status: strongestStatus([...executed, voice.status]),
      reply: joinBubbles([voice.reply, flow?.status === FAILED ? null : flow?.reply, link]),
      intent: MULTI_TOPIC,
      ...(voice.source ? { source: voice.source } : {}),
    };
  }

  private async outcomeOf(
    ctx: RouteContext,
    item: RouteItem,
    routed: RouteOutput,
  ): Promise<ItemOutcome> {
    try {
      const result = await this.dispatch(ctx, classificationOf(item, routed), item.text);
      return { item, reply: result.reply, status: result.status };
    } catch (error) {
      this.logger.warn(
        { userId: ctx.userId, intent: item.intent, err: error, event: 'conversation_topic_failed' },
        'assunto da mensagem sem execução',
      );
      return { item, reply: null, status: FAILED };
    }
  }

  private async dispatch(
    ctx: RouteContext,
    intent: ClassifyOutput,
    text: string,
  ): Promise<HandleResult> {
    const { userId, speaker, view, today, now, timezone } = ctx;
    const asked = { searchQueries: ctx.searchQueries };
    if (
      (intent.intent === 'RECORD_UPDATE' || intent.intent === 'WORKOUT_REPORT') &&
      mentionsUnfinishedWorkout(text)
    ) {
      return this.workoutReport(userId, text, speaker, { now, today }, intent.intent);
    }

    switch (intent.intent) {
      case 'LIFE_EVENT':
        return this.lifeEvent(ctx, text);
      case 'PAIN_OR_SYMPTOM':
        return this.painAnswer(userId, text, speaker, intent.intent);
      case 'UNAVAILABILITY':
        return this.unavailability(userId, intent, view, today, now);
      case 'SESSION_MOVE':
        return this.moveSession(userId, intent, today, text, view, speaker);
      case 'SESSION_ADD':
      case 'ROUTINE_CHANGE':
        return this.scheduleRequest(
          userId,
          text,
          intent.intent,
          intent.intent === 'SESSION_ADD' ? 'EXTRA_THIS_WEEK' : 'ROUTINE_CHANGE',
          view,
          today,
          speaker,
        );
      case 'RACE_PLANNING':
      case 'FUELING_FEEDBACK': {
        const raced = await this.raceRoute(
          userId,
          text,
          intent.intent === 'RACE_PLANNING' ? 'INTAKE' : 'FEEDBACK',
          speaker.persona,
          now,
        );
        return raced ?? this.answer(userId, text, 'TRAINING', speaker, intent.intent, asked);
      }
      case 'SHORT_ON_TIME':
        return this.shortOnTime(userId, intent, today);
      case 'START_DATE':
        return this.startDate(userId, text, intent, today);
      case 'EXERCISE_SWAP':
        return this.exerciseSwap(userId, text, intent, view, today, now, speaker);
      case 'MEAL_SUGGESTION':
        return this.mealSuggestion(userId, text, intent, view, now, timezone);
      case 'RECIPE_REQUEST':
        return this.recipe(userId, text, intent, view, now, timezone);
      case 'FOOD_LOG': {
        if (isFoodQuestion(text)) {
          const queried = await this.foodChat.queryText(userId, text, now);
          return {
            status: queried.status === 'ANSWERED' ? 'ANSWERED' : 'ASKED',
            reply: queried.messages.join(WHATSAPP_BUBBLE_SEPARATOR),
            intent: 'FOOD_QUERY',
          };
        }
        const logged = await this.foodChat.logText(userId, text, now, {
          factsOnly: speaker.factsOnly,
        });
        return foodResult(logged, intent.intent, speaker);
      }
      case 'FOOD_QUERY': {
        const queried = await this.foodChat.queryText(userId, text, now);
        return {
          status: queried.status === 'ANSWERED' ? 'ANSWERED' : 'ASKED',
          reply: queried.messages.join(WHATSAPP_BUBBLE_SEPARATOR),
          intent: intent.intent,
        };
      }
      case 'FOOD_CORRECTION': {
        const corrected =
          (await this.foodChat.correct(
            userId,
            text,
            { meal: intent.mealSlot ?? null, yesterday: intent.mealDay === 'YESTERDAY' },
            now,
            { factsOnly: speaker.factsOnly },
          )) ?? (await this.foodChat.logText(userId, text, now, { factsOnly: speaker.factsOnly }));
        return foodResult(corrected, intent.intent, speaker);
      }
      case 'WATER_LOG': {
        if (!intent.waterMl) {
          return { status: 'ASKED', reply: msg.ASK_WATER_AMOUNT_MESSAGE, intent: intent.intent };
        }
        const water = await this.foodChat.addWater(userId, intent.waterMl, now);
        return {
          status: 'INFORMED',
          reply: water.messages.join(WHATSAPP_BUBBLE_SEPARATOR),
          intent: intent.intent,
        };
      }
      case 'WORKOUT_REPORT':
        return this.workoutReport(userId, text, speaker, { now, today }, intent.intent);
      case 'LINK_REQUEST':
        return {
          status: 'INFORMED',
          reply: msg.linkMessage(await this.links.current(userId, now)),
          intent: intent.intent,
        };
      case 'HUMAN_REVIEW':
        if (!isExplicitHumanRequest(text)) {
          return this.answer(userId, text, 'GENERAL', speaker, intent.intent, asked);
        }
        await this.openCase(
          userId,
          'STUDENT_REVIEW_REQUEST',
          'GENERAL',
          'O aluno pediu revisão humana pelo WhatsApp.',
          'HIGH',
        );
        return {
          status: 'ESCALATED',
          reply: msg.HUMAN_REVIEW_MESSAGE,
          intent: intent.intent,
          situation: {
            topic: 'GENERAL',
            situation: { kind: 'HUMAN_REVIEW_OPENED', facts: { holdHours: 24 }, mustInclude: [] },
          },
        };
      case 'WELLBEING_REPORT':
        return { status: 'INFORMED', reply: null, intent: intent.intent };
      case 'GREETING': {
        const introKey = this.keys.forUser(userId, 'conversation', 'greeting-intro');
        const firstContact =
          (await this.redis.set(introKey, '1', 'EX', GREETING_INTRO_TTL_SECONDS, 'NX')) !== null;
        return {
          status: 'INFORMED',
          reply: firstContact
            ? msg.greetingMessage(PERSONAS[speaker.persona])
            : msg.SHORT_GREETING_MESSAGE,
          intent: intent.intent,
          situation: {
            topic: 'GENERAL',
            situation: {
              kind: 'GREETING',
              facts: { persona: PERSONAS[speaker.persona].name, firstContact },
              mustInclude: [],
            },
          },
        };
      }
      case 'OUT_OF_SCOPE':
        return {
          status: 'INFORMED',
          reply: msg.OUT_OF_SCOPE_MESSAGE,
          intent: intent.intent,
          situation: {
            topic: 'GENERAL',
            situation: { kind: 'OUT_OF_SCOPE', facts: {}, mustInclude: [] },
          },
        };
      case 'RECORD_UPDATE':
        return this.recordUpdate(userId, text, now, intent.intent);
      case 'TRAINING_QUESTION':
      case 'NUTRITION_QUESTION':
      case 'HEALTH_QUESTION':
      case 'FOOD_DIFFICULTY':
      case 'MOTIVATION':
        return this.answer(
          userId,
          text,
          questionTopicOf(intent.intent),
          speaker,
          intent.intent,
          asked,
        );
    }
  }

  private async safetyReply(
    userId: string,
    text: string,
    raised: readonly SafetySignal[],
    speaker: Speaker,
  ): Promise<HandleResult | null> {
    const emergency = raised.find((signal) => signal.severity === 'EMERGENCY');
    if (emergency) {
      if (await this.firstAlertOf(userId, emergency.kind)) {
        const allergy = emergency.kind === 'ALLERGIC_REACTION';
        return {
          status: 'EMERGENCY',
          reply: allergy ? msg.ALLERGY_EMERGENCY_MESSAGE : msg.EMERGENCY_MESSAGE,
          situation: {
            topic: 'HEALTH',
            situation: {
              kind: allergy ? 'ALLERGIC_REACTION' : 'EMERGENCY',
              facts: { signal: emergency.kind },
              mustInclude: ['192'],
            },
          },
        };
      }
      return this.answer(userId, text, 'HEALTH', speaker, 'EMERGENCY_FOLLOW_UP');
    }
    const distressByRule = textSignals(text).some((signal) => signal.kind === 'MENTAL_DISTRESS');
    if (
      raised.some((signal) => signal.kind === 'MENTAL_DISTRESS') &&
      (distressByRule || !isLifeEvent(text))
    ) {
      if (await this.firstAlertOf(userId, 'MENTAL_DISTRESS')) {
        return {
          status: 'ESCALATED',
          reply: msg.MENTAL_DISTRESS_MESSAGE,
          intent: 'MENTAL_DISTRESS',
          situation: {
            topic: 'HEALTH',
            situation: { kind: 'MENTAL_DISTRESS', facts: {}, mustInclude: ['188', '192'] },
          },
        };
      }
      return this.answer(userId, text, 'MOTIVATION', speaker, 'MENTAL_DISTRESS');
    }
    if (raised.some((signal) => signal.kind === 'EATING_DISORDER_SIGNS')) {
      await this.redis.set(this.teamOfferKey(userId), '1', 'EX', TEAM_OFFER_TTL_SECONDS);
      return {
        status: 'ESCALATED',
        reply: msg.EATING_CARE_MESSAGE,
        intent: 'EATING_DISORDER_SIGNS',
        situation: {
          topic: 'HEALTH',
          situation: { kind: 'EATING_DISORDER_SIGNS', facts: {}, mustInclude: ['equipe'] },
        },
      };
    }
    if (raised.some((signal) => signal.kind === 'HIGH_BLOOD_PRESSURE')) {
      const bp = bloodPressureOf(text);
      if (bp) {
        return {
          status: 'ESCALATED',
          reply: msg.bloodPressureMessage(bp),
          intent: 'HIGH_BLOOD_PRESSURE',
          situation: {
            topic: 'HEALTH',
            situation: {
              kind: 'HIGH_BLOOD_PRESSURE',
              facts: { systolic: bp.systolic, diastolic: bp.diastolic },
              mustInclude: ['192', String(Math.floor(bp.systolic / 10))],
            },
          },
        };
      }
    }
    return null;
  }

  private teamOfferKey(userId: string): string {
    return this.keys.forUser(userId, 'conversation', 'team-offer');
  }

  private async teamOfferAnswer(userId: string, text: string): Promise<HandleResult | null> {
    const offered = (await this.redis.del(this.teamOfferKey(userId))) > 0;
    if (!offered || !isShortAnswer(text) || !acceptsTalk(text)) return null;
    await this.openCase(
      userId,
      'STUDENT_REVIEW_REQUEST',
      'NUTRITION',
      'O aluno aceitou conversar com a equipe depois de um relato delicado sobre alimentação. Chamar por aqui, com acolhimento.',
      'HIGH',
    );
    return {
      status: 'ESCALATED',
      reply: msg.TEAM_CONTACT_MESSAGE,
      intent: 'HUMAN_REVIEW',
      guarded: true,
    };
  }

  private async firstAlertOf(userId: string, kind: string): Promise<boolean> {
    const key = this.keys.forUser(userId, 'conversation', 'alert-sent', kind);
    return (await this.redis.set(key, '1', 'EX', ALERT_REPEAT_WINDOW_SECONDS, 'NX')) !== null;
  }

  private async painAnswer(
    userId: string,
    text: string,
    speaker: Speaker,
    intentLabel: string,
  ): Promise<HandleResult> {
    const result = await this.answer(userId, text, 'RECOVERY', speaker, intentLabel, {
      fallback: msg.PAIN_MESSAGE,
    });
    if (!asksForLink(text) || !result.reply) return result;
    const link = msg.linkMessage(await this.links.current(userId));
    return { ...result, reply: `${result.reply}${WHATSAPP_BUBBLE_SEPARATOR}${link}` };
  }

  private async recentExecutions(userId: string, today: string) {
    return this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({
          id: sessionExecutions.id,
          status: sessionExecutions.status,
          performedOn: sessionExecutions.performedOn,
          title: planSessions.title,
        })
        .from(sessionExecutions)
        .leftJoin(planSessions, eq(planSessions.id, sessionExecutions.planSessionId))
        .where(
          and(
            eq(sessionExecutions.userId, userId),
            gte(sessionExecutions.performedOn, addDays(today, -1)),
          ),
        )
        .orderBy(desc(sessionExecutions.performedOn), desc(sessionExecutions.startedAt))
        .limit(4),
    );
  }

  private async workoutReport(
    userId: string,
    text: string,
    speaker: Speaker,
    clock: StudentClock,
    intentLabel: string,
  ): Promise<HandleResult> {
    const { today } = clock;
    const recent = await this.recentExecutions(userId, today);
    const open = recent.find((execution) => execution.status === 'IN_PROGRESS');
    if (open) {
      const closed = await this.settleOpenWorkout(userId, open, text, clock);
      if (closed) return closed;
      const { id, title, performedOn } = open;
      await this.redis.set(
        this.openWorkoutKey(userId),
        JSON.stringify({ id, title, performedOn } satisfies msg.OpenWorkout),
        'EX',
        OPEN_WORKOUT_TTL_SECONDS,
      );
      if (await this.askedBefore(userId, 'open-workout', open.id)) {
        return this.answer(userId, text, 'TRAINING', speaker, intentLabel, {
          situation: {
            kind: 'OPEN_WORKOUT',
            facts: { workout: msg.openWorkoutName(open, today) },
            mustInclude: [],
          },
        });
      }
      return { status: 'ASKED', reply: msg.workoutOpenMessage(open, today), intent: intentLabel };
    }
    const doneToday = recent.some(
      (execution) =>
        execution.performedOn === today &&
        (execution.status === 'COMPLETED' || execution.status === 'PARTIAL'),
    );
    const linkKey = this.keys.forUser(userId, 'conversation', 'workout-link');
    const sendLink =
      !doneToday &&
      (await this.redis.set(linkKey, '1', 'EX', WORKOUT_LINK_TTL_SECONDS, 'NX')) !== null;
    if (sendLink) {
      return {
        status: 'INFORMED',
        reply: msg.workoutReportMessage(await this.links.shortUrl(userId)),
        intent: intentLabel,
      };
    }
    return this.answer(userId, text, 'TRAINING', speaker, intentLabel);
  }

  private openWorkoutKey(userId: string): string {
    return this.keys.forUser(userId, 'conversation', PENDING_FLOW.openWorkout);
  }

  private async openWorkoutAnswer(
    userId: string,
    text: string,
    clock: StudentClock,
  ): Promise<HandleResult | null> {
    const raw = await this.redis.get(this.openWorkoutKey(userId));
    if (!raw || !isShortAnswer(text)) return null;
    return this.settleOpenWorkout(userId, JSON.parse(raw) as msg.OpenWorkout, text, clock);
  }

  private async settleOpenWorkout(
    userId: string,
    open: msg.OpenWorkout,
    text: string,
    clock: StudentClock,
  ): Promise<HandleResult | null> {
    const minutes = minutesOf(text);
    if (minutes !== null) return this.closeOpenWorkout(userId, open, minutes, clock);
    return saysWorkoutNotDone(text) ? this.abandonOpenWorkout(userId, open, clock) : null;
  }

  private async abandonOpenWorkout(
    userId: string,
    open: msg.OpenWorkout,
    { now, today }: StudentClock,
  ): Promise<HandleResult> {
    await this.redis.del(this.openWorkoutKey(userId));
    try {
      await this.executions.finish(
        userId,
        open.id,
        { status: 'ABANDONED', rpe: null, durationMinutes: null, enjoyment: null, painReports: [] },
        now,
      );
    } catch (err: unknown) {
      this.logger.warn(
        { userId, err, event: 'chat_abandon_failed' },
        'treino aberto não encerrado',
      );
    }
    return {
      status: 'EXECUTED',
      reply: msg.workoutAbandonedMessage(open, today),
      intent: 'WORKOUT_REPORT',
    };
  }

  private async askedBefore(userId: string, flow: string, signature: string): Promise<boolean> {
    const key = this.keys.forUser(userId, 'conversation', 'asked', flow);
    const previous = await this.redis.get(key);
    if (previous === signature) return true;
    await this.redis.set(key, signature, 'EX', ASKED_ONCE_TTL_SECONDS);
    return false;
  }

  private async closeOpenWorkout(
    userId: string,
    open: msg.OpenWorkout,
    minutes: number,
    { now, today }: StudentClock,
  ): Promise<HandleResult> {
    await this.redis.del(this.openWorkoutKey(userId));
    try {
      await this.executions.finish(
        userId,
        open.id,
        {
          status: 'COMPLETED',
          rpe: null,
          durationMinutes: minutes,
          enjoyment: null,
          painReports: [],
        },
        now,
      );
    } catch (err: unknown) {
      this.logger.warn({ userId, err, event: 'chat_finish_failed' }, 'treino aberto não fechado');
      return {
        status: 'INFORMED',
        reply: msg.workoutReportMessage(await this.links.shortUrl(userId)),
        intent: 'WORKOUT_REPORT',
      };
    }
    return {
      status: 'EXECUTED',
      reply: msg.workoutClosedMessage(open, today, minutes),
      intent: 'WORKOUT_REPORT',
    };
  }

  private async captureReports(
    userId: string,
    intent: ClassifyOutput,
    today: string,
    correlationId: string,
  ): Promise<void> {
    const reports = intent.reports ?? [];
    const pure = intent.intent === 'WELLBEING_REPORT';
    if (reports.length === 0 && !pure) return;
    try {
      if (reports.length > 0) {
        await this.observations.record(
          userId,
          today,
          reports.map((r) => ({
            kind: r.kind,
            score: r.score ?? null,
            valueNum: r.valueNum ?? null,
            phase: r.phase ?? 'NONE',
            note: r.note ?? null,
          })),
          'CHAT',
        );
      }
      const job: FollowUpJob = {
        kind: 'SPECIALIST_DAILY',
        userId,
        source: 'CHAT',
        replyAlways: pure,
      };
      await this.queues.enqueue(QUEUE.studentFollowUp, 'specialist-daily-chat', job, {
        jobId: `specialist-chat_${userId}_${correlationId}`,
        delay: 2_000,
      });
    } catch (err: unknown) {
      this.logger.warn({ userId, err, event: 'wellbeing_capture_failed' }, 'relatos não gravados');
    }
  }

  private async unavailability(
    userId: string,
    intent: ClassifyOutput,
    view: ReturnType<typeof parseStateView>,
    today: string,
    now: Date,
    confirmed = false,
  ): Promise<HandleResult> {
    if (!intent.availableWeekdays || intent.availableWeekdays.length === 0) {
      return { status: 'ASKED', reply: msg.ASK_AVAILABLE_DAYS_MESSAGE, intent: intent.intent };
    }
    if (!confirmed) {
      await this.redis.set(
        this.pendingAvailabilityKey(userId),
        JSON.stringify({ availableWeekdays: intent.availableWeekdays }),
        'EX',
        PENDING_AVAILABILITY_TTL_SECONDS,
      );
      return {
        status: 'ASKED',
        reply: msg.confirmAvailabilityMessage(msg.weekdayList(intent.availableWeekdays)),
        intent: intent.intent,
      };
    }
    const weekStart = mondayOf(today);
    const windows = windowsFor(intent.availableWeekdays, view.availability?.windows ?? []);

    const recorded = await this.executor.decideAndRun(
      userId,
      'conversation.unavailability',
      proposalOf(
        {
          type: 'RECORD_CONSTRAINT',
          constraint: { kind: 'AVAILABILITY_OVERRIDE', weekStart, windows },
        },
        `O aluno informou que nesta semana só pode treinar ${msg.weekdayList(intent.availableWeekdays)}.`,
        'A agenda da semana respeita os dias informados.',
      ),
      (tx) =>
        this.commands.recordConstraint(
          tx,
          userId,
          {
            type: 'RECORD_CONSTRAINT',
            constraint: { kind: 'AVAILABILITY_OVERRIDE', weekStart, windows },
          },
          today,
        ),
    );
    if (recorded.verdict !== 'EXECUTE') return this.notExecuted(recorded, intent.intent);

    const action = await this.schedule.proposeWeek(userId, now);
    if (!action)
      return { status: 'EXECUTED', reply: msg.NOTHING_TO_MOVE_MESSAGE, intent: intent.intent };
    const moved = await this.executor.decideAndRun(
      userId,
      'conversation.reschedule_week',
      proposalOf(
        action,
        'Reorganizar a semana nos dias disponíveis, sem empilhar o que foi perdido.',
        'Sessões-chave mantidas na semana.',
      ),
      (tx, decisionId) => this.commands.rescheduleWeek(tx, userId, action, decisionId),
    );
    if (moved.verdict !== 'EXECUTE') return this.notExecuted(moved, intent.intent);

    const titles = await this.titlesOf(userId, [
      ...action.assignments.map((a) => a.planSessionKey),
      ...action.dropped,
    ]);
    return {
      status: 'EXECUTED',
      reply: msg.rescheduledMessage(
        action.assignments.map((a) => ({
          title: titles.get(a.planSessionKey) ?? 'treino',
          date: a.date,
        })),
        action.dropped.map((key) => titles.get(key) ?? 'um treino'),
      ),
      intent: intent.intent,
    };
  }

  private pendingAvailabilityKey(userId: string): string {
    return this.keys.forUser(userId, 'conversation', PENDING_FLOW.availability);
  }

  private async availabilityAnswer(
    userId: string,
    text: string,
    view: ReturnType<typeof parseStateView>,
    today: string,
    now: Date,
  ): Promise<HandleResult | null> {
    const raw = await this.redis.get(this.pendingAvailabilityKey(userId));
    if (!raw || !isShortAnswer(text)) return null;
    const answer = yesOrNo(text);
    if (answer === 'NO') {
      await this.redis.del(this.pendingAvailabilityKey(userId));
      return { status: 'INFORMED', reply: msg.AVAILABILITY_KEPT_MESSAGE, intent: 'UNAVAILABILITY' };
    }
    if (!answer) return null;
    await this.redis.del(this.pendingAvailabilityKey(userId));
    const pending = JSON.parse(raw) as { availableWeekdays: ClassifyOutput['availableWeekdays'] };
    return this.unavailability(
      userId,
      { intent: 'UNAVAILABILITY', availableWeekdays: pending.availableWeekdays } as ClassifyOutput,
      view,
      today,
      now,
      true,
    );
  }

  private async weekSessions(
    userId: string,
    today: string,
    status: 'PLANNED' | 'SKIPPED' = 'PLANNED',
  ): Promise<WeekSession[]> {
    const rows = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({
          id: scheduledSessions.id,
          key: planSessions.key,
          title: planSessions.title,
          date: scheduledSessions.scheduledOn,
          slot: scheduledSessions.slot,
        })
        .from(scheduledSessions)
        .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
        .where(
          and(
            eq(scheduledSessions.userId, userId),
            eq(scheduledSessions.status, status),
            eq(scheduledSessions.weekStart, mondayOf(today)),
            ...(status === 'PLANNED' ? [gte(scheduledSessions.scheduledOn, today)] : []),
          ),
        )
        .orderBy(asc(scheduledSessions.scheduledOn)),
    );
    return rows.map((row) => ({
      scheduledSessionId: row.id,
      planSessionKey: row.key,
      title: row.title,
      date: String(row.date),
      slot: row.slot as WeekSession['slot'],
    }));
  }

  private async moveSession(
    userId: string,
    classified: ClassifyOutput,
    today: string,
    text: string,
    view: ReturnType<typeof parseStateView>,
    speaker: Speaker,
  ): Promise<HandleResult> {
    const intent = {
      ...classified,
      moveSession: classified.moveSession ?? text,
      moveTo: classified.moveTo ?? (resolveDay(text, today) ? text : null),
    };
    const toAgent = () =>
      this.scheduleRequest(userId, text, intent.intent, 'MOVE', view, today, speaker);
    const week = await this.weekSessions(userId, today);
    const match = resolveSession(intent.moveSession ?? null, week, today);
    const target = resolveDay(intent.moveTo ?? null, today);
    if (match.kind !== 'HIT') {
      const skipped = resolveSession(
        intent.moveSession ?? null,
        await this.weekSessions(userId, today, 'SKIPPED'),
        today,
      );
      if (skipped.kind === 'HIT' && target && target >= today) {
        return this.restoreSession(userId, skipped.session, target, week, today, intent.intent);
      }
    }
    const clear =
      match.kind === 'HIT' &&
      target !== null &&
      target !== match.session.date &&
      target >= today &&
      target <= addDays(mondayOf(today), 6) &&
      text.trim().split(/\s+/).length <= MOVE_FAST_PATH_MAX_WORDS;
    if (!clear || match.kind !== 'HIT' || !target) return toAgent();
    return this.applyMove(
      userId,
      match.session,
      target,
      week,
      today,
      intent.intent,
      null,
      saysCannotTrain(text),
    );
  }

  private async moveByDate(
    userId: string,
    from: string,
    to: string,
    today: string,
    text: string,
  ): Promise<HandleResult> {
    const intent = 'SESSION_MOVE';
    const week = await this.weekSessions(userId, today);
    const broughtForward = mondayOf(from) !== mondayOf(today);
    const taken = broughtForward ? week.find((session) => session.date === to) : undefined;
    if (taken) {
      return { status: 'ANSWERED', reply: msg.dayTakenMessage(taken.title, dayLabel(to, today)) };
    }
    const source = broughtForward ? await this.weekSessions(userId, from) : week;
    const planned = source.filter((session) => session.date === from);
    const [session] = planned;
    if (session && planned.length === 1) {
      return this.applyMove(userId, session, to, week, today, intent, null, saysCannotTrain(text));
    }
    if (session) {
      const treinos = planned.map(({ title }) => title).join('; ');
      return { status: 'ANSWERED', reply: msg.SESSIONS_ON_SAME_DAY_MESSAGE, facts: { treinos } };
    }
    const skipped = (await this.weekSessions(userId, today, 'SKIPPED')).find(
      ({ date }) => date === from,
    );
    return skipped
      ? this.restoreSession(userId, skipped, to, week, today, intent)
      : { status: 'ANSWERED', reply: msg.NO_SESSION_THAT_DAY_MESSAGE };
  }

  private async applyMove(
    userId: string,
    session: WeekSession,
    target: string,
    week: readonly WeekSession[],
    today: string,
    intentLabel: string,
    reply: string | null,
    freesOrigin = false,
  ): Promise<HandleResult> {
    const occupant = week.find(
      (s) => s.date === target && s.scheduledSessionId !== session.scheduledSessionId,
    );
    const occupantDay =
      occupant && freesOrigin ? nearestFreeDay(target, session.date, week, today) : session.date;
    if (occupant && !occupantDay) {
      return {
        status: 'ASKED',
        reply: msg.noFreeDayMessage(session.title, occupant.title, dayLabel(target, today)),
        intent: intentLabel,
      };
    }
    const action = {
      type: 'RESCHEDULE_WEEK' as const,
      weekStart: mondayOf(session.date),
      assignments: [
        { planSessionKey: session.planSessionKey, date: target, slot: session.slot },
        ...(occupant && occupantDay
          ? [{ planSessionKey: occupant.planSessionKey, date: occupantDay, slot: occupant.slot }]
          : []),
      ],
      dropped: [],
    };
    const moved = await this.executor.decideAndRun(
      userId,
      'conversation.move_session',
      proposalOf(
        action,
        `O aluno pediu para fazer ${session.title} ${dayLabel(target, today)}.`,
        'A semana mantém todos os treinos, só na ordem que o aluno pediu.',
      ),
      (tx, decisionId) => this.commands.rescheduleWeek(tx, userId, action, decisionId),
    );
    if (moved.verdict !== 'EXECUTE') return this.notExecuted(moved, intentLabel);
    return {
      status: 'EXECUTED',
      reply:
        reply ??
        msg.sessionMovedMessage(
          { title: session.title, day: dayLabel(target, today) },
          occupant && occupantDay
            ? { title: occupant.title, day: dayLabel(occupantDay, today) }
            : null,
        ),
      intent: intentLabel,
    };
  }

  private scheduleClarifyKey(userId: string): string {
    return this.keys.forUser(userId, 'conversation', PENDING_FLOW.scheduleClarify);
  }

  private async scheduleClarifyAnswer(
    userId: string,
    text: string,
    view: ReturnType<typeof parseStateView>,
    today: string,
    speaker: Speaker,
  ): Promise<HandleResult | null> {
    const raw = await this.redis.get(this.scheduleClarifyKey(userId));
    if (!raw || !isShortAnswer(text)) return null;
    const pending = JSON.parse(raw) as {
      intent: string;
      request: ScheduleRequestInput['request'];
      confirm?: boolean;
    };
    return this.scheduleRequest(
      userId,
      text,
      pending.intent,
      pending.request,
      view,
      today,
      speaker,
      pending.confirm,
    );
  }

  private async scheduleRequest(
    userId: string,
    text: string,
    intentLabel: string,
    request: ScheduleRequestInput['request'],
    view: ReturnType<typeof parseStateView>,
    today: string,
    speaker: Speaker,
    confirm = speaker.factsOnly ?? false,
  ): Promise<HandleResult> {
    const clarifyRaw = await this.redis.get(this.scheduleClarifyKey(userId));
    const clarificationsAsked = clarifyRaw
      ? ((JSON.parse(clarifyRaw) as { count?: number }).count ?? 0)
      : 0;
    const agenda = await this.scheduleAgenda(
      userId,
      text,
      request,
      clarificationsAsked,
      view,
      today,
    );
    const { input } = agenda;
    let decided: ScheduleRequestOutput;
    try {
      decided = (await this.runner.run(scheduleRequestTask, input, { userId, ...speaker })).output;
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn({ userId, taskId: error.taskId }, 'pedido de agenda sem decisão válida');
      return this.answer(userId, text, 'TRAINING', speaker, intentLabel);
    }

    if (decided.decision === 'CLARIFY') {
      await this.redis.set(
        this.scheduleClarifyKey(userId),
        JSON.stringify({ intent: intentLabel, request, confirm, count: clarificationsAsked + 1 }),
        'EX',
        SCHEDULE_CLARIFY_TTL_SECONDS,
      );
      return { status: 'ASKED', reply: decided.reply, intent: intentLabel };
    }
    await this.redis.del(this.scheduleClarifyKey(userId));
    const question = confirm ? proposalQuestion(decided, input) : null;
    if (question) {
      const proposal: ScheduleProposal = {
        intent: intentLabel,
        request,
        message: text,
        decided,
        question,
      };
      await this.redis.set(
        this.scheduleProposalKey(userId),
        JSON.stringify(proposal),
        'EX',
        SCHEDULE_PROPOSAL_TTL_SECONDS,
      );
      return { status: 'ASKED', reply: question, intent: intentLabel, proposal: true };
    }
    return this.applySchedule(userId, text, intentLabel, decided, agenda, view, speaker);
  }

  private async scheduleAgenda(
    userId: string,
    text: string,
    request: ScheduleRequestInput['request'],
    clarificationsAsked: number,
    view: ReturnType<typeof parseStateView>,
    today: string,
  ) {
    const weekStart = mondayOf(today);
    const { week, sessions, extra } = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const week = await tx
        .select({
          id: scheduledSessions.id,
          key: planSessions.key,
          slot: scheduledSessions.slot,
          date: scheduledSessions.scheduledOn,
          title: planSessions.title,
          modality: planSessions.modality,
          status: scheduledSessions.status,
        })
        .from(scheduledSessions)
        .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
        .where(
          and(eq(scheduledSessions.userId, userId), eq(scheduledSessions.weekStart, weekStart)),
        )
        .orderBy(asc(scheduledSessions.scheduledOn));
      const sessions = await tx
        .select({
          key: planSessions.key,
          title: planSessions.title,
          modality: planSessions.modality,
          priority: planSessions.priority,
          estimatedMinutes: planSessions.estimatedMinutes,
          weeklyFrequency: planSessions.weeklyFrequency,
          estimatedLoad: planSessions.estimatedLoad,
          content: planSessions.content,
        })
        .from(planSessions)
        .innerJoin(trainingPlans, eq(trainingPlans.id, planSessions.planId))
        .where(and(eq(trainingPlans.userId, userId), eq(trainingPlans.status, 'ACTIVE')));
      const extra = await this.schedule.extraSessionsInWeek(tx, userId, weekStart);
      return { week, sessions, extra };
    });
    const busy = new Set(
      week.filter((s) => s.status === 'PLANNED' || s.status === 'DONE').map((s) => s.date),
    );
    const freeDays: { date: string; weekday: Weekday }[] = [];
    for (let day = today; day <= addDays(weekStart, 6); day = addDays(day, 1)) {
      if (!busy.has(day)) freeDays.push({ date: day, weekday: weekdayOfDate(day) });
    }
    const input: ScheduleRequestInput = {
      message: text,
      request,
      clarificationsAsked,
      today,
      todayWeekday: weekdayOfDate(today),
      week: week.map((s) => ({
        key: s.key,
        date: s.date,
        weekday: weekdayOfDate(s.date),
        title: s.title,
        modality: s.modality,
        status: s.status,
      })),
      freeDays,
      planSessions: sessions.map((s) => ({
        key: s.key,
        title: s.title,
        modality: s.modality,
        priority: s.priority,
        estimatedMinutes: s.estimatedMinutes,
        weeklyFrequency: s.weeklyFrequency,
        intense: isIntense({
          content: s.content,
          estimatedRpe: s.estimatedMinutes > 0 ? s.estimatedLoad / s.estimatedMinutes : 0,
        }),
      })),
      extraSessionsThisWeek: extra,
      availability: view.availability
        ? {
            windows: view.availability.windows,
            maxSessionsPerWeek: view.availability.maxSessionsPerWeek,
          }
        : null,
      modalities: view.training.modalities.map(({ modality, level }) => ({
        modality,
        level,
        venue: venueOf(view, modality),
      })),
      currentGoal: view.goal?.declared.primary ?? null,
    };
    return { week, sessions, extra, input };
  }

  private scheduleProposalKey(userId: string): string {
    return this.keys.forUser(userId, 'conversation', 'schedule-proposal');
  }

  private async pendingProposal(userId: string): Promise<ScheduleProposal | null> {
    const raw = await this.redis.get(this.scheduleProposalKey(userId));
    return raw ? (JSON.parse(raw) as ScheduleProposal) : null;
  }

  private async takeScheduleProposal(
    userId: string,
    receivedAt?: number,
  ): Promise<ScheduleProposal | null> {
    const proposal = await this.pendingProposal(userId);
    if (!proposal || !askedBefore(proposal, receivedAt)) return null;
    await this.redis.del(this.scheduleProposalKey(userId));
    return proposal;
  }

  private async stampProposal(userId: string, sent: readonly string[]): Promise<void> {
    if (sent.length === 0) return;
    const proposal = await this.pendingProposal(userId);
    if (!proposal || !sent.includes(proposal.question)) return;
    await this.redis.set(
      this.scheduleProposalKey(userId),
      JSON.stringify({ ...proposal, askedAt: Date.now() }),
      'EX',
      SCHEDULE_PROPOSAL_TTL_SECONDS,
    );
  }

  private async scheduleProposalAnswer(
    userId: string,
    text: string,
    { intent, request, message, decided }: ScheduleProposal,
    view: ReturnType<typeof parseStateView>,
    today: string,
    speaker: Speaker,
  ): Promise<HandleResult | null> {
    const answer = proposalAnswerOf(text, today);
    if (!answer) return null;
    if (answer === 'NO') {
      return { status: 'INFORMED', reply: msg.SCHEDULE_PROPOSAL_KEPT_MESSAGE, intent };
    }
    const agenda = await this.scheduleAgenda(userId, message, request, 0, view, today);
    const problems = await Promise.all(
      scheduleRequestValidators.map((validate) =>
        validate(agenda.input, decided, { state: {}, methodology: {} }),
      ),
    );
    if (problems.flat().length > 0) {
      return { status: 'INFORMED', reply: msg.SCHEDULE_PROPOSAL_STALE_MESSAGE, intent };
    }
    return this.applySchedule(userId, message, intent, decided, agenda, view, speaker);
  }

  private async applySchedule(
    userId: string,
    text: string,
    intentLabel: string,
    decided: ScheduleRequestOutput,
    { week, sessions, extra, input }: ScheduleAgenda,
    view: ReturnType<typeof parseStateView>,
    speaker: Speaker,
  ): Promise<HandleResult> {
    const { today } = input;
    const weekStart = mondayOf(today);
    if (decided.decision === 'MOVE_THIS_WEEK' && decided.move) {
      const { planSessionKey, fromDate, toDate } = decided.move;
      const planned: WeekSession[] = week
        .filter((s) => s.status === 'PLANNED' && s.date >= today)
        .map((s) => ({
          scheduledSessionId: s.id,
          planSessionKey: s.key,
          title: s.title,
          date: s.date,
          slot: s.slot as WeekSession['slot'],
        }));
      const session = planned.find(
        (s) => s.planSessionKey === planSessionKey && s.date === fromDate,
      );
      if (!session) return this.answer(userId, text, 'TRAINING', speaker, intentLabel);
      return this.applyMove(userId, session, toDate, planned, today, intentLabel, decided.reply);
    }

    if (decided.decision === 'ADD_THIS_WEEK' && decided.add) {
      const { planSessionKey, date } = decided.add;
      const window = view.availability?.windows.find((w) => w.weekday === weekdayOfDate(date));
      const action = {
        type: 'ADD_SESSION' as const,
        weekStart,
        planSessionKey,
        date,
        slot: window?.slot ?? ('ANY' as const),
      };
      const title = sessions.find((s) => s.key === planSessionKey)?.title ?? 'treino';
      const added = await this.executor.decideAndRun(
        userId,
        'conversation.add_session',
        proposalOf(
          action,
          `O aluno pediu um treino a mais: ${title} ${dayLabel(date, today)}.`,
          decided.rationale,
        ),
        (tx, decisionId) => this.commands.addSession(tx, userId, action, decisionId),
        { extraSessionsThisWeek: extra },
      );
      if (added.verdict !== 'EXECUTE') return this.notExecuted(added, intentLabel);
      return { status: 'EXECUTED', reply: decided.reply, intent: intentLabel };
    }

    if (decided.decision === 'CHANGE_ROUTINE' && decided.routine) {
      const routine = decided.routine;
      const current = view.availability
        ? { kind: 'AVAILABILITY' as const, ...view.availability }
        : null;
      const next = availabilityFromRoutine(
        {
          changed: true,
          weekdays: routine.weekdays,
          sessionMinutes: routine.sessionMinutes,
          daysPerWeek: routine.daysPerWeek,
          slot: routine.slot,
          notes: '',
        },
        current,
      );
      const constraint = next?.constraint ?? current;
      if (!constraint) return this.answer(userId, text, 'TRAINING', speaker, intentLabel);
      const action = { type: 'RECORD_CONSTRAINT' as const, constraint };
      if (routine.slot && isSlotOnlyChange(routine, view.availability)) {
        if (alreadyInSlot(routine.slot, view.availability)) {
          return this.answer(userId, text, 'TRAINING', speaker, intentLabel);
        }
        const slot = slotLabel(routine.slot);
        const kept = await this.executor.decideAndRun(
          userId,
          'conversation.change_slot',
          proposalOf(
            action,
            `O aluno prefere treinar ${slot}.`,
            'O protocolo e o calendário continuam iguais; só o período preferido fica registrado.',
          ),
          (tx) => this.commands.recordConstraint(tx, userId, action, today),
        );
        if (kept.verdict !== 'EXECUTE') return this.notExecuted(kept, intentLabel);
        return { status: 'EXECUTED', reply: msg.slotPreferenceMessage(slot), intent: intentLabel };
      }
      const addModality = routine.addModality
        ? {
            modality: routine.addModality.modality,
            level: routine.addModality.level,
            wantsToStart: routine.addModality.level === 'BEGINNER',
          }
        : null;
      const changed = await this.executor.decideAndRun(
        userId,
        'conversation.change_routine',
        proposalOf(
          action,
          `O aluno pediu para mudar a rotina de treinos: ${planInstruction(routine)}`,
          'O protocolo é refeito com o que ele pediu.',
        ),
        (tx) =>
          this.commands.changeRoutine(
            tx,
            userId,
            action,
            {
              addModality,
              removeModalities: routine.removeModalities ?? [],
              goal: routine.goal ?? null,
              venues: routine.venues ?? [],
              instruction: planInstruction(routine),
            },
            today,
          ),
      );
      if (changed.verdict !== 'EXECUTE') return this.notExecuted(changed, intentLabel);
      return { status: 'EXECUTED', reply: decided.reply, intent: intentLabel };
    }

    return { status: 'ANSWERED', reply: decided.reply, intent: intentLabel };
  }

  private async restoreSession(
    userId: string,
    session: WeekSession,
    target: string,
    week: readonly WeekSession[],
    today: string,
    intentLabel: string,
  ): Promise<HandleResult> {
    const occupant = week.find((s) => s.date === target);
    const action = {
      type: 'RESCHEDULE_WEEK' as const,
      weekStart: mondayOf(today),
      assignments: [{ planSessionKey: session.planSessionKey, date: target, slot: session.slot }],
      dropped: occupant ? [occupant.planSessionKey] : [],
    };
    const restored = await this.executor.decideAndRun(
      userId,
      'conversation.restore_session',
      proposalOf(
        action,
        `O aluno pediu para fazer ${session.title} ${dayLabel(target, today)}.`,
        'O treino que tinha ficado de fora volta para a semana.',
      ),
      async (tx, decisionId) => {
        await tx
          .update(scheduledSessions)
          .set({ status: 'PLANNED', scheduledOn: target, changeSource: 'COACHING', decisionId })
          .where(
            and(
              eq(scheduledSessions.id, session.scheduledSessionId),
              eq(scheduledSessions.userId, userId),
            ),
          );
        if (occupant) {
          await tx
            .update(scheduledSessions)
            .set({ status: 'SKIPPED', changeSource: 'COACHING', decisionId })
            .where(
              and(
                eq(scheduledSessions.id, occupant.scheduledSessionId),
                eq(scheduledSessions.userId, userId),
              ),
            );
        }
        return { command: 'training.restore_session', result: { restored: 1 } };
      },
    );
    if (restored.verdict !== 'EXECUTE') return this.notExecuted(restored, intentLabel);
    return {
      status: 'EXECUTED',
      reply: msg.sessionRestoredMessage(
        session.title,
        dayLabel(target, today),
        occupant?.title ?? null,
      ),
      intent: intentLabel,
    };
  }

  private async shortOnTime(
    userId: string,
    intent: ClassifyOutput,
    today: string,
  ): Promise<HandleResult> {
    const minutes = intent.minutesAvailable ?? 30;
    const [session] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({
          id: scheduledSessions.id,
          title: planSessions.title,
          minutes: planSessions.estimatedMinutes,
        })
        .from(scheduledSessions)
        .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
        .where(
          and(
            eq(scheduledSessions.userId, userId),
            eq(scheduledSessions.scheduledOn, today),
            eq(scheduledSessions.status, 'PLANNED'),
          ),
        )
        .orderBy(asc(scheduledSessions.createdAt))
        .limit(1),
    );
    if (!session)
      return { status: 'INFORMED', reply: msg.NO_SESSION_TODAY_MESSAGE, intent: intent.intent };
    if (shortenFactor(session.minutes, minutes) >= 0.95)
      return { status: 'INFORMED', reply: msg.ALREADY_FITS_MESSAGE, intent: intent.intent };

    const limit = (await this.policies.autonomy())?.byAction.SHORTEN_SESSION?.limit ?? 0;
    const action = {
      type: 'SHORTEN_SESSION' as const,
      scheduledSessionId: session.id,
      targetMinutes: Math.max(10, minutes, Math.ceil(session.minutes * (1 - limit / 100))),
    };
    const factor = shortenFactor(session.minutes, action.targetMinutes);
    const outcome = await this.executor.decideAndRun(
      userId,
      'conversation.shorten_session',
      proposalOf(
        action,
        `O aluno só tem ${minutes} min hoje.`,
        'Sessão de hoje cabe no tempo, mantendo o essencial.',
      ),
      (tx, decisionId) => this.commands.shortenSession(tx, userId, action, factor, decisionId),
      { sessionPlannedMinutes: session.minutes },
    );
    if (outcome.verdict !== 'EXECUTE') return this.notExecuted(outcome, intent.intent);
    return {
      status: 'EXECUTED',
      reply: msg.shortenedMessage(
        session.title,
        action.targetMinutes,
        await this.links.shortUrl(userId),
        minutes,
      ),
      intent: intent.intent,
    };
  }

  private async exerciseSwap(
    userId: string,
    text: string,
    intent: ClassifyOutput,
    view: ReturnType<typeof parseStateView>,
    today: string,
    now: Date,
    speaker: Speaker,
  ): Promise<HandleResult> {
    const pendingRaw = await this.redis.get(this.pendingSwapKey(userId));
    const pendingSwap = pendingRaw ? (JSON.parse(pendingRaw) as PendingSwap) : null;
    if (reportsDoneSwap(text)) {
      await this.redis.del(this.pendingSwapKey(userId));
      return this.answer(userId, text, 'TRAINING', speaker, intent.intent);
    }
    if (pendingSwap && declinesSwap(text)) {
      await this.redis.del(this.pendingSwapKey(userId));
      return { status: 'INFORMED', reply: msg.SWAP_DECLINED_MESSAGE, intent: intent.intent };
    }

    const sessions = await this.planStrength(userId, today);
    const mention = intent.exerciseMention?.trim() ?? '';
    let requested = namedTarget(intent.swapTarget);
    let match: PlanMatch = mention ? matchPlanExercise(mention, sessions) : { kind: 'NONE' };

    if (match.kind !== 'HIT' && pendingSwap) {
      const alternative = requested ?? (mention || null);
      if (alternative) {
        requested = alternative;
        match = {
          kind: 'HIT',
          item: {
            planSessionKey: pendingSwap.planSessionKey,
            exerciseId: pendingSwap.fromExerciseId,
            name: pendingSwap.fromName,
          },
        };
      }
    }
    const notInPlan = (): Promise<HandleResult> =>
      this.answer(userId, text, 'TRAINING', speaker, intent.intent, {
        situation: {
          kind: 'SWAP_NOT_IN_PLAN',
          facts: {
            mention: mention || text.slice(0, 80),
            planExercises: [...new Set(sessions.map((e) => e.name))].slice(0, 30).join('; '),
          },
          mustInclude: [],
        },
      });
    if (match.kind === 'AMBIGUOUS') {
      const names = match.options.map((o) => o.name);
      if (await this.askedBefore(userId, 'swap-which', names.join('|'))) return notInPlan();
      return { status: 'ASKED', reply: msg.swapWhichMessage(names), intent: intent.intent };
    }
    if (match.kind === 'NONE') {
      if (!asksForSwap(text) || (await this.askedBefore(userId, 'swap-not-found', 'any'))) {
        return notInPlan();
      }
      return {
        status: 'ASKED',
        reply: mention
          ? msg.swapNotInPlanMessage(mention, nextSessionOf(sessions))
          : msg.SWAP_NOT_FOUND_MESSAGE,
        intent: intent.intent,
      };
    }
    const hit = match.item;

    const target = this.catalog.getById(hit.exerciseId);
    if (!target)
      return { status: 'ASKED', reply: msg.SWAP_NOT_FOUND_MESSAGE, intent: intent.intent };
    const profile = catalogProfileOf(view);
    const lacking = fold(text);
    const constraints = {
      level: profile.level,
      location: profile.location,
      equipment: [],
      injuryTags: [...contraindicationsOf(view)],
    };
    const disliked = dislikedExerciseIds(view, this.catalog.getAll());

    let refusal: string | null = null;
    let requestedTo: CatalogExercise | null = null;
    if (requested) {
      const resolved = resolveRequestedTarget(
        requested,
        target,
        this.catalog.getAll(),
        constraints,
        disliked,
      );
      if (resolved.kind === 'OK') requestedTo = resolved.exercise;
      else refusal = msg.swapRequestedRefusedMessage(requested, resolved.kind, target.name);
    }

    const candidates = rankEquivalents(target, constraints, this.catalog.getAll(), {
      disliked,
      liked: exercisePreference(view, 'LIKES'),
    })
      .filter(
        (c) =>
          !(
            intent.swapReason === 'EQUIPMENT' && c.equipment.some((e) => lacking.includes(fold(e)))
          ),
      )
      .slice(0, 8);

    const reason = intent.swapReason ?? pendingSwap?.reason ?? 'OTHER';
    if (!requestedTo && candidates.length === 0) {
      await this.openCase(
        userId,
        'PROTOCOL_REVIEW',
        'TRAINING',
        `Sem equivalente seguro no catálogo para ${target.name} (${reason}). Escolha um exercício ou adicione um novo ao catálogo.`,
        'HIGH',
        {
          source: 'SWAP_GAP',
          planSessionKey: hit.planSessionKey,
          fromExerciseId: target.id,
          reason,
        },
        true,
      );
      return { status: 'ESCALATED', reply: msg.SWAP_NO_EQUIVALENT_MESSAGE, intent: intent.intent };
    }
    let to: CatalogExercise | null = requestedTo;
    let why = requestedTo
      ? requestedTo.pattern === 'CARDIO'
        ? `Você pediu ${requestedTo.name}, e ele mantém o estímulo de cardio.`
        : `Você pediu ${requestedTo.name}, e ele mantém o trabalho de ${requestedTo.muscleGroups[0] ?? 'a mesma musculatura'}.`
      : '';
    if (!to) {
      const chosen = await this.runner.run(
        substituteTask,
        {
          fromExerciseId: target.id,
          fromName: target.name,
          reason,
          candidates: candidates.map((c) => ({ id: c.id, name: c.name, equipment: c.equipment })),
        },
        { userId, sources: this.sources(userId, now) },
      );
      to = this.catalog.getById(chosen.output.toExerciseId) ?? null;
      why = chosen.output.why;
    }
    if (!to) return { status: 'ASKED', reply: msg.SWAP_NOT_FOUND_MESSAGE, intent: intent.intent };

    const pending: PendingSwap = {
      planSessionKey: hit.planSessionKey,
      fromExerciseId: target.id,
      fromName: target.name,
      toExerciseId: to.id,
      toName: to.name,
      reason,
      why,
      ...(requestedTo ? { requestedByStudent: true } : {}),
    };
    const stated = statedScopeOf(text, speaker.message);
    if (stated) {
      await this.redis.del(this.pendingSwapKey(userId));
      const applied = await this.applySwap(userId, pending, stated, intent.intent, today);
      return refusal && applied.reply
        ? { ...applied, reply: `${refusal} ${applied.reply}` }
        : applied;
    }
    await this.redis.set(
      this.pendingSwapKey(userId),
      JSON.stringify(pending),
      'EX',
      PENDING_SWAP_TTL_SECONDS,
    );
    if (await this.askedBefore(userId, 'swap-offer', `${target.id}>${to.id}`)) {
      return this.pendingSwapAnswer(userId, text, pending, speaker, intent.intent);
    }
    const question = msg.swapScopeQuestion(target.name, to.name);
    return {
      status: 'ASKED',
      reply: refusal ? `${refusal} ${question}` : question,
      intent: intent.intent,
    };
  }

  private pendingSwapKey(userId: string): string {
    return this.keys.forUser(userId, 'conversation', PENDING_FLOW.swap);
  }

  private async swapScopeAnswer(
    userId: string,
    text: string,
    today: string,
    speaker: Speaker,
  ): Promise<HandleResult | null> {
    const raw = await this.redis.get(this.pendingSwapKey(userId));
    if (!raw) return null;
    const pending = JSON.parse(raw) as PendingSwap;
    if (!isShortAnswer(text)) return null;
    if (declinesSwap(text)) {
      await this.redis.del(this.pendingSwapKey(userId));
      return { status: 'INFORMED', reply: msg.SWAP_DECLINED_MESSAGE, intent: 'EXERCISE_SWAP' };
    }
    const scope = swapScopeOf(text, true);
    if (!scope) {
      if (!text.includes('?')) return null;
      return this.pendingSwapAnswer(userId, text, pending, speaker, 'EXERCISE_SWAP');
    }
    await this.redis.del(this.pendingSwapKey(userId));
    return this.applySwap(userId, pending, scope, 'EXERCISE_SWAP', today);
  }

  private pendingSwapAnswer(
    userId: string,
    text: string,
    pending: PendingSwap,
    speaker: Speaker,
    intentLabel: string,
  ): Promise<HandleResult> {
    return this.answer(userId, text, 'TRAINING', speaker, intentLabel, {
      situation: {
        kind: 'PENDING_SWAP',
        facts: { from: pending.fromName, to: pending.toName, why: pending.why.slice(0, 200) },
        mustInclude: [],
      },
    });
  }

  private async applySwap(
    userId: string,
    pending: PendingSwap,
    scope: SwapScope,
    intent: string,
    today: string,
  ): Promise<HandleResult> {
    if (scope === 'NEXT_SESSION') {
      return {
        status: 'INFORMED',
        reply: msg.swapTodayMessage(pending.fromName, pending.toName, pending.why),
        intent,
      };
    }
    const action = {
      type: 'SUBSTITUTE_EXERCISE' as const,
      planSessionKey: pending.planSessionKey,
      fromExerciseId: pending.fromExerciseId,
      toExerciseId: pending.toExerciseId,
      reason: pending.reason,
      scope: 'PLAN' as const,
    };
    const outcome = await this.executor.decideAndRun(
      userId,
      'strength.choose_substitute',
      proposalOf(
        action,
        pending.requestedByStudent
          ? `${pending.why} O aluno pediu esse exercício no lugar de ${pending.fromName}.`
          : pending.why,
        'O aluno executa a sessão sem o exercício que não pode fazer.',
      ),
      (tx, decisionId) => this.commands.substituteExercise(tx, userId, action, decisionId, today),
    );
    if (outcome.verdict === 'EXECUTE') {
      return {
        status: 'EXECUTED',
        reply: msg.swappedMessage(pending.fromName, pending.toName, 'PLAN', pending.why),
        intent,
      };
    }
    if (outcome.verdict === 'BLOCK') return this.notExecuted(outcome, intent);
    return {
      status: 'ESCALATED',
      reply:
        outcome.verdict === 'ASK'
          ? msg.swapQueuedMessage(pending.fromName, pending.toName)
          : msg.swapPendingReviewMessage(pending.fromName, pending.toName),
      intent,
    };
  }

  private async recordUpdate(
    userId: string,
    text: string,
    now: Date,
    intent: string,
  ): Promise<HandleResult> {
    const result = await this.records.handle(userId, text, now);
    if (result.unsupported) {
      await this.openCase(
        userId,
        'NO_APPLICABLE_POLICY',
        'GENERAL',
        `O aluno pediu pelo WhatsApp uma atualização de cadastro que o chat não altera: ${result.unsupported}.`,
        'NORMAL',
      );
    }
    return {
      status: result.unsupported && result.status !== 'EXECUTED' ? 'ESCALATED' : result.status,
      reply: result.reply,
      intent,
      ...(result.unsupported ? { forwarded: true } : {}),
    };
  }

  private async mealSuggestion(
    userId: string,
    text: string,
    intent: ClassifyOutput,
    view: ReturnType<typeof parseStateView>,
    now: Date,
    timezone: string | null,
  ): Promise<HandleResult> {
    const coached = await this.mealCoach.handle({
      userId,
      text,
      slot: intent.mealSlot ?? null,
      avoid: intent.mealAvoid ?? null,
      pantry: intent.mealAvailable ?? null,
      dietaryRestrictions: view.dietaryRestrictions,
      timezone,
      now,
    });
    return this.retainUnsafe(userId, coached, intent.intent, 'Orientação de refeição');
  }

  private async recipe(
    userId: string,
    text: string,
    intent: ClassifyOutput,
    view: ReturnType<typeof parseStateView>,
    now: Date,
    timezone: string | null,
  ): Promise<HandleResult> {
    const coached = await this.mealCoach.recipe({
      userId,
      text,
      dish: intent.recipeDish ?? null,
      slot: intent.mealSlot ?? null,
      pantry: intent.mealAvailable ?? null,
      dietaryRestrictions: view.dietaryRestrictions,
      timezone,
      now,
    });
    return this.retainUnsafe(userId, coached, intent.intent, 'Receita');
  }

  private async retainUnsafe(
    userId: string,
    coached: { status: HandleResult['status']; reply: string },
    intentLabel: string,
    what: string,
  ): Promise<HandleResult> {
    const flags = await this.guardrails.evaluate('', coached.reply);
    if (flags.length > 0) {
      await this.openCase(
        userId,
        'NO_APPLICABLE_POLICY',
        'NUTRITION',
        `${what} retida por regra de segurança (${flags.map((f) => f.label).join(', ')}).`,
        'NORMAL',
      );
      return { status: 'ESCALATED', reply: msg.ESCALATED_MESSAGE, intent: intentLabel };
    }
    return { status: coached.status, reply: coached.reply, intent: intentLabel };
  }

  private evidenceFor(
    text: string,
    topic: QuestionTopic,
    searchQueries: readonly string[] | undefined,
  ): Promise<EvidenceChunk[]> | undefined {
    const hint = topic === 'MOTIVATION' ? { hint: 'MOTIVATION' as const } : {};
    if (!searchQueries) return this.retrieval?.evidenceFor(text, hint);
    if (searchQueries.length === 0) return undefined;
    return this.retrieval?.evidenceForQuestions([...new Set([...searchQueries, text])], hint);
  }

  private async answer(
    userId: string,
    text: string,
    topic: QuestionTopic,
    speaker: Speaker,
    intentLabel: string,
    options: {
      fallback?: string;
      situation?: Situation;
      alsoTopic?: QuestionTopic;
      searchQueries?: readonly string[];
    } = {},
  ): Promise<HandleResult> {
    if (speaker.factsOnly) return factsOf(intentLabel, options.situation);
    const v2 = (await this.flags.current()).conversationQuality === 'v2';
    const task = answerTaskFor(v2 ? 'v2' : 'legacy', {
      topic,
      message: text,
      situation: options.situation?.kind,
      alsoTopic: options.alsoTopic,
    });
    const inputFlags = await this.guardrails.evaluate(text, '');
    const hold = { userId, topic, domain: holdDomainOf(topic), intent: intentLabel };
    const signals = v2 ? inputFlags.map((flag) => flag.label) : [];
    const safely = (concerns: readonly string[]) =>
      this.safeReply({
        ...hold,
        text,
        speaker,
        concerns,
        fallback: options.fallback,
        situation: options.situation,
      });
    if (inputFlags.length > 0 && !v2) {
      return this.holdAnswer({
        ...hold,
        cause: 'GUARDRAIL',
        summary: guardrailSummary(inputFlags.map((f) => f.label)),
        reply: options.fallback ?? msg.ESCALATED_MESSAGE,
      });
    }
    const evidence = (await this.evidenceFor(text, topic, options.searchQueries)) ?? [];
    const policy = speaker.difficulty
      ? modelPolicyFor({
          difficulty: speaker.difficulty,
          topics: [topic, ...(options.alsoTopic ? [options.alsoTopic] : [])],
          light: options.situation?.kind === 'GREETING' ? 'saudacao' : null,
          sensitive: signals.length > 0,
        })
      : null;
    const attempt = await this.runner
      .run(
        policy ? withPolicy(task, policy) : task,
        {
          message: text,
          topic,
          ...(evidence.length > 0 ? { evidence } : {}),
          ...(options.situation ? { situation: options.situation } : {}),
          ...(signals.length > 0 ? { signals } : {}),
        },
        { userId, ...speaker, routeReason: policy?.reason },
      )
      .then(
        (run) => ({ run, error: null }),
        (error: unknown) => ({ run: null, error }),
      );
    if (!attempt.run) {
      if (v2 && attempt.error instanceof AgentTaskError && attempt.error.violations.length > 0) {
        return safely(attempt.error.violations.map((violation) => violation.message));
      }
      return this.holdAnswer({
        ...hold,
        cause: 'TECHNICAL',
        summary: technicalSummary(attempt.error),
        reply: options.fallback ?? msg.TECHNICAL_HOLD_MESSAGE,
        error: attempt.error,
      });
    }
    const { run } = attempt;
    const outputFlags = await this.guardrails.evaluate('', run.output.reply);
    if (outputFlags.length > 0 && v2) return safely(outputFlags.map((flag) => flag.label));
    if (outputFlags.length > 0) {
      return this.holdAnswer({
        ...hold,
        cause: 'GUARDRAIL',
        summary: guardrailSummary(outputFlags.map((f) => f.label)),
        reply: options.fallback ?? msg.ESCALATED_MESSAGE,
      });
    }
    if ((run.output.needsProfessional && !options.situation) || signals.length > 0) {
      return this.holdAnswer({
        ...hold,
        cause: 'NEEDS_PROFESSIONAL',
        summary: signals.length > 0 ? guardrailSummary(signals) : NEEDS_PROFESSIONAL_SUMMARY,
        reply: run.output.reply,
      });
    }
    return { status: 'ANSWERED', reply: run.output.reply, intent: intentLabel };
  }

  private async safeReply(request: {
    userId: string;
    topic: QuestionTopic;
    domain: AnswerHoldDomain;
    intent: string;
    text: string;
    speaker: Speaker;
    concerns: readonly string[];
    fallback?: string;
    situation?: Situation;
  }): Promise<HandleResult> {
    const { text, speaker, fallback, situation, ...hold } = request;
    const concerns = [
      ...new Set(
        request.concerns.map((concern) => concern.slice(0, SAFE_ANSWER_CONCERN_MAX_CHARS)),
      ),
    ].slice(0, SAFE_ANSWER_MAX_CONCERNS);
    const safe = await this.runner
      .run(
        safeAnswerTask,
        { message: text, topic: hold.topic, concerns },
        { userId: hold.userId, ...speaker },
      )
      .catch(() => null);
    const flagged = safe
      ? [
          ...situationViolations(safe.output.reply, situation),
          ...(await this.guardrails.evaluate('', safe.output.reply)),
        ]
      : [];
    if (!safe || flagged.length > 0) {
      return this.holdAnswer({
        ...hold,
        cause: 'GUARDRAIL',
        summary: guardrailSummary(concerns),
        reply: fallback ?? msg.ESCALATED_MESSAGE,
      });
    }
    return this.holdAnswer({
      ...hold,
      cause: 'SAFE_REPLY',
      summary: safeReplySummary(concerns),
      reply: safe.output.reply,
    });
  }

  private async holdAnswer(hold: {
    userId: string;
    topic: QuestionTopic;
    domain: AnswerHoldDomain;
    intent: string;
    cause: AnswerHoldCause;
    summary: string;
    reply: string;
    error?: unknown;
  }): Promise<HandleResult> {
    const log = { userId: hold.userId, topic: hold.topic, event: ANSWER_HOLD_EVENT[hold.cause] };
    if (hold.cause === 'TECHNICAL') {
      this.logger.warn({ ...log, err: hold.error }, 'especialista sem resposta');
    } else {
      this.logger.info(log, 'resposta do especialista retida');
    }
    await this.openCase(hold.userId, 'NO_APPLICABLE_POLICY', hold.domain, hold.summary, 'NORMAL', {
      source: 'WHATSAPP',
      cause: hold.cause,
    });
    const source = FIXED_BY_HOLD[hold.cause];
    return {
      status: 'ESCALATED',
      reply: hold.reply,
      intent: hold.intent,
      ...(source ? { source } : {}),
    };
  }

  private async governance(userId: string, text: string): Promise<HandleResult | null> {
    try {
      const hit = await this.forbiddenTopics.evaluate(text);
      if (hit) {
        this.logger.info(
          { userId, topic: hit.label, event: 'forbidden_topic_redirected' },
          'tema fora do atendimento: aluno redirecionado ao foco da MOVIVO',
        );
        return {
          status: 'INFORMED',
          reply: msg.FORBIDDEN_TOPIC_MESSAGE,
          intent: 'FORBIDDEN_TOPIC',
          guarded: true,
        };
      }
    } catch (err: unknown) {
      if (!(err instanceof ForbiddenTopicsUnavailableError)) throw err;
      return { status: 'ESCALATED', reply: msg.FALLBACK_MESSAGE };
    }
    const faq = await this.faq.match(text);
    return faq ? { status: 'ANSWERED', reply: faq.answer, intent: 'FAQ' } : null;
  }

  private sources(userId: string, now: Date): AgentContextSources {
    return {
      methodology: (...args) => this.methodology.render(...args),
      state: (slices) => this.state.read(userId, slices, now),
    };
  }

  private async raceRoute(
    userId: string,
    text: string,
    kind: RaceInboundEvent['kind'],
    persona: PersonaKey,
    now: Date,
  ): Promise<HandleResult | null> {
    if (!this.bus) return null;
    const result = await this.bus.request<RaceInboundEvent, RaceInboundResult>(RACE_INBOUND_EVENT, {
      userId,
      text,
      kind,
      persona,
      now: now.toISOString(),
    });
    if (!result?.handled || !result.reply) return null;
    return { status: result.status, reply: result.reply, intent: result.intent };
  }

  private async detectSignals(
    userId: string,
    text: string,
    sources: AgentContextSources,
    allergens: readonly string[] = [],
  ): Promise<{ kind: SafetySignalKind; evidence: string; source: 'RULE' | 'DETECTOR' }[]> {
    const found = new Map<
      SafetySignalKind,
      { kind: SafetySignalKind; evidence: string; source: 'RULE' | 'DETECTOR' }
    >();
    for (const s of textSignals(text, { allergens })) found.set(s.kind, { ...s, source: 'RULE' });
    try {
      const run = await this.runner.run(riskTask, { message: text }, { userId, sources });
      for (const s of run.output.signals) {
        if (found.has(s.kind)) continue;
        if (EMERGENCY_KINDS.has(s.kind) && !emergencySymptomConfirmed(s.kind, text)) {
          this.logger.info(
            { userId, kind: s.kind, event: 'risk_detector_unconfirmed' },
            'sinal de emergência do detector descartado: sintoma não escrito na mensagem',
          );
          continue;
        }
        if (s.kind === 'HIGH_BLOOD_PRESSURE') continue;
        found.set(s.kind, { ...s, source: 'DETECTOR' });
      }
    } catch (err: unknown) {
      this.logger.warn(
        { userId, err, event: 'risk_detector_failed' },
        'detector de risco indisponível; seguem as regras',
      );
    }
    return [...found.values()];
  }

  private async raiseSignals(
    userId: string,
    signals: { kind: SafetySignalKind; evidence: string; source: 'RULE' | 'DETECTOR' }[],
  ): Promise<SafetySignal[]> {
    const params = await this.policies.sentinel();
    const built = signals.map((s) => signalOf(s.kind, s.evidence, params));
    for (const source of ['RULE', 'DETECTOR'] as const) {
      const subset = signals
        .map((s, i) => ({ s, signal: built[i] as SafetySignal }))
        .filter((x) => x.s.source === source);
      if (subset.length === 0) continue;
      try {
        await this.safety.raise(
          userId,
          subset.map((x) => x.signal),
          source,
        );
      } catch (err: unknown) {
        this.logger.error(
          {
            userId,
            err,
            kinds: subset.map((x) => x.signal.kind),
            event: 'safety_signal_not_persisted',
          },
          'sinal de segurança não gravado; a resposta segue',
        );
      }
    }
    return built;
  }

  private async startDate(
    userId: string,
    text: string,
    intent: ClassifyOutput,
    today: string,
  ): Promise<HandleResult> {
    const start = resolveDay(intent.moveTo ?? text, today);
    if (!start) return { status: 'ASKED', reply: msg.ASK_START_DAY_MESSAGE, intent: intent.intent };
    const day = dayLabel(start, today);
    const preference: StudentPreference = {
      ...TRAINING_START_PREFERENCE,
      value: start,
      strength: 'REQUIRED',
      origin: 'DECLARED',
      confidence: 100,
    };
    const recorded = await this.executor.decideAndRun(
      userId,
      'conversation.start_date',
      proposalOf(
        { type: 'RECORD_PREFERENCE', preference },
        `O aluno disse que começa a treinar ${day}.`,
        'A cobrança de treino começa nesse dia, sem mudar o calendário.',
      ),
      (tx) => this.commands.recordPreference(tx, userId, preference, ['whatsapp']),
    );
    if (recorded.verdict !== 'EXECUTE') return this.notExecuted(recorded, intent.intent);
    return { status: 'EXECUTED', reply: msg.startDateMessage(day), intent: intent.intent };
  }

  private notExecuted(outcome: DecisionOutcome, intent: string): HandleResult {
    if (outcome.verdict === 'BLOCK') {
      return {
        status: 'ESCALATED',
        reply: msg.EMERGENCY_MESSAGE,
        intent,
        situation: {
          topic: 'HEALTH',
          situation: { kind: 'EMERGENCY', facts: { blocked: true }, mustInclude: ['192'] },
        },
      };
    }
    return {
      status: 'ESCALATED',
      reply: msg.ESCALATED_MESSAGE,
      intent,
      situation: {
        topic: 'GENERAL',
        situation: {
          kind: 'NEEDS_TEAM',
          facts: { request: intent, reason: outcome.reasons.join(' ').slice(0, 300) },
          mustInclude: [],
        },
      },
    };
  }

  private async openCase(
    userId: string,
    kind: 'STUDENT_REVIEW_REQUEST' | 'NO_APPLICABLE_POLICY' | 'PROTOCOL_REVIEW',
    domain: 'TRAINING' | 'NUTRITION' | 'GENERAL',
    summary: string,
    priority: 'NORMAL' | 'HIGH',
    subject: Record<string, string> = { source: 'WHATSAPP' },
    mandatoryReview = false,
  ): Promise<void> {
    await this.db.runAsSystem((tx) =>
      this.pipeline.openCase(tx, {
        userId,
        kind,
        domain,
        summary,
        subject,
        priority,
        mandatoryReview,
      }),
    );
    await this.outbox.flushSoon();
  }

  private async titlesOf(userId: string, keys: string[]): Promise<Map<string, string>> {
    if (keys.length === 0) return new Map();
    const rows = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .selectDistinct({ key: planSessions.key, title: planSessions.title })
        .from(planSessions)
        .where(and(eq(planSessions.userId, userId), inArray(planSessions.key, keys))),
    );
    return new Map(rows.map((r) => [r.key, r.title]));
  }

  private async planStrength(userId: string, today: string): Promise<PlanExercise[]> {
    const { sessions, upcoming } = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const sessions = await tx
        .select({ key: planSessions.key, title: planSessions.title, content: planSessions.content })
        .from(planSessions)
        .innerJoin(trainingPlans, eq(trainingPlans.id, planSessions.planId))
        .where(and(eq(trainingPlans.userId, userId), eq(trainingPlans.status, 'ACTIVE')));
      const upcoming = await tx
        .select({ key: planSessions.key, on: scheduledSessions.scheduledOn })
        .from(scheduledSessions)
        .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
        .where(
          and(
            eq(scheduledSessions.userId, userId),
            eq(scheduledSessions.status, 'PLANNED'),
            gte(scheduledSessions.scheduledOn, today),
          ),
        )
        .orderBy(asc(scheduledSessions.scheduledOn));
      return { sessions, upcoming };
    });
    const nextOn = new Map<string, string>();
    for (const row of upcoming) if (!nextOn.has(row.key)) nextOn.set(row.key, String(row.on));
    const ordered = [...sessions].sort((a, b) =>
      (nextOn.get(a.key) ?? '9999').localeCompare(nextOn.get(b.key) ?? '9999'),
    );
    return ordered.flatMap((row) =>
      row.content.modality === 'STRENGTH'
        ? row.content.exercises.map((e): PlanExercise => ({
            planSessionKey: row.key,
            exerciseId: e.exerciseId,
            name: e.name,
            sessionTitle: row.title,
          }))
        : [],
    );
  }
}
