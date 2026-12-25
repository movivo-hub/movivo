import { Inject, Injectable, Optional } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';

import type {
  CoachingProposal,
  DeclaredGoalKind,
  FollowUpAnalysis,
  ReviewSignal,
  ReviewSignalKind,
  WeeklyReviewRecord,
} from '@movivo/shared';

import type { AgentContextSources } from '../../core/agents/agent-context';
import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import { KnowledgeRetrievalService } from '../../core/knowledge/knowledge-retrieval.service';
import { nutritionPlans, weeklyReviews } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { DecisionExecutor } from '../coaching/decision/decision-executor.service';
import { DomainCommands } from '../conversation/domain-commands.service';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { addDays } from '../planning/calc/week-planner';
import { reviewWeekStart } from './review-week';
import { todayIn } from '../planning/plan-generation.service';
import { PublishedPolicies } from '../coaching/policy/published-policies';
import { readContactPreferences } from '../student-state/contact-preferences';
import { StudentStateReader } from '../student-state/student-state.reader';
import { loadMetricsView } from './load-metrics';
import { collectLoadMetrics } from './load-metrics-data';
import { collectWeeks } from './review-data';
import { collectEvidence } from './review-evidence';
import {
  allowedActions,
  computeSignals,
  energyDeltaBounds,
  type GoalDirection,
  HABITS_SIGNALS,
  MIN_VOLUME_STEP,
  RECOVERY_SIGNALS,
} from './review-signals';
import { habitsTask, recoveryTask, type AnalystInput } from './analyst-tasks';
import { reviewTask, type ReviewInput, type ReviewOutput } from './tasks';

const HISTORY_WEEKS = 6;

export type ReviewResult =
  | { status: 'SKIPPED'; reason: 'ALREADY_REVIEWED' | 'NO_ACTIVITY' | 'FOLLOW_UP_NOT_STARTED' }
  | {
      status: 'REVIEWED';
      weekStart: string;
      reviewStatus: WeeklyReviewRecord['status'];
      signals: number;
      modelUsed: boolean;
      proposals: number;
      executed: number;
    };

export const GOAL_DIRECTION: Partial<Record<DeclaredGoalKind, GoalDirection>> = {
  FAT_LOSS: 'LOSE',
  BODY_DEFINITION: 'LOSE',
  HYPERTROPHY: 'GAIN',
};

