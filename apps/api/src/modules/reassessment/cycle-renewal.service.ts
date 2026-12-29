import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';

import { personaOf, type CycleReassessmentAnswers } from '@movivo/shared';

import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import type { AgentContextSources } from '../../core/agents/agent-context';
import { HealthCipherService } from '../../core/database/health-cipher.service';
import { cycleReassessments, exceptionCases } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { DecisionPipeline } from '../coaching/decision/decision-pipeline.service';
import { ConversationStore } from '../conversation/conversation-store';
import { OutboxRelay } from '../domain-events/outbox-relay';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { PlanGenerationService } from '../planning/plan-generation.service';
import { AgentMessenger } from '../progress/agent-messenger';
import { StudentStateReader } from '../student-state/student-state.reader';
import { CycleChangesService } from './cycle-changes.service';
import { collectCycle } from './cycle-data';
import { ReassessmentPhotosService } from './reassessment-photos.service';
import { ReassessmentService, reassessmentSubject, UNFINISHED } from './reassessment.service';
import { cycleReviewTask, cycleWrapUpTask, type CycleReview } from './reassessment-tasks';
import { renewalOf } from './renewal-instructions';

type Reassessment = typeof cycleReassessments.$inferSelect;
type Answers = CycleReassessmentAnswers | null;

export type RenewalResult =
  | { status: 'SKIPPED'; reason: 'NOT_FOUND' | 'ALREADY_HANDLED' }
  | { status: 'FAILED'; reason: string }
  | { status: 'PLANNED'; generation: string };

const SAFETY_HOLD =
  'há um sinal de emergência aberto. Quando ele for encerrado, encerre também este caso para o próximo ciclo ser gerado';

