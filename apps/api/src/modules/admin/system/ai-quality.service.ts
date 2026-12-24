import { Injectable } from '@nestjs/common';
import {
  aiQualityResponseSchema,
  CHAT_REPLY,
  FIXED_CHAT_REPLY_KINDS,
  type AiQualityResponse,
  type MarketingPeriodDays,
} from '@movivo/shared';
import { sql, type SQL } from 'drizzle-orm';

import { TenantDatabase } from '../../../core/database/tenant-database.service';

const TIMEZONE = 'America/Sao_Paulo' as const;
const DATA_QUALITY = [
  'Texto fixo e correções só são contados a partir da versão que passou a registrá-los.',
  'As notas vêm da auditoria automática das mensagens enviadas pelos agentes; as respostas do chat ainda não passam por ela.',
];

type Row = Record<string, unknown>;

const WEEK = sql`to_char(date_trunc('week', created_at AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM-DD')`;
const scoreOf = (criterion: string) =>
  sql`round(avg((scores->>${criterion}::text)::numeric), 2)::float8`;

@Injectable()
export class AiQualityService {
  constructor(private readonly db: TenantDatabase) {}

  async overview(
    periodDays: MarketingPeriodDays,
    now: Date = new Date(),
  ): Promise<AiQualityResponse> {
    const since = sql`${new Date(now.getTime() - periodDays * 86_400_000).toISOString()}::timestamptz`;
    const chatSources = sql.join(
      [CHAT_REPLY, ...FIXED_CHAT_REPLY_KINDS].map((source) => sql`${source}`),
      sql`, `,
    );

    const [scores, chatWeeks, chatKinds, runWeeks, tasks, cost] = await this.db.runAsSystem(
      async (tx) => {
        const run = async (statement: SQL) => (await tx.execute(statement)) as unknown as Row[];
        return [
          await run(sql`
            WITH reviews AS (
              SELECT ${WEEK} AS week, flow, judged, verdict, scores
              FROM message_quality_reviews WHERE created_at >= ${since}
            )
            SELECT week, flow, count(*)::int AS reviewed,
              count(*) FILTER (WHERE judged)::int AS judged,
              count(*) FILTER (WHERE verdict = 'REVIEW')::int AS "needsReview",
              ${scoreOf('accuracy')} AS accuracy,
              ${scoreOf('depth')} AS depth,
              ${scoreOf('clarity')} AS clarity
            FROM reviews
            GROUP BY GROUPING SETS ((flow), (week), (week, flow))
            ORDER BY week DESC NULLS FIRST, reviewed DESC, flow`),
          await run(sql`
            SELECT ${WEEK} AS week, count(*)::int AS replies,
              count(*) FILTER (WHERE source_type <> ${CHAT_REPLY})::int AS "fixedReplies"
            FROM conversations
            WHERE direction = 'OUTBOUND' AND source_type IN (${chatSources})
              AND created_at >= ${since}
            GROUP BY 1`),
          await run(sql`
            SELECT source_type AS kind, count(*)::int AS total
            FROM conversations
            WHERE direction = 'OUTBOUND' AND source_type IN (${chatSources})
              AND created_at >= ${since}
            GROUP BY 1 ORDER BY total DESC`),
          await run(sql`
            SELECT ${WEEK} AS week, count(*)::int AS calls,
              count(*) FILTER (WHERE input_snapshot ? 'correction')::int AS corrections,
              coalesce(sum(cost_brl) FILTER (WHERE user_id IS NOT NULL), 0)::float8 AS "costBrl",
              count(DISTINCT user_id)::int AS students
            FROM model_runs WHERE created_at >= ${since}
            GROUP BY 1`),
          await run(sql`
            WITH executions AS (
              SELECT task_id, count(*) AS calls,
                count(*) FILTER (WHERE status = 'FAILED') AS failed,
                count(*) FILTER (WHERE input_snapshot ? 'correction') AS corrections,
                nullif(sum(latency_ms), 0) AS latency_ms,
                sum(cost_brl) AS cost_brl
              FROM model_runs WHERE created_at >= ${since}
              GROUP BY task_id, coalesce(input_snapshot->>'loopId', id::text)
            )
            SELECT task_id AS "taskId", sum(calls)::int AS calls, sum(failed)::int AS failed,
              sum(corrections)::int AS corrections,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms))::int AS "p50Ms",
              round(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms))::int AS "p95Ms",
              sum(cost_brl)::float8 AS "costBrl"
            FROM executions GROUP BY task_id ORDER BY "costBrl" DESC, task_id`),
          await run(sql`
            WITH students AS (
              SELECT sum(cost_brl)::float8 AS cost FROM model_runs
              WHERE created_at >= ${since} AND user_id IS NOT NULL
              GROUP BY user_id
            )
            SELECT
              (SELECT coalesce(sum(cost_brl), 0)::float8 FROM model_runs
                WHERE created_at >= ${since}) AS "totalBrl",
              count(*)::int AS students, avg(cost) AS "averageBrl",
              percentile_cont(0.5) WITHIN GROUP (ORDER BY cost) AS "medianBrl",
              percentile_cont(0.95) WITHIN GROUP (ORDER BY cost) AS "p95Brl"
            FROM students`),
        ] as const;
      },
    );

    return aiQualityResponseSchema.parse({
      data: {
        periodDays,
        chat: {
          replies: chatKinds.reduce((total, row) => total + Number(row.total), 0),
          fixed: chatKinds.filter((row) => row.kind !== CHAT_REPLY),
        },
        cost: cost[0],
        scores,
        weeks: mergeWeeks(chatWeeks, runWeeks),
        tasks,
      },
      meta: { generatedAt: now.toISOString(), timezone: TIMEZONE, dataQuality: DATA_QUALITY },
    });
  }
}

function mergeWeeks(...sources: ReadonlyArray<readonly Row[]>): Row[] {
  const weeks = new Map<string, Row>();
  for (const row of sources.flat()) {
    const week = String(row.week);
    weeks.set(week, { ...(weeks.get(week) ?? EMPTY_WEEK), ...row });
  }
  return [...weeks.values()].sort((a, b) => String(b.week).localeCompare(String(a.week)));
}

const EMPTY_WEEK = {
  replies: 0,
  fixedReplies: 0,
  calls: 0,
  corrections: 0,
  costBrl: 0,
  students: 0,
};
