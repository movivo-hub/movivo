import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, lte } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';

import {
  cycleReassessmentAnswersSchema,
  type CycleReassessmentAnswers,
  type CycleReassessmentView,
} from '@movivo/shared';

import { HealthCipherService } from '../../core/database/health-cipher.service';
import {
  bodyMeasurements,
  cycleReassessments,
  exceptionCases,
  foodLogs,
  sessionExecutions,
  users,
} from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { EvolutionService } from '../checkin-v2/evolution.service';
import { ConversationStore } from '../conversation/conversation-store';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { addDays } from '../planning/calc/week-planner';
import { todayIn } from '../planning/plan-generation.service';
import { AgentMessenger } from '../progress/agent-messenger';
import { FormMessageService } from '../progress/form-message.service';
import { StudentMemoryService } from '../student-state/student-memory.service';
import { ReassessmentPhotosService } from './reassessment-photos.service';
import { TrainingLinkService } from '../training/training-link.service';
import { currentCycleOf } from './current-cycle';
import { reassessmentDue } from './cycle-end';

export type OpenResult =
  | { status: 'OPENED'; reassessmentId: string; cycleEndedOn: string }
  | { status: 'SKIPPED'; reason: 'NO_ACTIVE_PLAN' | 'NOT_DUE' | 'ALREADY_OPENED' };

export interface ReassessmentJob {
  kind: 'SCAN' | 'RENEW';
  userId?: string;
  reassessmentId?: string;
}

const HOUR_MS = 3_600_000;
const RETRY_AFTER_MS = HOUR_MS;
const RETRY_EVERY_MS = 6 * HOUR_MS;
const GIVE_UP_AFTER_MS = 72 * HOUR_MS;
const DAYS_TO_ANSWER = 7;
const SOURCE = 'CYCLE_REASSESSMENT';

export const UNFINISHED: readonly string[] = ['SUBMITTED', 'ANALYZED'];

export const reassessmentSubject = (reassessmentId: string) => ({ source: SOURCE, reassessmentId });

const clip = (text: string, size = 150) =>
  text.length > size ? `${text.slice(0, size - 1)}…` : text;

async function trainedOrAteSince(
  tx: TenantTransaction,
  userId: string,
  day: string,
): Promise<boolean> {
  const [workout] = await tx
    .select({ id: sessionExecutions.id })
    .from(sessionExecutions)
    .where(and(eq(sessionExecutions.userId, userId), gt(sessionExecutions.performedOn, day)))
    .limit(1);
  if (workout) return true;
  const [meal] = await tx
    .select({ id: foodLogs.id })
    .from(foodLogs)
    .where(
      and(eq(foodLogs.userId, userId), eq(foodLogs.confirmed, true), gt(foodLogs.loggedOn, day)),
    )
    .limit(1);
  return meal !== undefined;
}