@Injectable()
export class CycleRenewalService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly runner: AgentRunner,
    private readonly cipher: HealthCipherService,
    private readonly state: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly reassessments: ReassessmentService,
    private readonly photos: ReassessmentPhotosService,
    private readonly changes: CycleChangesService,
    private readonly generation: PlanGenerationService,
    private readonly messenger: AgentMessenger,
    private readonly store: ConversationStore,
    private readonly pipeline: DecisionPipeline,
    private readonly outbox: OutboxRelay,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(CycleRenewalService.name);
  }

  async handle(
    userId: string,
    reassessmentId: string,
    now: Date = new Date(),
  ): Promise<RenewalResult> {
    const loaded = await this.reassessments.answersOf(userId, reassessmentId);
    if (!loaded) return { status: 'SKIPPED', reason: 'NOT_FOUND' };
    const { row, answers } = loaded;
    if (!UNFINISHED.includes(row.status)) return { status: 'SKIPPED', reason: 'ALREADY_HANDLED' };

    if (answers) await this.flagHealth(userId, row.id, answers.health);
    const review = row.analysis
      ? (JSON.parse(await this.cipher.decryptHealth(row.analysis)) as CycleReview)
      : await this.analyze(userId, row, answers, now);
    if (!review) return this.fail(userId, row.id, 'a análise do ciclo não teve saída válida');

    const applied = await this.changes.apply(
      userId,
      answers?.routine ?? null,
      review.studentChanges,
      now,
    );
    const renewal = renewalOf(review, answers);
    const result = await this.generation.generate(userId, {
      now,
      renewal: { ...renewal, notes: [...renewal.notes, ...applied] },
      failureSubject: reassessmentSubject(row.id),
    });
    if (result.status === 'SKIPPED') return this.fail(userId, row.id, SAFETY_HOLD);
    if (result.status === 'FAILED') {
      await this.close(userId, row.id, { status: 'FAILED', failureReason: result.reason });
      return { status: 'FAILED', reason: result.reason };
    }
    await this.close(userId, row.id, {
      status: 'PLANNED',
      ...(result.status === 'PUBLISHED'
        ? {
            nextTrainingPlanId: result.trainingPlanId,
            nextNutritionPlanId: result.nutritionPlanId,
          }
        : {}),
    });
    this.logger.info(
      { event: 'cycle_renewal', userId, generation: result.status },
      'próximo ciclo encaminhado',
    );
    return { status: 'PLANNED', generation: result.status };
  }

  async fail(userId: string, reassessmentId: string, reason: string): Promise<RenewalResult> {
    if (await this.close(userId, reassessmentId, { status: 'FAILED', failureReason: reason })) {
      await this.db.runAsSystem((tx) =>
        this.pipeline.openCase(tx, {
          userId,
          kind: 'DECISION_FAILURE',
          domain: 'GENERAL',
          summary: `A reavaliação do ciclo não virou protocolo novo: ${reason}.`,
          subject: reassessmentSubject(reassessmentId),
          priority: 'HIGH',
        }),
      );
      await this.outbox.flushSoon();
    }
    return { status: 'FAILED', reason };
  }

  private async close(
    userId: string,
    reassessmentId: string,
    outcome: Partial<Reassessment>,
  ): Promise<boolean> {
    const closed = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .update(cycleReassessments)
        .set({ ...outcome, failureReason: outcome.failureReason?.slice(0, 200) ?? null })
        .where(
          and(
            eq(cycleReassessments.id, reassessmentId),
            eq(cycleReassessments.userId, userId),
            inArray(cycleReassessments.status, [...UNFINISHED]),
          ),
        )
        .returning({ id: cycleReassessments.id }),
    );
    return closed.length > 0;
  }

  private async analyze(
    userId: string,
    row: Reassessment,
    answers: Answers,
    now: Date,
  ): Promise<CycleReview | null> {
    const cycle = await this.db.runAsUser(userId, 'USER', (tx) => collectCycle(tx, userId, row));
    const { slices } = await this.state.read(userId, ['identity'], now);
    const { biologicalSex = null } = (slices.identity ?? {}) as { biologicalSex?: string | null };
    const galleryIds = await this.photos.adopt(userId, row.id, row.cycleEndedOn);
    const photos = await this.photos.compare(
      userId,
      row.id,
      biologicalSex,
      row.cycleEndedOn,
      galleryIds,
    );
    try {
      const { output } = await this.runner.run(
        cycleReviewTask,
        { ...cycle, answers, photos },
        { userId, sources: this.sources(userId, now) },
      );
      const analysis = await this.cipher.encryptHealth(JSON.stringify(output));
      await this.db.runAsUser(userId, 'USER', (tx) =>
        tx
          .update(cycleReassessments)
          .set({ analysis, status: 'ANALYZED' })
          .where(eq(cycleReassessments.id, row.id)),
      );
      await this.talk(userId, output, { answered: answers !== null, biologicalSex, now });
      return output;
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn({ userId, taskId: error.taskId }, 'ciclo sem análise válida');
      return null;
    }
  }

  private async talk(
    userId: string,
    { summary, achievements, goalStatus }: CycleReview,
    context: { answered: boolean; biologicalSex: string | null; now: Date },
  ): Promise<void> {
    const { answered, biologicalSex, now } = context;
    try {
      const { firstName } = await this.store.loadUser(userId);
      const run = await this.runner.run(
        cycleWrapUpTask,
        { firstName, answered, review: { summary, achievements, goalStatus } },
        { userId, sources: this.sources(userId, now), persona: personaOf(biologicalSex) },
      );
      await this.messenger.send(
        userId,
        run.output.messages,
        `cycle_wrap_${userId}_${now.toISOString().slice(0, 10)}`,
      );
    } catch (err: unknown) {
      this.logger.warn({ userId, err }, 'fechamento do ciclo sem mensagem ao aluno');
    }
  }

  private async flagHealth(
    userId: string,
    reassessmentId: string,
    health: CycleReassessmentAnswers['health'],
  ): Promise<void> {
    const told = [
      health.newPainOrInjury ? 'dor ou lesão nova' : '',
      health.newCondition ? 'condição de saúde ou medicação nova' : '',
    ].filter(Boolean);
    if (told.length === 0) return;
    await this.db.runAsSystem(async (tx) => {
      const [known] = await tx
        .select({ id: exceptionCases.id })
        .from(exceptionCases)
        .where(
          and(
            eq(exceptionCases.userId, userId),
            eq(exceptionCases.kind, 'NO_APPLICABLE_POLICY'),
            sql`${exceptionCases.subject}->>'reassessmentId' = ${reassessmentId}`,
          ),
        )
        .limit(1);
      if (known) return;
      await this.pipeline.openCase(tx, {
        userId,
        kind: 'NO_APPLICABLE_POLICY',
        domain: 'MEDICAL',
        summary: `Na reavaliação do ciclo o aluno relatou ${told.join(' e ')}: ${health.notes || 'sem detalhes'}`,
        subject: reassessmentSubject(reassessmentId),
        priority: 'HIGH',
      });
    });
    await this.outbox.flushSoon();
  }

  private sources(userId: string, now: Date): AgentContextSources {
    return {
      methodology: (domains) => this.methodology.render(domains),
      state: (slices) => this.state.read(userId, slices, now),
    };
  }
}
