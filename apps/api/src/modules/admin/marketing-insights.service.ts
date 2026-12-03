import { Injectable } from '@nestjs/common';
import {
  SUBSCRIPTION_PLANS,
  type ControlCenterMarketingInsightsResponse,
  type ControlCenterMetric,
  type MarketingPeriodDays,
  type PlanMixRow,
} from '@movivo/shared';
import { sql } from 'drizzle-orm';

import {
  anamnesisSessions,
  payments,
  subscriptions,
  userStatusTransitions,
} from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';

const TIMEZONE = 'America/Sao_Paulo' as const;
const MINIMUM_SEGMENT_SIZE = 10;
const DAY_MS = 86_400_000;
const DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

type Data = ControlCenterMarketingInsightsResponse['data'];

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function suppressSmall(value: number): number | null {
  return value > 0 && value < MINIMUM_SEGMENT_SIZE ? null : value;
}

@Injectable()
export class MarketingInsightsService {
  constructor(private readonly db: TenantDatabase) {}

  async insights(days: MarketingPeriodDays): Promise<ControlCenterMarketingInsightsResponse> {
    const data = await this.db.runAsSystem(async (tx) => {
      const funnel = await this.funnel(tx, days);
      const pace = await this.pace(tx, days);
      const timing = await this.timing(tx, days);
      const referrers = await this.referrers(tx, days);
      const planMix = await this.planMix(tx, days);
      return {
        periodDays: days,
        funnel,
        pace,
        ...timing,
        ...referrers,
        planMix,
        minimumSegmentSize: MINIMUM_SEGMENT_SIZE as 10,
      } satisfies Data;
    });
    return {
      data,
      meta: {
        generatedAt: new Date().toISOString(),
        timezone: TIMEZONE,
        dataQuality: [
          `Período: cadastros novos abertos nos últimos ${days} dias, comparados com os ${days} dias anteriores.`,
          'Trial e pagamento mostram o que essas pessoas já fizeram até hoje; os cadastros mais recentes ainda estão no meio do caminho.',
          'Assinatura paga = primeiro pagamento que de fato entrou na conta, não só autorizado.',
          `Números entre 1 e ${MINIMUM_SEGMENT_SIZE - 1} aparecem como "menos de ${MINIMUM_SEGMENT_SIZE}", inclusive nos dias do gráfico.`,
          'A origem por site guarda só o endereço do site, nunca a página exata.',
        ],
      },
    };
  }

  private async funnel(tx: TenantTransaction, days: number): Promise<Data['funnel']> {
    const rows = await tx.execute<Record<string, string | number | null>>(sql`
      with cohort as (
        select a.user_id, a.submitted_at,
               (a.created_at >= now() - make_interval(days => ${days}::int)) as is_current
        from ${anamnesisSessions} a
        where a.flow = 'INITIAL'
          and a.created_at >= now() - make_interval(days => ${days * 2}::int)
      )
      select
        count(*) filter (where is_current)::int as started_cur,
        count(*) filter (where not is_current)::int as started_prev,
        count(*) filter (where is_current and submitted_at is not null)::int as submitted_cur,
        count(*) filter (where not is_current and submitted_at is not null)::int as submitted_prev,
        count(distinct c.user_id) filter (where is_current and exists (
          select 1 from ${userStatusTransitions} t
          where t.user_id = c.user_id and t.to_status = 'TRIAL_STARTED'))::int as trial_cur,
        count(distinct c.user_id) filter (where not is_current and exists (
          select 1 from ${userStatusTransitions} t
          where t.user_id = c.user_id and t.to_status = 'TRIAL_STARTED'))::int as trial_prev,
        count(distinct c.user_id) filter (where is_current and exists (
          select 1 from ${payments} p
          where p.user_id = c.user_id and p.status = 'SETTLED' and p.amount_cents > 0))::int as paid_cur,
        count(distinct c.user_id) filter (where not is_current and exists (
          select 1 from ${payments} p
          where p.user_id = c.user_id and p.status = 'SETTLED' and p.amount_cents > 0))::int as paid_prev
      from cohort c
    `);
    const row = rows[0] ?? {};
    const pair = (key: string, definition: string) => ({
      current: this.count(toNumber(row[`${key}_cur`]), definition),
      previous: this.count(toNumber(row[`${key}_prev`]), `${definition} Período anterior.`),
    });
    return {
      started: pair('started', 'Cadastros novos abertos no período.'),
      submitted: pair('submitted', 'Desses, quantos foram enviados até o fim.'),
      trialStarted: pair('trial', 'Pessoas da coorte que entraram em trial.'),
      paid: pair('paid', 'Pessoas da coorte com primeiro pagamento liquidado.'),
    };
  }

