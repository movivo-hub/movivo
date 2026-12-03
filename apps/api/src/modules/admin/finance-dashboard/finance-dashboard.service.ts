import { Injectable } from '@nestjs/common';
import {
  ExpenseCategory,
  type ExpenseItem,
  type ResultDashboardResponse,
  type RevenueDashboardResponse,
} from '@movivo/shared';
import { sql } from 'drizzle-orm';

import {
  TenantDatabase,
  type TenantTransaction,
} from '../../../core/database/tenant-database.service';
import { buildFinancialProjection } from '../financial-projection';

const TIMEZONE = 'America/Sao_Paulo' as const;
const HISTORY_MONTHS = 12;
const AI_WINDOW_DAYS = 30;
const TRIAL_ENDING_DAYS = 7;
const SILENT_RENEWAL_DAYS = 30;
const SILENCE_DAYS = 14;
const RENEWAL_HORIZON_DAYS = 90;
const COHORT_MONTHS = 6;
const LIST_LIMIT = 50;
const RECENT_PAYMENTS = 30;
const EXPENSE_LIMIT = 200;

const PAYING = sql`(s.activated_at is not null and s.status in ('ACTIVE', 'PAST_DUE', 'PENDING_PAYMENT', 'TRIALING'))`;

type Row = Record<string, unknown>;

const int = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
};
const iso = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};
const text = (value: unknown): string | null =>
  value === null || value === undefined ? null : String(value);
const percent = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;

@Injectable()
export class FinanceDashboardService {
  constructor(private readonly db: TenantDatabase) {}

