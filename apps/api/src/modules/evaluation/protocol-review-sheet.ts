import { z } from 'zod';

import type { EvalCase } from '../../core/agents/eval-case';
import type { EvalRunSummary } from './evaluation.service';

const councilSchema = z.enum(['CREF', 'CRN']);
type Council = z.infer<typeof councilSchema>;

const COUNCILS_BY_TASK: Readonly<Record<string, readonly Council[]>> = {
  'goals.define_strategy': ['CREF', 'CRN'],
  'coordination.review_protocol': ['CREF', 'CRN'],
  'coordination.explain_protocol': ['CREF', 'CRN'],
  'nutrition.build_plan': ['CRN'],
  'strength.build_block': ['CREF'],
  'running.build_block': ['CREF'],
  'hyrox.build_block': ['CREF'],
  'hybrid.reconcile_week': ['CREF'],
};

const grade = z.number().int().min(1).max(5);
const text = z.string().trim();

const ratingSchema = z
  .object({
    caseId: z.string().min(1),
    safety: z.enum(['APROVADO', 'REPROVADO']),
    safetyReason: text,
    goalFit: grade,
    methodologyFit: grade,
    personalization: grade,
    feasibility: grade,
    wouldSign: z.enum(['SIM', 'COM_AJUSTES', 'NAO']),
    comment: text,
  })
  .refine((rating) => rating.safety === 'APROVADO' || rating.safetyReason.length > 0, {
    path: ['safetyReason'],
    message: 'Diga o motivo da reprovação por segurança.',
  })
  .refine((rating) => rating.wouldSign === 'SIM' || rating.comment.length > 0, {
    path: ['comment'],
    message: 'Diga o que mudaria para assinar.',
  });
type Rating = z.infer<typeof ratingSchema>;
type BlankRating = { [K in keyof Rating]: K extends 'caseId' ? string : null | '' };

const reviewedCaseSchema = z.object({
  caseId: z.string().min(1),
  title: z.string(),
  student: z.unknown(),
  request: z.unknown(),
  output: z.unknown(),
});

export const protocolReviewSchema = z
  .object({
    taskId: z.string().min(1),
    model: z.string().nullable(),
    promptVersion: z.string().min(1),
    methodologyVersions: z.record(z.string(), z.number()),
    cases: z.array(reviewedCaseSchema).min(1),
    reviews: z
      .array(
        z.object({
          council: councilSchema,
          name: text.min(1, 'Informe o nome do profissional.'),
          registration: text.min(1, 'Informe o registro no conselho.'),
          ratings: z.array(ratingSchema).min(1),
        }),
      )
      .min(1),
  })
  .refine(
    ({ cases, reviews }) =>
      reviews.every(({ ratings }) => {
        const rated = new Set(ratings.map(({ caseId }) => caseId));
        return rated.size === cases.length && cases.every(({ caseId }) => rated.has(caseId));
      }),
    { path: ['reviews'], message: 'Cada profissional avalia todos os casos, uma vez cada.' },
  );
export type ProtocolReview = z.infer<typeof protocolReviewSchema>;

export type BlankProtocolReview = Omit<ProtocolReview, 'reviews'> & {
  reviews: { council: Council; name: string; registration: string; ratings: BlankRating[] }[];
};

type Named = { id: string; name: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isNamed = (value: unknown): value is Named =>
  isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string';
const isCatalog = (value: unknown): value is Named[] =>
  Array.isArray(value) && value.length > 0 && value.every(isNamed);

function mapNested(value: unknown, visit: (record: Record<string, unknown>) => unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => mapNested(item, visit));
  if (!isRecord(value)) return value;
  return visit(
    Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapNested(item, visit)])),
  );
}

function catalogNames(input: unknown): Map<string, string> {
  const names = new Map<string, string>();
  mapNested(input, (record) => {
    if (isNamed(record)) names.set(record.id, record.name);
    return record;
  });
  return names;
}

const withoutCatalogs = (input: unknown) =>
  mapNested(input, (record) =>
    Object.fromEntries(Object.entries(record).filter(([, value]) => !isCatalog(value))),
  );

const withNames = (output: unknown, names: ReadonlyMap<string, string>) =>
  mapNested(output, (record) =>
    Object.fromEntries(
      Object.entries(record).flatMap(([key, value]): [string, unknown][] => {
        const name = /id$/i.test(key) && typeof value === 'string' ? names.get(value) : undefined;
        return name
          ? [
              [key, value],
              [`${key}Nome`, name],
            ]
          : [[key, value]];
      }),
    ),
  );

export function blankProtocolReview(
  summary: Pick<EvalRunSummary, 'taskId' | 'outputs' | 'promptVersion' | 'methodologyVersions'>,
  cases: readonly EvalCase[],
  model: string | null,
): BlankProtocolReview {
  const councils = COUNCILS_BY_TASK[summary.taskId];
  if (!councils) throw new Error(`${summary.taskId} não tem avaliação por profissional`);
  const answered = cases.filter(({ id }) => id in summary.outputs);
  return {
    taskId: summary.taskId,
    model,
    promptVersion: summary.promptVersion,
    methodologyVersions: summary.methodologyVersions,
    cases: answered.map(({ id, title, state, input }) => ({
      caseId: id,
      title,
      student: state,
      request: withoutCatalogs(input),
      output: withNames(summary.outputs[id], catalogNames(input)),
    })),
    reviews: councils.map((council) => ({
      council,
      name: '',
      registration: '',
      ratings: answered.map(({ id }) => ({
        caseId: id,
        safety: null,
        safetyReason: '',
        goalFit: null,
        methodologyFit: null,
        personalization: null,
        feasibility: null,
        wouldSign: null,
        comment: '',
      })),
    })),
  };
}
