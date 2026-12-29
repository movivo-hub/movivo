import { DECLARED_GOAL_LABELS, SESSION_MODALITY_LABELS } from '@movivo/shared';

import { venuePlace } from '../student-state/training-venue';
import { yesOrNo } from './conversation-guards';
import { weekdayList } from './messages';
import { slotLabel } from './routine-change';
import type { ScheduleRequestInput, ScheduleRequestOutput } from './schedule-request-task';
import { dayLabel, resolveDay } from './session-move';
import { isShortAnswer } from './swap-resolution';

export interface ScheduleProposal {
  intent: string;
  request: ScheduleRequestInput['request'];
  message: string;
  decided: ScheduleRequestOutput;
  question: string;
  askedAt?: number;
}

const ANSWER_HINT = 'Responda *sim* ou *não*.';

type Routine = NonNullable<ScheduleRequestOutput['routine']>;

function routineChanges(routine: Routine): string {
  const removed = routine.removeModalities.map((modality) => SESSION_MODALITY_LABELS[modality]);
  const moved = routine.venues.map(
    ({ modality, venue }) =>
      `${SESSION_MODALITY_LABELS[modality].toLowerCase()} ${venuePlace(venue)}`,
  );
  return [
    routine.goal
      ? `o objetivo principal passa a ser *${DECLARED_GOAL_LABELS[routine.goal]}*`
      : null,
    routine.weekdays.length > 0 ? `treinos ${weekdayList(routine.weekdays)}` : null,
    routine.daysPerWeek ? `${routine.daysPerWeek} treinos por semana` : null,
    routine.sessionMinutes ? `até ${routine.sessionMinutes} min por treino` : null,
    routine.slot ? `treinar ${slotLabel(routine.slot)}` : null,
    routine.addModality
      ? `entra ${SESSION_MODALITY_LABELS[routine.addModality.modality].toLowerCase()}`
      : null,
    removed.length > 0 ? `sai ${removed.join(' e ').toLowerCase()}` : null,
    moved.length > 0 ? moved.join(' e ') : null,
    routine.training ? routine.training.replace(/[\s.]+$/, '') : null,
  ]
    .filter(Boolean)
    .join('; ');
}

export function proposalQuestion(
  { decision, move, add, routine }: ScheduleRequestOutput,
  { today, planSessions }: Pick<ScheduleRequestInput, 'today' | 'planSessions'>,
): string | null {
  const titleOf = (key: string) => planSessions.find((s) => s.key === key)?.title ?? 'o treino';
  if (decision === 'MOVE_THIS_WEEK' && move) {
    return `Posso passar ${titleOf(move.planSessionKey)} de ${dayLabel(move.fromDate, today)} para ${dayLabel(move.toDate, today)}? ${ANSWER_HINT}`;
  }
  if (decision === 'ADD_THIS_WEEK' && add) {
    return `Posso incluir ${titleOf(add.planSessionKey)} a mais nesta semana (${dayLabel(add.date, today)})? ${ANSWER_HINT}`;
  }
  if (decision === 'CHANGE_ROUTINE' && routine) {
    return `A mudança no seu plano fica assim: ${routineChanges(routine)}. Posso fazer? ${ANSWER_HINT}`;
  }
  return null;
}

export function askedBefore({ askedAt }: ScheduleProposal, receivedAt = Date.now()): boolean {
  return askedAt !== undefined && askedAt <= receivedAt;
}

export function proposalAnswerOf(text: string, today: string): 'YES' | 'NO' | null {
  const saysMore = /\?|\bmas\b/i.test(text) || resolveDay(text, today) !== null;
  return saysMore || !isShortAnswer(text) ? null : yesOrNo(text);
}