  async revenue(): Promise<RevenueDashboardResponse> {
    const data = await this.db.runAsSystem(async (tx) => {
      const subscriptionMonths = await this.subscriptionMonths(tx);
      const paymentMonths = await this.paymentMonths(tx);
      const currentMonth = subscriptionMonths.at(-1)?.month ?? this.currentMonth();

      const monthly = subscriptionMonths.map((item) => {
        const paid = paymentMonths.get(item.month);
        return {
          month: item.month,
          mrrCents: item.mrrCents,
          payingSubscribers: item.paying,
          newSubscribers: item.newCount,
          canceled: item.canceled,
          receivedCents: paid?.grossCents ?? 0,
          receivedNetCents: paid?.netCents ?? 0,
        };
      });
      const current = subscriptionMonths.at(-1);
      const previous = subscriptionMonths.at(-2);

      const [status] = rows(
        await tx.execute(sql`
          select
            count(*) filter (where s.status = 'TRIALING' and s.activated_at is null)::int as trialing,
            count(*) filter (where ${PAYING} and (s.status = 'PAST_DUE' or s.status = 'PENDING_PAYMENT'))::int as past_due,
            coalesce(sum(s.monthly_price_cents) filter (
              where ${PAYING} and (s.status = 'PAST_DUE' or s.status = 'PENDING_PAYMENT')
            ), 0)::bigint as past_due_mrr,
            count(*) filter (
              where s.trial_ends_at >= now() - make_interval(days => 90) and s.trial_ends_at < now()
            )::int as trials_ended,
            count(*) filter (
              where s.trial_ends_at >= now() - make_interval(days => 90) and s.trial_ends_at < now()
                and s.activated_at is not null
            )::int as trials_converted
          from subscriptions s
        `),
      );

      const [refunds] = rows(
        await tx.execute(sql`
          select coalesce(sum(p.amount_cents) filter (where p.amount_cents < 0), 0)::bigint as refunds
          from payments p
          where p.status <> 'FAILED'
            and to_char(p.occurred_at at time zone ${TIMEZONE}, 'YYYY-MM') = ${currentMonth}
        `),
      );

      const byPlan = rows(
        await tx.execute(sql`
          select s.plan::text as plan, count(*)::int as subscribers,
                 coalesce(sum(s.monthly_price_cents), 0)::bigint as mrr
          from subscriptions s where ${PAYING}
          group by 1 order by 3 desc
        `),
      ).map((row) => ({
        plan: String(row.plan),
        subscribers: int(row.subscribers),
        mrrCents: int(row.mrr),
      }));

      const byPaymentMethod = rows(
        await tx.execute(sql`
          select coalesce(s.payment_method, 'UNKNOWN') as method, count(*)::int as subscribers
          from subscriptions s where ${PAYING}
          group by 1 order by 2 desc
        `),
      ).map((row) => ({ method: String(row.method), subscribers: int(row.subscribers) }));

      const cancelReasons = rows(
        await tx.execute(sql`
          select coalesce(nullif(btrim(s.cancel_reason), ''), 'NAO_INFORMADO') as reason,
                 count(*)::int as total,
                 count(*) filter (where s.canceled_at >= now() - make_interval(days => 90))::int as last_90
          from subscriptions s
          where s.canceled_at is not null and s.activated_at is not null
          group by 1 order by 2 desc
          limit 20
        `),
      ).map((row) => ({
        reason: String(row.reason),
        total: int(row.total),
        last90Days: int(row.last_90),
      }));

      const renewals = rows(
        await tx.execute(sql`
          select to_char(s.current_period_end at time zone ${TIMEZONE}, 'YYYY-MM') as month,
                 count(*)::int as subscriptions,
                 coalesce(sum(s.price_cents), 0)::bigint as amount
          from subscriptions s
          where ${PAYING}
            and s.current_period_end >= now()
            and s.current_period_end < now() + make_interval(days => ${RENEWAL_HORIZON_DAYS}::int)
          group by 1 order by 1
        `),
      ).map((row) => ({
        month: String(row.month),
        subscriptions: int(row.subscriptions),
        amountCents: int(row.amount),
      }));

      const cohorts = rows(
        await tx.execute(sql`
          select to_char(coalesce(s.trial_started_at, s.created_at) at time zone ${TIMEZONE}, 'YYYY-MM') as month,
                 count(*)::int as entered,
                 count(*) filter (where s.activated_at is not null)::int as converted,
                 count(*) filter (where ${PAYING})::int as active_now
          from subscriptions s
          where coalesce(s.trial_started_at, s.created_at)
                >= date_trunc('month', now() at time zone ${TIMEZONE}) at time zone ${TIMEZONE}
                   - make_interval(months => ${COHORT_MONTHS - 1}::int)
          group by 1 order by 1 desc
        `),
      ).map((row) => ({
        month: String(row.month),
        entered: int(row.entered),
        converted: int(row.converted),
        activeNow: int(row.active_now),
      }));

      const lastInbound = sql`(
        select max(c.created_at) from conversations c
        where c.user_id = s.user_id and c.direction = 'INBOUND'
      )`;

      const pastDue = rows(
        await tx.execute(sql`
          select s.id, s.user_id, u.name, s.plan::text as plan, s.price_cents,
                 coalesce(s.next_billing_at, s.current_period_end) as due_at,
                 s.payment_attempt, s.payment_method
          from subscriptions s join users u on u.id = s.user_id
          where ${PAYING} and (s.status = 'PAST_DUE' or s.status = 'PENDING_PAYMENT')
          order by 6 asc nulls last
          limit ${LIST_LIMIT}
        `),
      ).map((row) => ({
        subscriptionId: String(row.id),
        userId: text(row.user_id),
        name: text(row.name),
        plan: String(row.plan),
        amountCents: int(row.price_cents),
        dueAt: iso(row.due_at),
        attempts: int(row.payment_attempt),
        method: text(row.payment_method),
      }));

      const trialsEnding = rows(
        await tx.execute(sql`
          select s.id, s.user_id, u.name, s.plan::text as plan, s.trial_ends_at,
                 ${lastInbound} as last_message_at
          from subscriptions s join users u on u.id = s.user_id
          where s.status = 'TRIALING' and s.activated_at is null
            and s.trial_ends_at >= now()
            and s.trial_ends_at < now() + make_interval(days => ${TRIAL_ENDING_DAYS}::int)
          order by s.trial_ends_at asc
          limit ${LIST_LIMIT}
        `),
      ).map((row) => ({
        subscriptionId: String(row.id),
        userId: text(row.user_id),
        name: text(row.name),
        plan: String(row.plan),
        endsAt: iso(row.trial_ends_at) ?? new Date().toISOString(),
        lastMessageAt: iso(row.last_message_at),
      }));

      const silentRenewals = rows(
        await tx.execute(sql`
          select * from (
            select s.id, s.user_id, u.name, s.plan::text as plan, s.price_cents,
                   s.current_period_end, ${lastInbound} as last_message_at
            from subscriptions s join users u on u.id = s.user_id
            where s.status = 'ACTIVE'
              and s.current_period_end >= now()
              and s.current_period_end < now() + make_interval(days => ${SILENT_RENEWAL_DAYS}::int)
          ) renewal
          where renewal.last_message_at is null
             or renewal.last_message_at < now() - make_interval(days => ${SILENCE_DAYS}::int)
          order by renewal.current_period_end asc
          limit ${LIST_LIMIT}
        `),
      ).map((row) => ({
        subscriptionId: String(row.id),
        userId: text(row.user_id),
        name: text(row.name),
        plan: String(row.plan),
        amountCents: int(row.price_cents),
        renewsAt: iso(row.current_period_end) ?? new Date().toISOString(),
        lastMessageAt: iso(row.last_message_at),
      }));

      const orphanPayments = rows(
        await tx.execute(sql`
          select p.id, p.status, p.amount_cents, p.occurred_at
          from payments p where p.subscription_id is null
          order by p.occurred_at desc limit ${LIST_LIMIT}
        `),
      ).map((row) => ({
        paymentId: String(row.id),
        status: String(row.status),
        amountCents: int(row.amount_cents),
        occurredAt: iso(row.occurred_at) ?? new Date().toISOString(),
      }));

      const recentPayments = rows(
        await tx.execute(sql`
          select p.id, p.occurred_at, p.status, p.amount_cents, p.net_amount_cents,
                 s.plan::text as plan, s.payment_method, s.price_cents,
                 coalesce(p.user_id, s.user_id) as user_id, u.name
          from payments p
          left join subscriptions s on s.id = p.subscription_id
          left join users u on u.id = coalesce(p.user_id, s.user_id)
          order by p.occurred_at desc
          limit ${RECENT_PAYMENTS}
        `),
      ).map((row) => {
        const failed = row.status === 'FAILED';
        const amount = int(row.amount_cents);
        return {
          id: String(row.id),
          occurredAt: iso(row.occurred_at) ?? new Date().toISOString(),
          userId: text(row.user_id),
          name: text(row.name),
          plan: text(row.plan),
          method: text(row.payment_method),
          status: String(row.status),
          amountCents: failed ? int(row.price_cents) : amount,
          feeCents: failed ? 0 : Math.abs(amount - int(row.net_amount_cents)),
        };
      });

      const thisMonth = paymentMonths.get(currentMonth);
      const lastMonth = previous ? paymentMonths.get(previous.month) : undefined;
      const closed = subscriptionMonths.slice(0, -1);
      const churnRates = closed
        .map((item, index) => {
          const base = index === 0 ? null : (closed[index - 1]?.paying ?? 0);
          return base ? item.canceled / base : null;
        })
        .filter((rate): rate is number => rate !== null)
        .slice(-3);

      const startMrr = previous?.mrrCents ?? 0;
      const endMrr = current?.mrrCents ?? 0;
      const newMrr = current?.newMrrCents ?? 0;
      const churnedMrr = current?.churnedMrrCents ?? 0;

      return {
        currentMonth,
        totals: {
          mrrCents: endMrr,
          payingSubscribers: current?.paying ?? 0,
          pastDueSubscribers: int(status?.past_due),
          pastDueMrrCents: int(status?.past_due_mrr),
          trialing: int(status?.trialing),
          receivedThisMonthCents: thisMonth?.grossCents ?? 0,
          receivedNetThisMonthCents: thisMonth?.netCents ?? 0,
          receivedLastMonthCents: lastMonth?.grossCents ?? 0,
          refundsThisMonthCents: int(refunds?.refunds),
          canceledThisMonth: current?.canceled ?? 0,
          churnRatePercent: percent(current?.canceled ?? 0, previous?.paying ?? 0),
          averageChurnPercent: churnRates.length
            ? Math.round(
                (churnRates.reduce((sum, rate) => sum + rate, 0) / churnRates.length) * 1000,
              ) / 10
            : null,
          trialsEndedLast90d: int(status?.trials_ended),
          trialsConvertedLast90d: int(status?.trials_converted),
        },
        monthly,
        movement: {
          startMrrCents: startMrr,
          newMrrCents: newMrr,
          newCount: current?.newCount ?? 0,
          churnedMrrCents: churnedMrr,
          churnedCount: current?.canceled ?? 0,
          adjustmentsCents: endMrr - startMrr - newMrr + churnedMrr,
          endMrrCents: endMrr,
        },
        byPlan,
        byPaymentMethod,
        cancelReasons,
        renewals,
        cohorts,
        attention: { pastDue, trialsEnding, silentRenewals, orphanPayments },
        recentPayments,
      };
    });
    return this.envelope(data, [
      'Pagante = assinatura que já foi paga e segue valendo (inclui quem está com pagamento atrasado). Teste grátis não conta.',
      'Receita recorrente mensal = soma do preço mensal contratado de cada pagante, já com cupom. Planos de 3, 6 e 12 meses entram pelo valor mensal equivalente.',
      'Recebido = pagamentos que entraram no mês, já descontados estornos. Pagamento que falhou não entra.',
    ]);
  }

