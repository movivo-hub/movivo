import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  basisPointsToPercent,
  contractInputSchema,
  couponInputSchema,
  influencerEmailInputSchema,
  influencerInputSchema,
  markPayoutPaidSchema,
  payoutInputSchema,
  percentToBasisPoints,
  type Deliverable,
  type InfluencerContractStatus,
  type InfluencerDetail,
  type InfluencerDetailResponse,
  type InfluencerEmailStatus,
  type InfluencerMetrics,
  type InfluencerStatus,
  type InfluencerSummary,
  type InfluencersResponse,
  type PayoutStatus,
} from '@movivo/shared';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';

import { AppConfigService } from '../../../core/config';
import {
  influencerContracts,
  influencerCoupons,
  influencerEmails,
  influencerPayouts,
  influencers,
  staff,
  type InfluencerContractRow,
  type InfluencerCouponRow,
  type InfluencerRow,
} from '../../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../../core/database/tenant-database.service';
import { strictSafeParse } from '../../../core/validation/strict-input';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { AuditService } from '../audit.service';
import { couponValues, couponView } from './coupon-values';
import { ResendEmailClient } from './resend-email.client';

const TIMEZONE = 'America/Sao_Paulo' as const;
const TODAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

type MetricsRow = Record<string, string | number | null>;