  private async pace(tx: TenantTransaction, days: number): Promise<Data['pace']> {
    const rows = await tx.execute<{ kind: string; day: string; total: number }>(sql`
      select 'started' as kind,
             to_char(a.created_at at time zone ${TIMEZONE}, 'YYYY-MM-DD') as day,
             count(*)::int as total
      from ${anamnesisSessions} a
      where a.flow = 'INITIAL' and a.created_at >= now() - make_interval(days => ${days}::int)
      group by 2
      union all
      select 'submitted' as kind,
             to_char(a.submitted_at at time zone ${TIMEZONE}, 'YYYY-MM-DD') as day,
             count(*)::int as total
      from ${anamnesisSessions} a
      where a.flow = 'INITIAL' and a.submitted_at >= now() - make_interval(days => ${days}::int)
      group by 2
    `);
    const started = new Map<string, number>();
    const submitted = new Map<string, number>();
    for (const row of rows) {
      (row.kind === 'started' ? started : submitted).set(row.day, toNumber(row.total));
    }
    const today = Date.now();
    return Array.from({ length: days }, (_, index) => {
      const date = DAY_FORMATTER.format(new Date(today - (days - 1 - index) * DAY_MS));
      return {
        date,
        started: suppressSmall(started.get(date) ?? 0),
        submitted: suppressSmall(submitted.get(date) ?? 0),
      };
    });
  }

  private async timing(
    tx: TenantTransaction,
    days: number,
  ): Promise<Pick<Data, 'medianMinutesToSubmit' | 'medianDaysToPaid'>> {
    const rows = await tx.execute<{
      submitted: number;
      median_minutes: string | null;
      paid: number;
      median_days: string | null;
    }>(sql`
      with cohort as (
        select a.user_id, a.created_at, a.submitted_at
        from ${anamnesisSessions} a
        where a.flow = 'INITIAL' and a.submitted_at is not null
          and a.created_at >= now() - make_interval(days => ${days}::int)
      ),
      first_paid as (
        select c.submitted_at, min(p.occurred_at) as paid_at
        from cohort c
        join ${payments} p on p.user_id = c.user_id and p.status = 'SETTLED' and p.amount_cents > 0
        group by c.user_id, c.submitted_at
      )
      select
        (select count(*)::int from cohort) as submitted,
        (select percentile_cont(0.5) within group (
           order by extract(epoch from submitted_at - created_at) / 60) from cohort)::text
          as median_minutes,
        (select count(*)::int from first_paid where paid_at >= submitted_at) as paid,
        (select percentile_cont(0.5) within group (
           order by extract(epoch from paid_at - submitted_at) / 86400)
         from first_paid where paid_at >= submitted_at)::text as median_days
    `);
    const row = rows[0];
    const submittedCount = toNumber(row?.submitted);
    const paidCount = toNumber(row?.paid);
    const minutes = row?.median_minutes == null ? null : Number(row.median_minutes);
    const daysToPaid = row?.median_days == null ? null : Number(row.median_days);
    return {
      medianMinutesToSubmit:
        submittedCount >= MINIMUM_SEGMENT_SIZE && minutes !== null && Number.isFinite(minutes)
          ? {
              value: Math.round(minutes * 10) / 10,
              unit: 'MINUTES',
              status: 'AVAILABLE',
              definition: `Mediana entre abrir e enviar o cadastro, sobre ${submittedCount} envios da coorte.`,
            }
          : this.unavailable(
              'MINUTES',
              `Precisa de ao menos ${MINIMUM_SEGMENT_SIZE} cadastros enviados na coorte do período.`,
            ),
      medianDaysToPaid:
        paidCount >= MINIMUM_SEGMENT_SIZE && daysToPaid !== null && Number.isFinite(daysToPaid)
          ? {
              value: Math.round(daysToPaid * 10) / 10,
              unit: 'COUNT',
              status: 'AVAILABLE',
              definition: `Mediana de dias entre enviar o cadastro e o primeiro pagamento liquidado, sobre ${paidCount} pagantes da coorte.`,
            }
          : this.unavailable(
              'COUNT',
              `Precisa de ao menos ${MINIMUM_SEGMENT_SIZE} pagantes na coorte do período (o trial dura 7 dias).`,
            ),
    };
  }