  async result(): Promise<ResultDashboardResponse> {
    const data = await this.db.runAsSystem(async (tx) => {
      const paymentMonths = await this.paymentMonths(tx);
      const months = this.lastMonths();
      const currentMonth = months.at(-1) ?? this.currentMonth();

      const expenseRows = rows(
        await tx.execute(sql`
          select to_char(e.occurred_on, 'YYYY-MM') as month, e.category::text as category,
                 coalesce(sum(e.amount_cents), 0)::bigint as amount
          from expenses e
          where e.occurred_on >= (date_trunc('month', now() at time zone ${TIMEZONE})
                                  - make_interval(months => ${HISTORY_MONTHS - 1}::int))::date
            and e.occurred_on <= (now() at time zone ${TIMEZONE})::date
          group by 1, 2
        `),
      );
      const adRows = rows(
        await tx.execute(sql`
          select to_char(a.spent_on, 'YYYY-MM') as month, coalesce(sum(a.amount_cents), 0)::bigint as amount
          from ad_spend a
          where a.spent_on >= (date_trunc('month', now() at time zone ${TIMEZONE})
                               - make_interval(months => ${HISTORY_MONTHS - 1}::int))::date
          group by 1
        `),
      );

      const expensesByMonth = new Map<string, number>();
      for (const row of expenseRows) {
        const key = String(row.month);
        expensesByMonth.set(key, (expensesByMonth.get(key) ?? 0) + int(row.amount));
      }
      const adByMonth = new Map(adRows.map((row) => [String(row.month), int(row.amount)]));

      const monthly = months.map((month) => {
        const paid = paymentMonths.get(month);
        const revenueCents = paid?.grossCents ?? 0;
        const paymentFeesCents = (paid?.grossCents ?? 0) - (paid?.netCents ?? 0);
        const expensesCents = expensesByMonth.get(month) ?? 0;
        const adSpendCents = adByMonth.get(month) ?? 0;
        const costCents = expensesCents + adSpendCents + paymentFeesCents;
        return {
          month,
          revenueCents,
          costCents,
          expensesCents,
          adSpendCents,
          paymentFeesCents,
          resultCents: revenueCents - costCents,
        };
      });

      const categories = (filter: (month: string) => boolean) => {
        const totals = new Map<string, number>();
        const add = (category: string, amount: number) =>
          totals.set(category, (totals.get(category) ?? 0) + amount);
        for (const row of expenseRows) {
          if (filter(String(row.month))) add(String(row.category), int(row.amount));
        }
        for (const item of monthly) {
          if (!filter(item.month)) continue;
          if (item.paymentFeesCents) add(ExpenseCategory.GATEWAY_PAGAMENTO, item.paymentFeesCents);
          if (item.adSpendCents) add(ExpenseCategory.MARKETING, item.adSpendCents);
        }
        return [...totals.entries()]
          .map(([category, amountCents]) => ({ category, amountCents }))
          .filter((item) => item.amountCents !== 0)
          .sort((a, b) => b.amountCents - a.amountCents);
      };

      const [paying] = rows(
        await tx.execute(sql`
          select count(*)::int as paying, coalesce(sum(s.monthly_price_cents), 0)::bigint as mrr
          from subscriptions s where ${PAYING}
        `),
      );
      const payingSubscribers = int(paying?.paying);

      const aiRows = rows(
        await tx.execute(sql`
          select coalesce(model, 'Desconhecido') as model,
                 count(*)::int as jobs,
                 count(*) filter (where cost_brl > 0)::int as priced,
                 count(*) filter (where cost_brl = 0 and status = 'COMPLETED')::int as unpriced,
                 coalesce(sum(cost_brl), 0)::float8 as cost
          from model_runs
          where created_at >= now() - make_interval(days => ${AI_WINDOW_DAYS}::int)
          group by 1 order by 5 desc
        `),
      );
      const byModel = aiRows.map((row) => ({
        model: String(row.model),
        jobs: int(row.jobs),
        costCents: int(row.priced) > 0 ? Math.round(Number(row.cost) * 100) : null,
      }));
      const pricedModels = byModel.filter((item) => item.costCents !== null);
      const aiCostCents = pricedModels.length
        ? pricedModels.reduce((sum, item) => sum + (item.costCents ?? 0), 0)
        : byModel.length
          ? null
          : 0;

      const expenseList = rows(
        await tx.execute(sql`
          select e.id, e.occurred_on, e.category::text as category, e.supplier, e.description,
                 e.amount_cents, e.is_recurring, e.recurrence_period::text as recurrence_period,
                 e.receipt_ref, e.reverses_expense_id, e.recurring_parent_id, e.created_at,
                 exists (select 1 from expenses r where r.reverses_expense_id = e.id) as reversed
          from expenses e
          order by e.occurred_on desc, e.created_at desc
          limit ${EXPENSE_LIMIT}
        `),
      ).map((row): ExpenseItem => ({
        id: String(row.id),
        occurredOn: String(row.occurred_on).slice(0, 10),
        category: String(row.category),
        supplier: String(row.supplier),
        description: String(row.description),
        amountCents: int(row.amount_cents),
        isRecurring: Boolean(row.is_recurring),
        recurrencePeriod: text(row.recurrence_period),
        receiptRef: text(row.receipt_ref),
        reversesExpenseId: text(row.reverses_expense_id),
        reversed: Boolean(row.reversed),
        generated: row.recurring_parent_id !== null && row.recurring_parent_id !== undefined,
        createdAt: iso(row.created_at) ?? new Date().toISOString(),
      }));

      const thisMonth = monthly.at(-1);
      const projection = buildFinancialProjection(
        monthly
          .filter((item) => item.costCents !== 0)
          .map((item) => ({ month: item.month, amountBrl: item.costCents / 100 })),
        monthly
          .filter((item) => item.revenueCents !== 0)
          .map((item) => ({ month: item.month, grossBrl: item.revenueCents / 100 })),
        currentMonth,
      );

      return {
        currentMonth,
        monthly,
        costByCategoryMonth: categories((month) => month === currentMonth),
        costByCategoryYear: categories(() => true),
        perSubscriber: {
          payingSubscribers,
          revenueCents: payingSubscribers ? Math.round(int(paying?.mrr) / payingSubscribers) : null,
          costCents:
            payingSubscribers && thisMonth
              ? Math.round(thisMonth.costCents / payingSubscribers)
              : null,
          aiCostCents:
            payingSubscribers && aiCostCents !== null
              ? Math.round(aiCostCents / payingSubscribers)
              : null,
        },
        ai: {
          windowDays: AI_WINDOW_DAYS,
          costCents: aiCostCents,
          unpricedJobs: aiRows.reduce((sum, row) => sum + int(row.unpriced), 0),
          byModel,
        },
        expenses: expenseList,
        projection,
      };
    });
    return this.envelope(data, [
      'Custos = despesas lançadas + investimento em anúncios (Campanhas) + taxa cobrada pelo meio de pagamento em cada recebimento.',
      'Despesa entra no mês da data informada no lançamento (data da nota), não no dia em que foi digitada.',
      'Custo de IA é calculado a cada chamada com a tabela de preços vigente; a fatura real do provedor deve ser lançada como despesa.',
    ]);
  }

