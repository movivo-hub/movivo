import { ParqState, type Parq, type ParqQuestionId } from '@movivo/shared';

export interface ParqEvaluation {
  parqState: ParqState;
  requiresProfessionalReview: boolean;
  triggeredQuestions: ParqQuestionId[];
}

export function evaluateParq(block: { parq: Parq }): ParqEvaluation {
  const triggeredQuestions = block.parq.answers
    .filter((a) => a.answer === true)
    .map((a) => a.questionId);

  const blocked = triggeredQuestions.length > 0;

  return {
    parqState: blocked ? ParqState.BLOQUEADO_AGUARDANDO_CLEARANCE : ParqState.LIBERADO,
    requiresProfessionalReview: blocked,
    triggeredQuestions,
  };
}