  private async referrers(
    tx: TenantTransaction,
    days: number,
  ): Promise<Pick<Data, 'referrers' | 'suppressedReferrers'>> {
    const rows = await tx.execute<{ host: string; total: number }>(sql`
      select lower(a.referrer_host) as host, count(*)::int as total
      from ${anamnesisSessions} a
      where a.flow = 'INITIAL' and a.referrer_host is not null and a.referrer_host <> ''
        and a.created_at >= now() - make_interval(days => ${days}::int)
      group by 1
      order by 2 desc
    `);
    const publishable = rows
      .map((row) => ({ host: row.host, count: toNumber(row.total) }))
      .filter((row) => row.count >= MINIMUM_SEGMENT_SIZE);
    return {
      referrers: publishable.slice(0, 10),
      suppressedReferrers: rows.length - publishable.length,
    };
  }

  private async planMix(tx: TenantTransaction, days: number): Promise<PlanMixRow[]> {
    const rows = await tx.execute<{ kind: string; plan: string; total: number }>(sql`
      select 'selected' as kind, a.selected_plan::text as plan, count(*)::int as total
      from ${anamnesisSessions} a
      where a.flow = 'INITIAL' and a.created_at >= now() - make_interval(days => ${days}::int)
      group by 2
      union all
      select 'contracted' as kind, s.plan::text as plan, count(*)::int as total
      from ${subscriptions} s
      where s.status in ('TRIALING', 'ACTIVE')
      group by 2
    `);
    const column = (kind: string) => {
      const values = new Map(
        rows.filter((row) => row.kind === kind).map((row) => [row.plan, toNumber(row.total)]),
      );
      const suppress = [...values.values()].some((value) => suppressSmall(value) === null);
      return (plan: string) => (suppress ? null : (values.get(plan) ?? 0));
    };
    const selected = column('selected');
    const contracted = column('contracted');
    return SUBSCRIPTION_PLANS.map((plan) => ({
      plan: plan.id,
      label: plan.label,
      selected: selected(plan.id),
      contracted: contracted(plan.id),
    }));
  }

  private count(value: number, definition: string): ControlCenterMetric {
    if (value > 0 && value < MINIMUM_SEGMENT_SIZE) {
      return this.unavailable(
        'COUNT',
        `${definition} Menos de ${MINIMUM_SEGMENT_SIZE}, oculto por privacidade.`,
      );
    }
    return { value, unit: 'COUNT', status: 'AVAILABLE', definition };
  }

  private unavailable(unit: ControlCenterMetric['unit'], definition: string): ControlCenterMetric {
    return { value: null, unit, status: 'UNAVAILABLE', definition };
  }
}