@Injectable()
export class ReassessmentService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly cipher: HealthCipherService,
    private readonly links: TrainingLinkService,
    private readonly messenger: AgentMessenger,
    private readonly store: ConversationStore,
    private readonly evolution: EvolutionService,
    private readonly memory: StudentMemoryService,
    private readonly photos: ReassessmentPhotosService,
    private readonly forms: FormMessageService,
    private readonly queues: QueueManager,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ReassessmentService.name);
  }

  async openDue(
    userId: string,
    timezone: string | null,
    now: Date = new Date(),
  ): Promise<OpenResult> {
    const today = todayIn(timezone, now);
    const cycle = await this.db.runAsUser(userId, 'USER', (tx) => currentCycleOf(tx, userId));
    if (!cycle) return { status: 'SKIPPED', reason: 'NO_ACTIVE_PLAN' };
    const { lastDay, trainingPlanId, nutritionPlanId } = cycle;
    if (!reassessmentDue(today, lastDay)) return { status: 'SKIPPED', reason: 'NOT_DUE' };

    const [created] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .insert(cycleReassessments)
        .values({ userId, trainingPlanId, nutritionPlanId, cycleEndedOn: lastDay })
        .onConflictDoNothing()
        .returning({ id: cycleReassessments.id }),
    );
    if (!created) return { status: 'SKIPPED', reason: 'ALREADY_OPENED' };

    const { firstName } = await this.store.loadUser(userId);
    const link = await this.links.shortUrl(userId, { next: '/reavaliacao' });
    await this.messenger.sendFixedText(
      userId,
      [
        `${firstName ? `Oi, ${firstName}! ` : 'Oi! '}Hoje fecha mais um ciclo do seu protocolo, e eu queria saber como foi essa fase pra você.`,
        `Leva uns 5 minutos e é com o que você contar (e tudo que já registrou) que a gente monta o próximo ciclo de treino e de alimentação do jeito certo: ${link}`,
      ],
      `cycle_reassessment_${created.id}`,
    );
    this.logger.info(
      { event: 'cycle_reassessment_opened', userId, cycleEndedOn: lastDay },
      'reavaliação de ciclo aberta',
    );
    return { status: 'OPENED', reassessmentId: created.id, cycleEndedOn: lastDay };
  }

  async current(userId: string): Promise<CycleReassessmentView | null> {
    const { row, measurements, sex } = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [latest] = await tx
        .select()
        .from(cycleReassessments)
        .where(eq(cycleReassessments.userId, userId))
        .orderBy(desc(cycleReassessments.cycleEndedOn))
        .limit(1);
      const rows = await tx
        .select({
          kind: bodyMeasurements.kind,
          value: bodyMeasurements.value,
          measuredOn: bodyMeasurements.measuredOn,
        })
        .from(bodyMeasurements)
        .where(eq(bodyMeasurements.userId, userId))
        .orderBy(asc(bodyMeasurements.measuredOn));
      const [user] = await tx
        .select({ sex: users.biologicalSex })
        .from(users)
        .where(eq(users.id, userId));
      return { row: latest, measurements: rows, sex: user?.sex ?? null };
    });
    if (!row) return null;
    const latestByKind = new Map<string, { kind: string; value: number; measuredOn: string }>();
    for (const m of measurements) latestByKind.set(m.kind, m);
    const { firstName } = await this.store.loadUser(userId);
    return {
      id: row.id,
      photos: await this.photos.state(userId, row.id),
      status: row.status as CycleReassessmentView['status'],
      cycleEndedOn: row.cycleEndedOn,
      firstName,
      biologicalSex: sex === 'MALE' || sex === 'FEMALE' ? sex : null,
      latestMeasurements: [...latestByKind.values()],
    };
  }

  async submit(
    userId: string,
    reassessmentId: string,
    answers: CycleReassessmentAnswers,
    now: Date = new Date(),
  ): Promise<void> {
    const encrypted = await this.cipher.encryptHealth(JSON.stringify(answers));
    const [updated] = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [existing] = await tx
        .select({ id: cycleReassessments.id, status: cycleReassessments.status })
        .from(cycleReassessments)
        .where(
          and(eq(cycleReassessments.id, reassessmentId), eq(cycleReassessments.userId, userId)),
        );
      if (!existing) throw new NotFoundException();
      if (existing.status !== 'SENT') throw new ConflictException('Reavaliação já respondida.');
      return tx
        .update(cycleReassessments)
        .set({ answers: encrypted, status: 'SUBMITTED', submittedAt: now })
        .where(
          and(
            eq(cycleReassessments.id, reassessmentId),
            eq(cycleReassessments.userId, userId),
            inArray(cycleReassessments.status, ['SENT']),
          ),
        )
        .returning({ id: cycleReassessments.id });
    });
    if (!updated) throw new ConflictException('Reavaliação já respondida.');

    await this.evolution.addMeasurements(userId, answers.measurements);
    await this.remember(userId, answers);
    await this.enqueueRenewal(userId, reassessmentId);
    await this.forms.health(userId, reassessmentId, answers.health);
  }

  async renewUnanswered(
    userId: string,
    timezone: string | null,
    now: Date = new Date(),
  ): Promise<boolean> {
    const deadline = addDays(todayIn(timezone, now), -DAYS_TO_ANSWER);
    const renewed = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [open] = await tx
        .select({ id: cycleReassessments.id, cycleEndedOn: cycleReassessments.cycleEndedOn })
        .from(cycleReassessments)
        .where(
          and(
            eq(cycleReassessments.userId, userId),
            eq(cycleReassessments.status, 'SENT'),
            lte(cycleReassessments.cycleEndedOn, deadline),
          ),
        )
        .orderBy(desc(cycleReassessments.cycleEndedOn))
        .limit(1);
      if (!open || !(await trainedOrAteSince(tx, userId, open.cycleEndedOn))) return undefined;
      const [row] = await tx
        .update(cycleReassessments)
        .set({ status: 'SUBMITTED' })
        .where(and(eq(cycleReassessments.id, open.id), eq(cycleReassessments.status, 'SENT')))
        .returning({ id: cycleReassessments.id });
      return row;
    });
    if (!renewed) return false;
    await this.enqueueRenewal(userId, renewed.id);
    this.logger.info(
      { event: 'cycle_renewed_without_answers', userId },
      'ciclo renovado sem a resposta do aluno',
    );
    return true;
  }

  async enqueueRenewal(userId: string, reassessmentId: string, attempt?: string): Promise<void> {
    const job: ReassessmentJob = { kind: 'RENEW', userId, reassessmentId };
    await this.queues.enqueue(QUEUE.cycleReassessment, 'renew', job, {
      jobId: ['cycle-renew', reassessmentId, attempt].filter(Boolean).join('_'),
    });
  }

  async stuckRenewals(
    now: Date = new Date(),
  ): Promise<Array<{ id: string; userId: string; attempt: string; expired: boolean }>> {
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .select({
          id: cycleReassessments.id,
          userId: cycleReassessments.userId,
          updatedAt: cycleReassessments.updatedAt,
        })
        .from(cycleReassessments)
        .where(
          and(
            inArray(cycleReassessments.status, [...UNFINISHED]),
            lte(cycleReassessments.updatedAt, new Date(now.getTime() - RETRY_AFTER_MS)),
          ),
        ),
    );
    const attempt = String(Math.floor(now.getTime() / RETRY_EVERY_MS));
    return rows.map(({ id, userId, updatedAt }) => ({
      id,
      userId,
      attempt,
      expired: now.getTime() - updatedAt.getTime() > GIVE_UP_AFTER_MS,
    }));
  }

  async retryFromCase(userId: string, exceptionCaseId: string, attempt: string): Promise<boolean> {
    const reopened = await this.db.runAsSystem(async (tx) => {
      const [failure] = await tx
        .select({ subject: exceptionCases.subject })
        .from(exceptionCases)
        .where(and(eq(exceptionCases.id, exceptionCaseId), eq(exceptionCases.userId, userId)));
      const reassessmentId = failure?.subject?.reassessmentId;
      if (failure?.subject?.source !== SOURCE || !reassessmentId) return undefined;
      const ofStudent = and(
        eq(cycleReassessments.id, reassessmentId),
        eq(cycleReassessments.userId, userId),
        eq(cycleReassessments.status, 'FAILED'),
      );
      const [row] = await tx
        .select({ analysis: cycleReassessments.analysis })
        .from(cycleReassessments)
        .where(ofStudent);
      if (!row) return undefined;
      await tx
        .update(cycleReassessments)
        .set({ status: row.analysis ? 'ANALYZED' : 'SUBMITTED', failureReason: null })
        .where(ofStudent);
      return reassessmentId;
    });
    if (!reopened) return false;
    await this.enqueueRenewal(userId, reopened, attempt);
    return true;
  }

  async answersOf(userId: string, reassessmentId: string) {
    const [row] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select()
        .from(cycleReassessments)
        .where(
          and(eq(cycleReassessments.id, reassessmentId), eq(cycleReassessments.userId, userId)),
        ),
    );
    if (!row) return null;
    const answers = row.answers
      ? cycleReassessmentAnswersSchema.parse(
          JSON.parse(await this.cipher.decryptHealth(row.answers)),
        )
      : null;
    return { row, answers };
  }

  private async remember(userId: string, answers: CycleReassessmentAnswers): Promise<void> {
    const items = [
      answers.routine.changed
        ? {
            kind: 'ROUTINE' as const,
            text: clip(
              `Rotina atual (reavaliação): ${[
                answers.routine.daysPerWeek ? `${answers.routine.daysPerWeek} dias por semana` : '',
                answers.routine.sessionMinutes
                  ? `${answers.routine.sessionMinutes} min por sessão`
                  : '',
                answers.routine.notes,
              ]
                .filter(Boolean)
                .join(', ')}`,
            ),
            importance: 3 as const,
            origin: 'REASSESSMENT' as const,
          }
        : null,
      !answers.goals.stillTheSame && answers.goals.notes
        ? {
            kind: 'MOTIVATION' as const,
            text: clip(`Objetivo novo (reavaliação): ${answers.goals.notes}`),
            importance: 3 as const,
            origin: 'REASSESSMENT' as const,
          }
        : null,
      answers.whatDidNot
        ? {
            kind: 'BARRIER' as const,
            text: clip(`O que atrapalhou na fase: ${answers.whatDidNot}`),
            importance: 2 as const,
            origin: 'REASSESSMENT' as const,
          }
        : null,
      answers.nutrition.newRestrictions
        ? {
            kind: 'PREFERENCE' as const,
            text: clip(`Restrição alimentar nova: ${answers.nutrition.newRestrictions}`),
            importance: 3 as const,
            origin: 'REASSESSMENT' as const,
          }
        : null,
    ].filter((item): item is NonNullable<typeof item> => item !== null);
    if (items.length === 0) return;
    try {
      await this.memory.apply(userId, items);
    } catch (error) {
      this.logger.warn({ userId, err: error }, 'memória da reavaliação não gravada');
    }
  }
}
