import { z } from 'zod';

import type { Violation } from '../../core/agents/agent-task';

export const COMMITMENT_SOURCES = ['TRAINING', 'NUTRITION', 'HABITS'] as const;
export type CommitmentSource = (typeof COMMITMENT_SOURCES)[number];

export const COMMITMENT_VERDICTS = ['KEPT', 'PARTIAL', 'NOT_KEPT'] as const;

export const openCommitmentSchema = z.object({
  id: z.uuid(),
  text: z.string().max(240),
  createdOn: z.iso.date(),
  dueOn: z.iso.date(),
});
export type OpenCommitment = z.infer<typeof openCommitmentSchema>;

export const commitmentReviewSchema = z
  .array(
    z.object({
      id: z.uuid(),
      verdict: z.enum(COMMITMENT_VERDICTS),
      evidence: z.string().trim().min(8).max(200),
    }),
  )
  .max(3);
export type CommitmentReview = z.infer<typeof commitmentReviewSchema>;

export function commitmentReviewViolations(
  open: readonly OpenCommitment[],
  review: CommitmentReview,
): Violation[] {
  const known = new Set(open.map((c) => c.id));
  const violations: Violation[] = review
    .filter((r) => !known.has(r.id))
    .map((r) => ({ path: 'commitmentReview', message: `compromisso desconhecido: ${r.id}` }));
  const reviewed = new Set(review.map((r) => r.id));
  for (const commitment of open) {
    if (!reviewed.has(commitment.id)) {
      violations.push({
        path: 'commitmentReview',
        message: `reavalie o compromisso "${commitment.text.slice(0, 60)}" (${commitment.id}) com os dados da semana`,
      });
    }
  }
  return violations;
}

export const COMMITMENT_WINDOW_DAYS = 7;