  private async subscriptionMonths(tx: TenantTransaction) {
    const result = rows(
      await tx.execute(sql`
        with months as (
          select to_char(m, 'YYYY-MM') as month,
                 m as start_local,
                 least(m + interval '1 month', now() at time zone ${TIMEZONE}) as end_local
          from generate_series(
            date_trunc('month', now() at time zone ${TIMEZONE}) - make_interval(months => ${HISTORY_MONTHS - 1}::int),
            date_trunc('month', now() at time zone ${TIMEZONE}),
            interval '1 month'
          ) m
        ), subs as (
          select s.monthly_price_cents as price,
                 s.activated_at at time zone ${TIMEZONE} as started,
                 (case
                    when s.status = 'CANCELED' then coalesce(s.canceled_at, s.updated_at)
                    when s.status in ('EXPIRED', 'PAUSED') then coalesce(s.canceled_at, s.updated_at)
                    else null
                  end) at time zone ${TIMEZONE} as ended
          from subscriptions s
          where s.activated_at is not null
        )
        select m.month,
          coalesce(sum(s.price) filter (
            where s.started < m.end_local and (s.ended is null or s.ended >= m.end_local)
          ), 0)::bigint as mrr,
          count(s.price) filter (
            where s.started < m.end_local and (s.ended is null or s.ended >= m.end_local)
          )::int as paying,
          count(s.price) filter (where s.started >= m.start_local and s.started < m.end_local)::int as new_count,
          coalesce(sum(s.price) filter (where s.started >= m.start_local and s.started < m.end_local), 0)::bigint as new_mrr,
          count(s.price) filter (where s.ended >= m.start_local and s.ended < m.end_local)::int as canceled,
          coalesce(sum(s.price) filter (where s.ended >= m.start_local and s.ended < m.end_local), 0)::bigint as churned_mrr
        from months m
        left join subs s on true
        group by m.month
        order by m.month
      `),
    );
    return result.map((row) => ({
      month: String(row.month),
      mrrCents: int(row.mrr),
      paying: int(row.paying),
      newCount: int(row.new_count),
      newMrrCents: int(row.new_mrr),
      canceled: int(row.canceled),
      churnedMrrCents: int(row.churned_mrr),
    }));
  }

