import { z } from 'zod';

export const goldenQuestionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    question: z.string().min(8),
    topic: z.enum(['TRAINING', 'NUTRITION', 'RECOVERY', 'HABITS', 'GENERAL']),
    expectAny: z.array(z.string().min(2)).min(1).optional(),
    hint: z.enum(['MOTIVATION']).optional(),
    expectNone: z.literal(true).optional(),
    note: z.string().optional(),
  })
  .refine((q) => (q.expectAny !== undefined) !== (q.expectNone === true), {
    message:
      'use `expectAny` (tem resposta no corpus) OU `expectNone` (fora do assunto), nunca os dois',
  });
export type GoldenQuestion = z.infer<typeof goldenQuestionSchema>;

export const goldenSetSchema = z
  .object({
    version: z.number().int().positive(),
    status: z.string().min(1),
    questions: z.array(goldenQuestionSchema).min(1),
  })
  .refine((set) => new Set(set.questions.map((q) => q.id)).size === set.questions.length, {
    message: 'ids de perguntas repetidos',
  });
const fold = (value: string): string => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export interface ScoredChunk {
  title: string;
  text: string;
  cosine: number;
}

export interface QuestionOutcome {
  id: string;
  kind: 'ANSWERABLE' | 'OUT_OF_SCOPE';
  returned: number;
  hit: boolean | null;
  abstained: boolean | null;
  topCosine: number | null;
  topTitle: string | null;
}

export function judgeQuestion(
  question: GoldenQuestion,
  chunks: readonly ScoredChunk[],
): QuestionOutcome {
  const top = chunks[0];
  const base = {
    id: question.id,
    returned: chunks.length,
    topCosine: top ? top.cosine : null,
    topTitle: top ? top.title : null,
  };
  if (question.expectNone) {
    return { ...base, kind: 'OUT_OF_SCOPE', hit: null, abstained: chunks.length === 0 };
  }
  const wanted = (question.expectAny ?? []).map(fold);
  const hit = chunks.some((chunk) => {
    const haystack = fold(`${chunk.title}\n${chunk.text}`);
    return wanted.some((term) => haystack.includes(term));
  });
  return { ...base, kind: 'ANSWERABLE', hit, abstained: null };
}

export interface RetrievalSummary {
  answerable: number;
  hits: number;
  recall: number;
  falseAbstentions: number;
  outOfScope: number;
  correctAbstentions: number;
  abstentionRate: number;
  avgReturnedAnswerable: number;
}

const ratio = (part: number, total: number): number => (total === 0 ? 0 : part / total);

export function summarize(outcomes: readonly QuestionOutcome[]): RetrievalSummary {
  const answerable = outcomes.filter((o) => o.kind === 'ANSWERABLE');
  const outOfScope = outcomes.filter((o) => o.kind === 'OUT_OF_SCOPE');
  const hits = answerable.filter((o) => o.hit).length;
  const correctAbstentions = outOfScope.filter((o) => o.abstained).length;
  return {
    answerable: answerable.length,
    hits,
    recall: ratio(hits, answerable.length),
    falseAbstentions: answerable.filter((o) => o.returned === 0).length,
    outOfScope: outOfScope.length,
    correctAbstentions,
    abstentionRate: ratio(correctAbstentions, outOfScope.length),
    avgReturnedAnswerable: ratio(
      answerable.reduce((sum, o) => sum + o.returned, 0),
      answerable.length,
    ),
  };
}

export function applyFloor<T extends { cosine: number }>(chunks: readonly T[], floor: number): T[] {
  return chunks.filter((chunk) => chunk.cosine >= floor);
}
