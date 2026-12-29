import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import type { CycleReassessmentAnswers } from '@movivo/shared';

import { checkIns, planSessions, sessionExecutions } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { changeRequestOf } from '../checkin-v2/questions';
import { textSignals } from '../conversation/safety-text-rules';
import { StudentMessageQueue } from '../whatsapp/student-message-queue';

interface CommentedWorkout {
  comment: string;
  stopped: boolean;
  question: string;
}

@Injectable()
export class FormMessageService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly chat: StudentMessageQueue,
  ) {}

  async changeRequest(userId: string, checkInId: string): Promise<void> {
    const [checkIn] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ questions: checkIns.questions, answers: checkIns.answers })
        .from(checkIns)
        .where(and(eq(checkIns.id, checkInId), eq(checkIns.userId, userId))),
    );
    const change = changeRequestOf(checkIn?.questions ?? [], checkIn?.answers ?? {});
    if (change) await this.say(userId, `check-in_${checkInId}`, change.text, change.question);
  }

  async health(
    userId: string,
    reassessmentId: string,
    { newPainOrInjury, newCondition, notes }: CycleReassessmentAnswers['health'],
  ): Promise<void> {
    if (!newPainOrInjury && !newCondition) return;
    const [question, answer] = newPainOrInjury
      ? ['Teve alguma dor ou lesão nova?', 'Sim, tive dor ou lesão nova.']
      : [
          'Surgiu alguma condição de saúde ou mudança de medicação?',
          'Sim, surgiu uma condição de saúde ou mudança de medicação.',
        ];
    await this.say(userId, `reassessment_${reassessmentId}`, notes || answer, question);
  }

  async urgentComment(userId: string, executionId: string): Promise<boolean> {
    const workout = await this.workoutOf(userId, executionId);
    if (!workout || (!workout.stopped && textSignals(workout.comment).length === 0)) return false;
    await this.say(userId, `workout_${executionId}`, workout.comment, workout.question);
    return true;
  }

  async comment(userId: string, executionId: string, excerpt?: string): Promise<void> {
    const workout = await this.workoutOf(userId, executionId);
    if (!workout) return;
    await this.say(userId, `workout_${executionId}`, excerpt ?? workout.comment, workout.question);
  }

  private async workoutOf(userId: string, executionId: string): Promise<CommentedWorkout | null> {
    const [workout] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({
          comment: sessionExecutions.feedback,
          status: sessionExecutions.status,
          title: planSessions.title,
        })
        .from(sessionExecutions)
        .leftJoin(planSessions, eq(planSessions.id, sessionExecutions.planSessionId))
        .where(and(eq(sessionExecutions.id, executionId), eq(sessionExecutions.userId, userId))),
    );
    if (!workout?.comment) return null;
    const stopped = workout.status === 'ABANDONED';
    const name = workout.title ? `treino "${workout.title}"` : 'treino';
    return {
      comment: workout.comment,
      stopped,
      question: stopped
        ? `Você interrompeu o ${name}. Conte o que aconteceu, para ajustarmos a semana.`
        : `Como você se sentiu no ${name}?`,
    };
  }

  private async say(
    userId: string,
    messageId: string,
    text: string,
    replyTo: string,
  ): Promise<void> {
    await this.chat.push(userId, { text, ts: Date.now(), messageId, replyTo });
  }
}
