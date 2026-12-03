import { BadRequestException, Injectable } from '@nestjs/common';
import {
  auditSearchQuerySchema,
  type AuditOverviewResponse,
  type AuditSearchQuery,
  type AuditSearchResponse,
} from '@movivo/shared';
import { and, asc, count, desc, eq, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { auditLogs, staff } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { strictSafeParse } from '../../core/validation/strict-input';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { AuditService } from './audit.service';

const TIMEZONE = 'America/Sao_Paulo' as const;

const INTEGRITY_WINDOW = 20_000;

const AUTH_FAILURE_ACTIONS = ['AUTH_LOGIN_FAILED', 'AUTH_MFA_FAILED', 'AUTH_STEP_UP_FAILED'];

function expectedHash(zone: 'UTC' | typeof TIMEZONE) {
  const offset = zone === 'UTC' ? '+00' : '-03';
  return sql`encode(public.digest(concat_ws('|', coalesce(a.previous_hash, ''), a.actor_id::text,
    a.user_id::text, a.action, a.entity_type, a.entity_id::text, a.changes::text,
    (a.created_at AT TIME ZONE ${zone})::text || ${offset}), 'sha256'), 'hex')`;
}

@Injectable()
export class AuditQueryService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly audit: AuditService,
  ) {}

  async search(actor: AuthenticatedUser, raw: unknown): Promise<AuditSearchResponse> {
    const parsed = strictSafeParse(auditSearchQuerySchema, raw);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'INVALID_INPUT', issues: parsed.error.issues });
    }
    const input = parsed.data;
    if (input.from && input.to && input.from > input.to) {
      throw new BadRequestException('A data inicial não pode ser posterior à data final.');
    }

    const response = await this.db.runAsSystem(async (tx) => {
      const actorUser = alias(staff, 'audit_actor');
      const where = this.filters(input);
      const offset = (input.page - 1) * input.pageSize;
      const [events, totals, actors, actions] = await Promise.all([
        tx
          .select({
            id: auditLogs.id,
            actorId: auditLogs.actorId,
            actorName: actorUser.name,
            subjectId: auditLogs.userId,
            action: auditLogs.action,
            entityType: auditLogs.entityType,
            entityId: auditLogs.entityId,
            createdAt: auditLogs.createdAt,
          })
          .from(auditLogs)
          .leftJoin(actorUser, eq(actorUser.id, auditLogs.actorId))
          .where(where)
          .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
          .limit(input.pageSize)
          .offset(offset),
        tx.select({ total: count() }).from(auditLogs).where(where),
        tx
          .selectDistinct({ id: auditLogs.actorId, name: actorUser.name })
          .from(auditLogs)
          .leftJoin(actorUser, eq(actorUser.id, auditLogs.actorId))
          .orderBy(asc(actorUser.name), asc(auditLogs.actorId)),
        tx
          .selectDistinct({ action: auditLogs.action })
          .from(auditLogs)
          .orderBy(asc(auditLogs.action)),
      ]);
      const total = Number(totals[0]?.total ?? 0);
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'AUDIT_LOG_VIEWED',
        entityType: 'audit_search',
        entityId: actor.userId,
        changes: {
          actorId: input.actorId ?? null,
          action: input.action ?? null,
          from: input.from ?? null,
          to: input.to ?? null,
          page: input.page,
          pageSize: input.pageSize,
        },
      });
      return {
        events: events.map((event) => ({
          ...event,
          createdAt: event.createdAt.toISOString(),
        })),
        actors,
        actions: actions.map((item) => item.action),
        pagination: {
          page: input.page,
          pageSize: input.pageSize,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / input.pageSize),
        },
      };
    });
    return {
      data: response,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }

  async overview(): Promise<AuditOverviewResponse> {
    const data = await this.db.runAsSystem(async (tx) => {
      const [counts] = (await tx.execute(sql`
        SELECT
          count(*)::int AS total,
          count(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS last24h,
          count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS last7d,
          count(DISTINCT actor_id) FILTER (WHERE created_at >= now() - interval '7 days')::int AS actors7d,
          count(*) FILTER (
            WHERE created_at >= now() - interval '24 hours'
              AND action IN (${sql.join(
                AUTH_FAILURE_ACTIONS.map((action) => sql`${action}`),
                sql`, `,
              )})
          )::int AS auth_failures
        FROM audit_logs`)) as unknown as Array<Record<string, number>>;
      const top = (await tx.execute(sql`
        SELECT action, count(*)::int AS total FROM audit_logs
        WHERE created_at >= now() - interval '7 days'
        GROUP BY action ORDER BY total DESC, action LIMIT 8`)) as unknown as Array<{
        action: string;
        total: number;
      }>;
      const daily = (await tx.execute(sql`
        SELECT to_char(d.day, 'YYYY-MM-DD') AS day, count(a.id)::int AS total
        FROM generate_series(
          (now() AT TIME ZONE ${TIMEZONE})::date - 13,
          (now() AT TIME ZONE ${TIMEZONE})::date,
          interval '1 day'
        ) AS d(day)
        LEFT JOIN audit_logs a ON (a.created_at AT TIME ZONE ${TIMEZONE})::date = d.day::date
        GROUP BY d.day ORDER BY d.day`)) as unknown as Array<{ day: string; total: number }>;
      const [integrity] = (await tx.execute(sql`
        WITH a AS (SELECT * FROM audit_logs ORDER BY id DESC LIMIT ${INTEGRITY_WINDOW})
        SELECT
          count(*)::int AS checked,
          count(*) FILTER (
            WHERE a.row_hash NOT IN (${expectedHash('UTC')}, ${expectedHash(TIMEZONE)})
          )::int AS invalid_hash,
          count(*) FILTER (WHERE a.previous_hash IS NOT NULL AND p.id IS NULL)::int AS orphans,
          (SELECT count(*)::int FROM (
            SELECT previous_hash FROM a WHERE previous_hash IS NOT NULL
            GROUP BY previous_hash HAVING count(*) > 1) f) AS forks
        FROM a LEFT JOIN audit_logs p ON p.row_hash = a.previous_hash`)) as unknown as Array<
        Record<string, number>
      >;
      return {
        total: Number(counts?.total ?? 0),
        last24h: Number(counts?.last24h ?? 0),
        last7d: Number(counts?.last7d ?? 0),
        actors7d: Number(counts?.actors7d ?? 0),
        authFailures24h: Number(counts?.auth_failures ?? 0),
        topActions: top.map((row) => ({ action: row.action, total: Number(row.total) })),
        daily: daily.map((row) => ({ day: row.day, total: Number(row.total) })),
        integrity: {
          checked: Number(integrity?.checked ?? 0),
          invalidHash: Number(integrity?.invalid_hash ?? 0),
          orphans: Number(integrity?.orphans ?? 0),
          forks: Number(integrity?.forks ?? 0),
        },
      };
    });
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }

  private filters(input: AuditSearchQuery): SQL | undefined {
    const filters: SQL[] = [];
    if (input.actorId) filters.push(eq(auditLogs.actorId, input.actorId));
    if (input.action) filters.push(eq(auditLogs.action, input.action));
    if (input.from) {
      filters.push(sql`${auditLogs.createdAt} >= (${input.from}::date AT TIME ZONE ${TIMEZONE})`);
    }
    if (input.to) {
      filters.push(
        sql`${auditLogs.createdAt} < ((${input.to}::date + interval '1 day') AT TIME ZONE ${TIMEZONE})`,
      );
    }
    return filters.length === 0 ? undefined : and(...filters);
  }
}
