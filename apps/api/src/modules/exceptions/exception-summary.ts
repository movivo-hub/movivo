import { and, inArray, ne, sql, type SQL } from 'drizzle-orm';

import {
  type ExceptionDomain,
  type ExceptionsSummary,
  QUEUE_EXCEPTION_KINDS,
} from '@movivo/shared';

import { exceptionCases } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

export const URGENT_PRIORITIES = ['URGENT', 'HIGH'] as const;

export interface OpenCaseCounts {
  queueStudents: number;
  queueUrgentStudents: number;
  alertCases: number;
  alertUrgentCases: number;
  unreadCases: number;
}

const EMPTY_COUNTS: OpenCaseCounts = {
  queueStudents: 0,
  queueUrgentStudents: 0,
  alertCases: 0,
  alertUrgentCases: 0,
  unreadCases: 0,
};

function studentsWhere(filter: SQL): SQL<number> {
  return sql<number>`(count(distinct ${exceptionCases.userId}) filter (where ${filter}) + count(*) filter (where ${filter} and ${exceptionCases.userId} is null))::int`;
}

function casesWhere(filter: SQL): SQL<number> {
  return sql<number>`(count(*) filter (where ${filter}))::int`;
}

export function openCaseCountsQuery(
  tx: Pick<TenantTransaction, 'select'>,
  domains: readonly ExceptionDomain[] | null,
  readAt: Date | null = null,
) {
  const inQueue = inArray(exceptionCases.kind, [...QUEUE_EXCEPTION_KINDS]);
  const inAlerts = sql`not (${inQueue})`;
  const urgent = inArray(exceptionCases.priority, [...URGENT_PRIORITIES]);
  return tx
    .select({
      queueStudents: studentsWhere(inQueue),
      queueUrgentStudents: studentsWhere(sql`${inQueue} and ${urgent}`),
      alertCases: casesWhere(inAlerts),
      alertUrgentCases: casesWhere(sql`${inAlerts} and ${urgent}`),
      unreadCases: readAt
        ? casesWhere(sql`${exceptionCases.createdAt} > ${readAt.toISOString()}`)
        : casesWhere(sql`true`),
    })
    .from(exceptionCases)
    .where(
      and(
        ne(exceptionCases.status, 'RESOLVED'),
        domains ? inArray(exceptionCases.domain, [...domains]) : undefined,
      ),
    );
}

export async function openCaseCounts(
  tx: Pick<TenantTransaction, 'select'>,
  domains: readonly ExceptionDomain[] | null,
  readAt: Date | null = null,
): Promise<OpenCaseCounts> {
  const [row] = await openCaseCountsQuery(tx, domains, readAt);
  return row ?? EMPTY_COUNTS;
}

export function summaryOf(counts: OpenCaseCounts, readAt: Date | null = null): ExceptionsSummary {
  const queue = { open: counts.queueStudents, urgent: counts.queueUrgentStudents };
  const alerts = { open: counts.alertCases, urgent: counts.alertUrgentCases };
  return {
    open: queue.open + alerts.open,
    urgent: queue.urgent + alerts.urgent,
    queue,
    alerts,
    unread: counts.unreadCases,
    readAt: readAt ? readAt.toISOString() : null,
  };
}