function num(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

function today(): string {
  return TODAY.format(new Date());
}

const ATTRIBUTION_CTES = sql`
  link_owner as (
    select distinct on (a.user_id) a.user_id, i.id as influencer_id
    from anamnesis_sessions a
    join influencers i on i.referral_code = a.referral_code
    where a.user_id is not null and a.flow = 'INITIAL' and a.referral_code is not null
    order by a.user_id, a.created_at
  ),
  coupon_owner as (
    select distinct on (r.user_id) r.user_id, c.influencer_id
    from coupon_redemptions r
    join influencer_coupons c on c.id = r.coupon_id
    -- Cupom da própria marca não tira o aluno do influenciador que trouxe pelo link.
    where r.removed_at is null and c.influencer_id is not null
    order by r.user_id, r.redeemed_at desc
  ),
  owner as (
    select coalesce(co.user_id, lo.user_id) as user_id,
           coalesce(co.influencer_id, lo.influencer_id) as influencer_id,
           case when co.user_id is not null then 'COUPON' else 'LINK' end as via
    from coupon_owner co
    full join link_owner lo on lo.user_id = co.user_id
  ),
  pay as (
    select o.influencer_id, o.via, o.user_id, p.amount_cents,
           to_char(p.occurred_at at time zone 'America/Sao_Paulo', 'YYYY-MM') as month,
           (select coalesce(k.commission_bps, i.default_commission_bps)
              from influencer_contracts k
              join influencers i on i.id = k.influencer_id
             where k.influencer_id = o.influencer_id
               and k.status in ('ACTIVE', 'ENDED')
               and (p.occurred_at at time zone 'America/Sao_Paulo')::date >= k.starts_on
               and (k.ends_on is null
                    or (p.occurred_at at time zone 'America/Sao_Paulo')::date <= k.ends_on)
             order by k.starts_on desc
             limit 1) as bps
    from owner o
    join payments p on p.user_id = o.user_id
    where p.status <> 'FAILED'
  )`;

@Injectable()
export class InfluencersService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly audit: AuditService,
    private readonly email: ResendEmailClient,
    private readonly config: AppConfigService,
  ) {}

  async list(): Promise<InfluencersResponse> {
    const result = await this.db.runAsSystem(async (tx) => {
      const rows = await tx
        .select()
        .from(influencers)
        .where(isNull(influencers.archivedAt))
        .orderBy(influencers.name);
      const metrics = await this.metrics(tx);
      const coupons = await tx
        .select()
        .from(influencerCoupons)
        .where(and(eq(influencerCoupons.active, true), isNull(influencerCoupons.deletedAt)));
      const contracts = await tx.select().from(influencerContracts);
      const summaries = rows.map((row) =>
        this.summary(
          row,
          metrics.get(row.id),
          coupons.filter((coupon) => coupon.influencerId === row.id),
          contracts.filter((contract) => contract.influencerId === row.id),
        ),
      );
      return {
        influencers: summaries,
        totals: {
          revenueCents: summaries.reduce((sum, item) => sum + item.metrics.revenueCents, 0),
          commissionEarnedCents: summaries.reduce(
            (sum, item) => sum + item.metrics.commissionEarnedCents,
            0,
          ),
          commissionBalanceCents: summaries.reduce(
            (sum, item) => sum + item.metrics.commissionBalanceCents,
            0,
          ),
          paidCustomers: summaries.reduce((sum, item) => sum + item.metrics.paidCustomers, 0),
          activeInfluencers: summaries.filter((item) => item.status === 'ACTIVE').length,
        },
        emailConfigured: this.email.configured,
        siteUrl: this.config.siteUrl,
      };
    });
    return this.envelope(result);
  }

  async detail(id: string): Promise<InfluencerDetailResponse> {
    const influencer = await this.db.runAsSystem(async (tx) => {
      const row = await this.find(tx, id);
      const metrics = await this.metrics(tx, id);
      const coupons = await tx
        .select()
        .from(influencerCoupons)
        .where(and(eq(influencerCoupons.influencerId, id), isNull(influencerCoupons.deletedAt)))
        .orderBy(desc(influencerCoupons.createdAt));
      const contracts = await tx
        .select()
        .from(influencerContracts)
        .where(eq(influencerContracts.influencerId, id))
        .orderBy(desc(influencerContracts.startsOn));
      const payouts = await tx
        .select()
        .from(influencerPayouts)
        .where(eq(influencerPayouts.influencerId, id))
        .orderBy(desc(influencerPayouts.periodEnd), desc(influencerPayouts.createdAt));
      const emails = await tx
        .select({ email: influencerEmails, sentByName: staff.name })
        .from(influencerEmails)
        .leftJoin(staff, eq(staff.id, influencerEmails.sentBy))
        .where(eq(influencerEmails.influencerId, id))
        .orderBy(desc(influencerEmails.createdAt))
        .limit(100);
      const couponStats = await tx.execute<{
        coupon_id: string;
        redemptions: number;
        revenue: string;
      }>(sql`
        select c.id as coupon_id,
               (select count(*)::int from coupon_redemptions r
                 where r.coupon_id = c.id and r.removed_at is null) as redemptions,
               coalesce((select sum(p.amount_cents) from coupon_redemptions r
                          join payments p on p.user_id = r.user_id and p.status <> 'FAILED'
                         where r.coupon_id = c.id and r.removed_at is null), 0)::text as revenue
        from influencer_coupons c
        where c.influencer_id = ${id} and c.deleted_at is null
      `);
      const monthly = await tx.execute<{ month: string; revenue: string; commission: string }>(sql`
        with ${ATTRIBUTION_CTES}
        select month,
               coalesce(sum(amount_cents), 0)::text as revenue,
               coalesce(sum(round(amount_cents * bps / 10000.0)) filter (where bps is not null), 0)::text
                 as commission
        from pay
        where influencer_id = ${id}
        group by month
        order by month
      `);
      const stats = new Map(couponStats.map((stat) => [stat.coupon_id, stat]));
      const base = this.summary(
        row,
        metrics.get(id),
        coupons.filter((coupon) => coupon.active),
        contracts,
      );
      const detail: InfluencerDetail = {
        ...base,
        pixKey: row.pixKey,
        taxId: row.taxId,
        notes: row.notes,
        coupons: coupons.map((coupon) => ({
          ...couponView(coupon),
          redemptions: num(stats.get(coupon.id)?.redemptions),
          revenueCents: num(stats.get(coupon.id)?.revenue),
        })),
        contracts: contracts.map((contract) => this.contractView(contract)),
        payouts: payouts.map((payout) => ({
          id: payout.id,
          periodStart: payout.periodStart,
          periodEnd: payout.periodEnd,
          amountCents: payout.amountCents,
          status: payout.status as PayoutStatus,
          paidOn: payout.paidOn,
          reference: payout.reference,
          notes: payout.notes,
          createdAt: payout.createdAt.toISOString(),
        })),
        emails: emails.map(({ email, sentByName }) => ({
          id: email.id,
          subject: email.subject,
          body: email.body,
          status: email.status as InfluencerEmailStatus,
          error: email.error,
          sentByName,
          createdAt: email.createdAt.toISOString(),
        })),
        monthly: monthly.map((point) => ({
          month: point.month,
          revenueCents: num(point.revenue),
          commissionCents: num(point.commission),
        })),
      };
      return detail;
    });
    return this.envelope({
      influencer,
      emailConfigured: this.email.configured,
      siteUrl: this.config.siteUrl,
    });
  }

  async create(actor: AuthenticatedUser, body: unknown) {
    const input = this.parse(influencerInputSchema, body);
    const id = await this.db.runAsSystem(async (tx) => {
      const [row] = await this.uniqueGuard(
        () =>
          tx
            .insert(influencers)
            .values({
              ...this.influencerValues(input),
              createdBy: actor.userId,
            })
            .returning({ id: influencers.id }),
        'Já existe um influenciador com esse código de link.',
      );
      if (!row) throw new BadRequestException('Não foi possível cadastrar o influenciador.');
      await this.log(tx, actor, 'marketing.influencer.create', 'influencers', row.id, {
        name: input.name,
        referralCode: input.referralCode,
      });
      return row.id;
    });
    return this.detail(id);
  }

  async update(actor: AuthenticatedUser, id: string, body: unknown) {
    const input = this.parse(influencerInputSchema, body);
    await this.db.runAsSystem(async (tx) => {
      await this.find(tx, id);
      await this.uniqueGuard(
        () =>
          tx.update(influencers).set(this.influencerValues(input)).where(eq(influencers.id, id)),
        'Já existe um influenciador com esse código de link.',
      );
      await this.log(tx, actor, 'marketing.influencer.update', 'influencers', id, {
        status: input.status,
        referralCode: input.referralCode,
        defaultCommissionPercent: input.defaultCommissionPercent,
      });
    });
    return this.detail(id);
  }

  async archive(actor: AuthenticatedUser, id: string) {
    await this.db.runAsSystem(async (tx) => {
      await this.find(tx, id);
      await tx
        .update(influencers)
        .set({ archivedAt: new Date(), status: 'ENDED' })
        .where(eq(influencers.id, id));
      await tx
        .update(influencerCoupons)
        .set({ active: false })
        .where(eq(influencerCoupons.influencerId, id));
      await this.log(tx, actor, 'marketing.influencer.archive', 'influencers', id, {});
    });
    return { data: { archived: true }, meta: this.meta() };
  }

  async createCoupon(actor: AuthenticatedUser, influencerId: string, body: unknown) {
    const input = this.parse(couponInputSchema, body);
    await this.db.runAsSystem(async (tx) => {
      await this.find(tx, influencerId);
      const [row] = await this.uniqueGuard(
        () =>
          tx
            .insert(influencerCoupons)
            .values({ ...couponValues(input), influencerId, createdBy: actor.userId })
            .returning({ id: influencerCoupons.id }),
        'Já existe um cupom com esse código.',
      );
      await this.log(tx, actor, 'marketing.coupon.create', 'influencer_coupons', this.idOf(row), {
        code: input.code,
        discountType: input.discountType,
        discountValue: input.discountValue,
        appliesTo: input.appliesTo,
      });
    });
    return this.detail(influencerId);
  }

  async updateCoupon(actor: AuthenticatedUser, couponId: string, body: unknown) {
    const input = this.parse(couponInputSchema, body);
    const influencerId = await this.db.runAsSystem(async (tx) => {
      const [coupon] = await tx
        .select()
        .from(influencerCoupons)
        .where(and(eq(influencerCoupons.id, couponId), isNull(influencerCoupons.deletedAt)))
        .limit(1);
      if (!coupon) throw new NotFoundException('Cupom não encontrado.');
      await this.uniqueGuard(
        () =>
          tx
            .update(influencerCoupons)
            .set(couponValues(input))
            .where(eq(influencerCoupons.id, couponId)),
        'Já existe um cupom com esse código.',
      );
      await this.log(tx, actor, 'marketing.coupon.update', 'influencer_coupons', couponId, {
        code: input.code,
        active: input.active,
        discountValue: input.discountValue,
      });
      return coupon.influencerId;
    });
    if (!influencerId)
      throw new NotFoundException('Este cupom é da marca; edite em Cupons de desconto.');
    return this.detail(influencerId);
  }

  async createContract(actor: AuthenticatedUser, influencerId: string, body: unknown) {
    const input = this.parse(contractInputSchema, body);
    await this.db.runAsSystem(async (tx) => {
      await this.find(tx, influencerId);
      const [row] = await tx
        .insert(influencerContracts)
        .values({ ...this.contractValues(input), influencerId, createdBy: actor.userId })
        .returning({ id: influencerContracts.id });
      await this.log(
        tx,
        actor,
        'marketing.contract.create',
        'influencer_contracts',
        this.idOf(row),
        { title: input.title, status: input.status, startsOn: input.startsOn },
      );
    });
    return this.detail(influencerId);
  }

  async updateContract(actor: AuthenticatedUser, contractId: string, body: unknown) {
    const input = this.parse(contractInputSchema, body);
    const influencerId = await this.db.runAsSystem(async (tx) => {
      const [contract] = await tx
        .select()
        .from(influencerContracts)
        .where(eq(influencerContracts.id, contractId))
        .limit(1);
      if (!contract) throw new NotFoundException('Contrato não encontrado.');
      await tx
        .update(influencerContracts)
        .set(this.contractValues(input))
        .where(eq(influencerContracts.id, contractId));
      await this.log(tx, actor, 'marketing.contract.update', 'influencer_contracts', contractId, {
        status: input.status,
        startsOn: input.startsOn,
        endsOn: input.endsOn ?? null,
        commissionPercent: input.commissionPercent ?? null,
      });
      return contract.influencerId;
    });
    return this.detail(influencerId);
  }

  async createPayout(actor: AuthenticatedUser, influencerId: string, body: unknown) {
    const input = this.parse(payoutInputSchema, body);
    await this.db.runAsSystem(async (tx) => {
      await this.find(tx, influencerId);
      const [row] = await tx
        .insert(influencerPayouts)
        .values({
          influencerId,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          amountCents: input.amountCents,
          notes: input.notes ?? null,
          createdBy: actor.userId,
        })
        .returning({ id: influencerPayouts.id });
      await this.log(tx, actor, 'marketing.payout.create', 'influencer_payouts', this.idOf(row), {
        amountCents: input.amountCents,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
      });
    });
    return this.detail(influencerId);
  }

  async payPayout(actor: AuthenticatedUser, payoutId: string, body: unknown) {
    const input = this.parse(markPayoutPaidSchema, body);
    const influencerId = await this.db.runAsSystem(async (tx) => {
      const [payout] = await tx
        .select()
        .from(influencerPayouts)
        .where(eq(influencerPayouts.id, payoutId))
        .limit(1);
      if (!payout) throw new NotFoundException('Pagamento de comissão não encontrado.');
      if (payout.status === 'PAID') throw new ConflictException('Esta comissão já está paga.');
      await tx
        .update(influencerPayouts)
        .set({ status: 'PAID', paidOn: input.paidOn, reference: input.reference ?? null })
        .where(eq(influencerPayouts.id, payoutId));
      await this.log(tx, actor, 'marketing.payout.pay', 'influencer_payouts', payoutId, {
        paidOn: input.paidOn,
        amountCents: payout.amountCents,
      });
      return payout.influencerId;
    });
    return this.detail(influencerId);
  }

  async sendEmail(actor: AuthenticatedUser, influencerId: string, body: unknown) {
    const input = this.parse(influencerEmailInputSchema, body);
    const influencer = await this.db.runAsSystem((tx) => this.find(tx, influencerId));
    if (!influencer.email) {
      throw new BadRequestException('Cadastre o e-mail do influenciador antes de enviar.');
    }
    if (!this.email.configured) {
      throw new BadRequestException('O envio de e-mail ainda não foi configurado na plataforma.');
    }
    const result = await this.email.send({
      to: influencer.email,
      subject: input.subject,
      text: input.body,
    });
    await this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .insert(influencerEmails)
        .values({
          influencerId,
          toEmail: influencer.email ?? '',
          subject: input.subject,
          body: input.body,
          status: result.ok ? 'SENT' : 'FAILED',
          providerMessageId: result.ok ? result.providerMessageId : null,
          error: result.ok ? null : result.error,
          sentBy: actor.userId,
        })
        .returning({ id: influencerEmails.id });
      await this.log(tx, actor, 'marketing.influencer.email', 'influencer_emails', this.idOf(row), {
        status: result.ok ? 'SENT' : 'FAILED',
        subject: input.subject,
      });
    });
    if (!result.ok) throw new BadRequestException(result.error);
    return this.detail(influencerId);
  }

  private async metrics(
    tx: TenantTransaction,
    onlyId?: string,
  ): Promise<Map<string, InfluencerMetrics>> {
    const rows = await tx.execute<MetricsRow>(sql`
      with ${ATTRIBUTION_CTES}
      select i.id,
        (select count(*)::int from anamnesis_sessions a
          where a.referral_code = i.referral_code and a.flow = 'INITIAL') as link_signups,
        (select count(*)::int from coupon_redemptions r
           join influencer_coupons c on c.id = r.coupon_id
          where c.influencer_id = i.id and r.removed_at is null) as coupon_redemptions,
        (select count(distinct user_id)::int from pay
          where pay.influencer_id = i.id and pay.amount_cents > 0) as paid_customers,
        coalesce((select sum(amount_cents) from pay where pay.influencer_id = i.id), 0)::text
          as revenue,
        coalesce((select sum(amount_cents) from pay
                   where pay.influencer_id = i.id and via = 'COUPON'), 0)::text as revenue_coupon,
        coalesce((select sum(amount_cents) from pay
                   where pay.influencer_id = i.id and via = 'LINK'), 0)::text as revenue_link,
        coalesce((select sum(amount_cents) from pay
                   where pay.influencer_id = i.id and bps is not null), 0)::text as commissionable,
        coalesce((select sum(round(amount_cents * bps / 10000.0)) from pay
                   where pay.influencer_id = i.id and bps is not null), 0)::text as commission,
        coalesce((select sum(amount_cents) from influencer_payouts x
                   where x.influencer_id = i.id and x.status = 'PAID'), 0)::text as commission_paid,
        coalesce((select sum(fixed_fee_cents) from influencer_contracts k
                   where k.influencer_id = i.id and k.status in ('ACTIVE', 'ENDED')), 0)::text
          as fixed_fees,
        (select count(*)::int from owner o join subscriptions s on s.user_id = o.user_id
          where o.influencer_id = i.id and s.status = 'ACTIVE') as active_customers,
        coalesce((select sum(coalesce(s.monthly_price_cents, s.price_cents)) from owner o
                    join subscriptions s on s.user_id = o.user_id
                   where o.influencer_id = i.id and s.status = 'ACTIVE'), 0)::text as mrr
      from influencers i
      where ${onlyId ? sql`i.id = ${onlyId}` : sql`i.archived_at is null`}
    `);
    const map = new Map<string, InfluencerMetrics>();
    for (const row of rows) {
      const revenue = num(row.revenue);
      const commission = num(row.commission);
      const paid = num(row.commission_paid);
      const fixedFees = num(row.fixed_fees);
      const paidCustomers = num(row.paid_customers);
      const cost = fixedFees + commission;
      map.set(String(row.id), {
        linkSignups: num(row.link_signups),
        couponRedemptions: num(row.coupon_redemptions),
        paidCustomers,
        activeCustomers: num(row.active_customers),
        monthlyRecurringCents: num(row.mrr),
        revenueCents: revenue,
        revenueByVia: { COUPON: num(row.revenue_coupon), LINK: num(row.revenue_link) },
        commissionableRevenueCents: num(row.commissionable),
        commissionEarnedCents: commission,
        commissionPaidCents: paid,
        commissionBalanceCents: commission - paid,
        fixedFeesCents: fixedFees,
        costPerCustomerCents: paidCustomers > 0 ? Math.round(cost / paidCustomers) : null,
        returnOnCost: cost > 0 ? Math.round((revenue / cost) * 100) / 100 : null,
      });
    }
    return map;
  }

  private summary(
    row: InfluencerRow,
    metrics: InfluencerMetrics | undefined,
    activeCoupons: InfluencerCouponRow[],
    contracts: InfluencerContractRow[],
  ): InfluencerSummary {
    const now = today();
    const current = contracts
      .filter(
        (contract) =>
          contract.status === 'ACTIVE' &&
          contract.startsOn <= now &&
          (!contract.endsOn || contract.endsOn >= now),
      )
      .sort((a, b) => b.startsOn.localeCompare(a.startsOn))[0];
    const lateDeliverables = contracts
      .filter((contract) => contract.status !== 'CANCELED')
      .flatMap((contract) => contract.deliverables ?? [])
      .filter(
        (item) => item.status === 'PENDING' && item.dueOn !== null && item.dueOn < now,
      ).length;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      status: row.status as InfluencerStatus,
      referralCode: row.referralCode,
      defaultCommissionPercent: basisPointsToPercent(row.defaultCommissionBps),
      socialProfiles: row.socialProfiles ?? [],
      niche: row.niche,
      city: row.city,
      activeCoupons: activeCoupons.filter((coupon) => coupon.active).map((coupon) => coupon.code),
      currentContract: current
        ? { id: current.id, title: current.title, endsOn: current.endsOn }
        : null,
      lateDeliverables,
      metrics: metrics ?? this.emptyMetrics(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private contractView(contract: InfluencerContractRow) {
    return {
      id: contract.id,
      title: contract.title,
      status: contract.status as InfluencerContractStatus,
      startsOn: contract.startsOn,
      endsOn: contract.endsOn,
      commissionPercent:
        contract.commissionBps === null ? null : basisPointsToPercent(contract.commissionBps),
      fixedFeeCents: contract.fixedFeeCents,
      paymentTerms: contract.paymentTerms,
      documentUrl: contract.documentUrl,
      deliverables: (contract.deliverables ?? []) as Deliverable[],
      notes: contract.notes,
      createdAt: contract.createdAt.toISOString(),
      updatedAt: contract.updatedAt.toISOString(),
    };
  }

  private emptyMetrics(): InfluencerMetrics {
    return {
      linkSignups: 0,
      couponRedemptions: 0,
      paidCustomers: 0,
      activeCustomers: 0,
      monthlyRecurringCents: 0,
      revenueCents: 0,
      revenueByVia: { COUPON: 0, LINK: 0 },
      commissionableRevenueCents: 0,
      commissionEarnedCents: 0,
      commissionPaidCents: 0,
      commissionBalanceCents: 0,
      fixedFeesCents: 0,
      costPerCustomerCents: null,
      returnOnCost: null,
    };
  }

  private influencerValues(input: z.output<typeof influencerInputSchema>) {
    return {
      name: input.name,
      email: input.email ?? null,
      phone: input.phone ?? null,
      status: input.status,
      referralCode: input.referralCode,
      defaultCommissionBps: percentToBasisPoints(input.defaultCommissionPercent),
      socialProfiles: input.socialProfiles,
      niche: input.niche ?? null,
      city: input.city ?? null,
      pixKey: input.pixKey ?? null,
      taxId: input.taxId ?? null,
      notes: input.notes ?? null,
    };
  }

  private contractValues(input: z.output<typeof contractInputSchema>) {
    return {
      title: input.title,
      status: input.status,
      startsOn: input.startsOn,
      endsOn: input.endsOn,
      commissionBps:
        input.commissionPercent === null ? null : percentToBasisPoints(input.commissionPercent),
      fixedFeeCents: input.fixedFeeCents,
      paymentTerms: input.paymentTerms ?? null,
      documentUrl: input.documentUrl ?? null,
      deliverables: input.deliverables,
      notes: input.notes ?? null,
    };
  }

  private async find(tx: TenantTransaction, id: string): Promise<InfluencerRow> {
    const [row] = await tx
      .select()
      .from(influencers)
      .where(and(eq(influencers.id, id), isNull(influencers.archivedAt)))
      .limit(1);
    if (!row) throw new NotFoundException('Influenciador não encontrado.');
    return row;
  }

  private idOf(row: { id: string } | undefined): string {
    if (!row) throw new BadRequestException('Não foi possível salvar.');
    return row.id;
  }

  private async uniqueGuard<T>(run: () => Promise<T>, message: string): Promise<T> {
    try {
      return await run();
    } catch (error) {
      const code =
        (error as { code?: string; cause?: { code?: string } }).code ??
        (error as { cause?: { code?: string } }).cause?.code;
      if (code === '23505') throw new ConflictException(message);
      throw error;
    }
  }

  private parse<T>(schema: z.ZodType<T>, input: unknown): T {
    const result = strictSafeParse(schema, input);
    if (!result.success) {
      const first = result.error.issues[0];
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: first?.message ?? 'Dados inválidos.',
        issues: result.error.issues,
      });
    }
    return result.data;
  }

  private async log(
    tx: TenantTransaction,
    actor: AuthenticatedUser,
    action: string,
    entityType: string,
    entityId: string,
    changes: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.append(tx, {
      actorId: actor.userId,
      userId: actor.userId,
      action,
      entityType,
      entityId,
      changes,
    });
  }

  private meta() {
    return { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] };
  }

  private envelope<T>(data: T) {
    return {
      data,
      meta: {
        ...this.meta(),
        dataQuality: [
          'Venda do influenciador = aluno que usou o cupom dele no pagamento ou, sem cupom, que se cadastrou pelo link dele. Se os dois existirem, vale o cupom.',
          'Receita = pagamentos que de fato entraram, já descontados estornos.',
          'Comissão = receita recebida enquanto um contrato vigente ou encerrado cobria a data do pagamento × a comissão do contrato (ou a padrão do influenciador).',
        ],
      },
    };
  }
}