  private async paymentMonths(tx: TenantTransaction) {
    const result = rows(
      await tx.execute(sql`
        select to_char(p.occurred_at at time zone ${TIMEZONE}, 'YYYY-MM') as month,
               coalesce(sum(p.amount_cents), 0)::bigint as gross,
               coalesce(sum(p.net_amount_cents), 0)::bigint as net
        from payments p
        where p.status <> 'FAILED'
          and p.occurred_at >= date_trunc('month', now() at time zone ${TIMEZONE}) at time zone ${TIMEZONE}
                               - make_interval(months => ${HISTORY_MONTHS - 1}::int)
        group by 1
      `),
    );
    return new Map(
      result.map((row) => [
        String(row.month),
        { grossCents: int(row.gross), netCents: int(row.net) },
      ]),
    );
  }

  private currentMonth(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE,
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
  }

  private lastMonths(): string[] {
    const [year = 2026, month = 1] = this.currentMonth().split('-').map(Number);
    return Array.from({ length: HISTORY_MONTHS }, (_, index) => {
      const date = new Date(Date.UTC(year, month - 1 - (HISTORY_MONTHS - 1 - index), 1));
      return date.toISOString().slice(0, 7);
    });
  }

  private envelope<T>(data: T, dataQuality: string[]) {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality },
    };
  }
}

function rows(result: unknown): Row[] {
  if (Array.isArray(result)) return result as Row[];
  const maybe = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(maybe) ? (maybe as Row[]) : [];
}