@Injectable()
export class WeeklyReviewService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly runner: AgentRunner,
    private readonly state: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly executor: DecisionExecutor,
    private readonly policies: PublishedPolicies,
    private readonly commands: DomainCommands,
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(KnowledgeRetrievalService)
    private readonly retrieval: KnowledgeRetrievalService | null = null,
  ) {
    this.logger.setContext(WeeklyReviewService.name);
  }

  async review(
    userId: string,
    options: { now?: Date; weekStart?: string; since?: string | null } = {},
  ): Promise<ReviewResult> {
    const now = options.now ?? new Date();
    const stateRead = await this.state.read(userId, ['identity', 'goals'], now);
    const timezone = (stateRead.slices.identity as { timezone?: string | null } | null)?.timezone;
    const today = todayIn(timezone ?? null, now);
    const weekStart = options.weekStart ?? reviewWeekStart(today);

    const { history, hasNutritionPlan, already, loadMetrics } = await this.db.runAsUser(
      userId,
      'USER',
      async (tx) => {
        const [existing] = await tx
          .select({ id: weeklyReviews.id })
          .from(weeklyReviews)
          .where(and(eq(weeklyReviews.userId, userId), eq(weeklyReviews.weekStart, weekStart)));
        const [plan] = await tx
          .select({ id: nutritionPlans.id })
          .from(nutritionPlans)
          .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE')));
        return {
          already: existing !== undefined,
          hasNutritionPlan:
            plan !== undefined && (await readContactPreferences(tx, userId)).nutrition,
          history: await collectWeeks(tx, userId, weekStart, HISTORY_WEEKS),
          loadMetrics: await collectLoadMetrics(tx, userId, addDays(weekStart, 6)),
        };
      },
    );
    if (already) return { status: 'SKIPPED', reason: 'ALREADY_REVIEWED' };
    const since = options.since;
    const weeks = since ? history.filter((week) => week.weekStart >= since) : history;
    if (weeks.slice(-2).every((w) => w.planned === 0 && w.load === 0)) {
      return { status: 'SKIPPED', reason: 'NO_ACTIVITY' };
    }

    const declared = (
      stateRead.slices.goals as { declared?: { primary?: DeclaredGoalKind } } | null
    )?.declared;
    const goal = (declared?.primary && GOAL_DIRECTION[declared.primary]) || 'NONE';
    const signals = computeSignals(weeks, { goal, hasNutritionPlan });

    let output: ReviewOutput;
    let modelRunId: string | null = null;
    let analyses: ReviewInput['analyses'];
    if (signals.length === 0) {
      output = {
        status: 'ON_TRACK',
        summary: 'Semana dentro do esperado: nenhum sinal de atenção nos números.',
        hypotheses: [],
        interventions: [],
      };
    } else {
      const analystInput: AnalystInput = {
        weekStart,
        goal: { direction: goal, primary: declared?.primary ?? null },
        modalities: await this.modalitiesOf(userId, now),
        weeks,
        signals,
        loadMetrics: loadMetricsView(loadMetrics),
      };
      analyses = await this.analyze(userId, analystInput, now);
      const run = await this.runner.run(
        reviewTask,
        {
          ...analystInput,
          allowed: allowedActions(signals),
          energyBounds: energyDeltaBounds(goal),
          volumeBounds: { min: -(await this.volumeLimit()), max: MIN_VOLUME_STEP },
          analyses,
        },
        { userId, sources: this.sources(userId, now) },
      );
      output = run.output;
      modelRunId = run.modelRunIds[0] ?? null;
    }

    const record: WeeklyReviewRecord = {
      status: output.status,
      summary: output.summary,
      hypotheses: output.hypotheses.map((h) => ({ ...h, status: 'HYPOTHESIS' as const })),
      interventions: output.interventions.map((item) => ({
        actionType: item.action.type,
        rationale: item.rationale,
      })),
      ...(analyses ? { analyses } : {}),
    };
    const [saved] = await this.db.runAsSystem((tx) =>
      tx
        .insert(weeklyReviews)
        .values({
          userId,
          weekStart,
          status: record.status,
          metrics: weeks,
          signals,
          record,
          modelRunId,
        })
        .onConflictDoNothing()
        .returning({ id: weeklyReviews.id }),
    );
    if (!saved) return { status: 'SKIPPED', reason: 'ALREADY_REVIEWED' };

    const outcome = await this.applyInterventions(userId, output, signals, today, modelRunId);
    await this.db.runAsSystem((tx) =>
      tx
        .update(weeklyReviews)
        .set({
          proposalIds: outcome.proposalIds,
          record: {
            ...record,
            interventions: record.interventions.map((item, index) => ({
              ...item,
              executed: outcome.executed[index] === true,
            })),
            toTell: outcome.toTell,
          },
        })
        .where(eq(weeklyReviews.id, saved.id)),
    );
    this.logger.info(
      {
        event: 'weekly_review_done',
        userId,
        weekStart,
        status: record.status,
        signals: signals.length,
      },
      'revisão semanal registrada',
    );
    return {
      status: 'REVIEWED',
      weekStart,
      reviewStatus: record.status,
      signals: signals.length,
      modelUsed: signals.length > 0,
      proposals: outcome.proposalIds.length,
      executed: outcome.executed.filter(Boolean).length,
    };
  }

  private async analyze(
    userId: string,
    input: AnalystInput,
    now: Date,
  ): Promise<NonNullable<ReviewInput['analyses']>> {
    const kinds = input.signals.map((s) => s.kind);
    const read = async (
      task: typeof recoveryTask,
      area: ReadonlySet<ReviewSignalKind>,
    ): Promise<FollowUpAnalysis | null> => {
      if (!kinds.some((kind) => area.has(kind))) return null;
      try {
        const evidence = await collectEvidence(this.retrieval, input.signals, area);
        const withEvidence: AnalystInput = evidence.length > 0 ? { ...input, evidence } : input;
        return (
          await this.runner.run(task, withEvidence, { userId, sources: this.sources(userId, now) })
        ).output;
      } catch (error) {
        if (!(error instanceof AgentTaskError)) throw error;
        this.logger.warn({ userId, taskId: task.id }, 'analista sem leitura válida; revisão segue');
        return null;
      }
    };
    const [recovery, habits] = await Promise.all([
      read(recoveryTask, RECOVERY_SIGNALS),
      read(habitsTask, HABITS_SIGNALS),
    ]);
    return { recovery, habits };
  }

  private async applyInterventions(
    userId: string,
    output: ReviewOutput,
    signals: readonly ReviewSignal[],
    today: string,
    modelRunId: string | null,
  ): Promise<{ proposalIds: string[]; executed: boolean[]; toTell: string[] }> {
    const proposalIds: string[] = [];
    const executed: boolean[] = [];
    const toTell: string[] = [];
    for (const item of output.interventions) {
      const { action } = item;
      const hypotheses = output.hypotheses
        .filter((h) => h.basedOn.some((key) => item.basedOn.includes(key)))
        .map((h) => h.text.slice(0, 200));
      const proposal: CoachingProposal = {
        action,
        rationale: [item.rationale],
        evidence: item.basedOn.filter((key) => signals.some((s) => s.key === key)),
        assumptions: hypotheses.slice(0, 5),
        uncertainty: item.uncertainty,
        expectedOutcome: item.expectedOutcome,
      };
      const outcome = await this.executor.decideAndRun(
        userId,
        reviewTask.id,
        proposal,
        async (tx, decisionId) => {
          switch (action.type) {
            case 'ADJUST_WEEKLY_VOLUME':
              return this.commands.adjustWeeklyVolume(tx, userId, action, decisionId, today);
            case 'ADJUST_ENERGY_TARGET':
              return this.commands.adjustEnergyTarget(tx, userId, action);
            case 'ASK_STUDENT':
              return {
                command: 'communication.ask_student',
                result: { text: questionText(action.question, action.options) },
              };
            case 'SEND_MESSAGE':
              return { command: 'communication.send_message', result: { text: action.text } };
          }
        },
        { modelRunId },
      );
      proposalIds.push(outcome.proposalId);
      const execution = outcome.verdict === 'EXECUTE' ? outcome.execution : null;
      executed.push(Boolean(execution));
      const text = execution?.result.text;
      if (typeof text === 'string') toTell.push(text);
    }
    return { proposalIds, executed, toTell };
  }

  private async volumeLimit(): Promise<number> {
    const policy = await this.policies.autonomy();
    return Math.max(MIN_VOLUME_STEP * -1, policy?.byAction.ADJUST_WEEKLY_VOLUME?.limit ?? 15);
  }

  private async modalitiesOf(userId: string, now: Date) {
    const read = await this.state.read(userId, ['training'], now);
    const training = read.slices.training as { modalities?: { modality: string }[] } | null;
    const known = new Set(['STRENGTH', 'RUNNING', 'HYROX']);
    return (training?.modalities ?? [])
      .map((m) => m.modality)
      .filter((m): m is 'STRENGTH' | 'RUNNING' | 'HYROX' => known.has(m));
  }

  private sources(userId: string, now: Date): AgentContextSources {
    return {
      methodology: (domains) => this.methodology.render(domains),
      state: (slices) => this.state.read(userId, slices, now),
    };
  }
}

function questionText(question: string, options?: readonly string[]): string {
  return options && options.length > 0 ? `${question} (${options.join(' / ')})` : question;
}
