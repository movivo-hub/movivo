import { Injectable } from '@nestjs/common';

import { AgentRunner } from '../../core/agents/agent-runner';
import { daysBetween, shiftDate } from '../../core/time/student-clock';
import { WHATSAPP_BUBBLE_SEPARATOR } from '../jobs/whatsapp-outbound.contract';
import { todayIn } from '../planning/plan-generation.service';
import { readPrintedWorkout, type PrintImage } from '../training/import/screenshot';
import type { WorkoutReport } from '../training/workout-log';
import { WorkoutLogService } from '../training/workout-log.service';
import { StudentMessageQueue } from '../whatsapp/student-message-queue';
import { ConversationStore } from './conversation-store';
import { mentionsYesterday } from './meal-words';
import {
  CHECK_PRINT_MESSAGE,
  oldPrintMessage,
  UNREADABLE_PRINT_MESSAGE,
  workoutLoggedMessage,
} from './messages';

export const PRINT_DAYS_BACK = 7;

export interface PrintMessage {
  image: PrintImage;
  caption: string | null;
  messageKey: string;
}

const isDate = (text: string | null): text is string =>
  text !== null && /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text));

function dayOf(printed: string | null, caption: string | null, today: string): string {
  if (isDate(printed) && printed <= today) return printed;
  return mentionsYesterday(caption, today) ? shiftDate(today, -1) : today;
}

@Injectable()
export class WorkoutPrintService {
  constructor(
    private readonly runner: AgentRunner,
    private readonly store: ConversationStore,
    private readonly workouts: WorkoutLogService,
    private readonly chat: StudentMessageQueue,
  ) {}

  async record(
    userId: string,
    { image, caption, messageKey }: PrintMessage,
    now: Date = new Date(),
  ): Promise<string> {
    const { timezone } = await this.store.loadUser(userId);
    const today = todayIn(timezone, now);
    const print = await readPrintedWorkout(this.runner, userId, image, { today });
    if (!print || print.confidence === 'LOW') return UNREADABLE_PRINT_MESSAGE;
    const performedOn = dayOf(print.date, caption, today);
    if (daysBetween(performedOn, today) > PRINT_DAYS_BACK) return oldPrintMessage(performedOn);

    const { modality, metrics } = print;
    const seconds = metrics.movingSeconds ?? metrics.elapsedSeconds;
    const question = caption?.includes('?') ? caption : null;
    const report: WorkoutReport = {
      performedOn,
      plannedOn: performedOn,
      modality,
      partial: false,
      minutes: seconds ? Math.max(1, Math.round(seconds / 60)) : null,
      rpe: null,
      said: question ? '' : (caption ?? ''),
      metrics,
      printed: true,
    };
    const clock = { now, today };
    const logged =
      (await this.workouts.record(userId, report, clock)) ??
      (await this.workouts.record(userId, { ...report, plannedOn: null }, clock));
    if (!logged) return UNREADABLE_PRINT_MESSAGE;

    const reply = workoutLoggedMessage(logged, today);
    if (question) {
      await this.chat.push(userId, {
        text: question,
        ts: now.getTime(),
        messageId: `print_${messageKey}`,
        replyTo: reply,
      });
    }
    return print.confidence === 'HIGH'
      ? reply
      : [reply, CHECK_PRINT_MESSAGE].join(WHATSAPP_BUBBLE_SEPARATOR);
  }
}
