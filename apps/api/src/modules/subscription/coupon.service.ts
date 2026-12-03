import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  MIN_CHARGE_CENTS,
  sanitizeCouponCode,
  type AppliedCoupon,
  type CouponAppliesTo,
} from '@movivo/shared';
import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import {
  anamnesisSessions,
  couponRedemptions,
  influencerCoupons,
  influencers,
  subscriptions,
} from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { PAYMENT_GATEWAY, type PaymentGateway } from './payment/payment-gateway.types';
import { PLAN_CATALOG, type SubscriptionPlan } from './subscription-model';

const TIMEZONE = 'America/Sao_Paulo';
const COUPON_ALLOWED_STATUSES = new Set(['TRIALING', 'PENDING_PAYMENT', 'EXPIRED', 'CANCELED']);
const PRICE_CHANGED_TTL_SECONDS = 24 * 60 * 60;
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const percent = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

interface CouponLike {
  code: string;
  discountType: string;
  discountValue: number;
  appliesTo: string;
}

export interface CouponPrice {
  listChargeCents: number;
  chargeCents: number;
  discountCents: number;
  priceCents: number;
  monthlyCents: number;
  totalCents: number;
}

export function priceWithCoupon(plan: SubscriptionPlan, coupon: CouponLike): CouponPrice {
  const spec = PLAN_CATALOG[plan];
  const listCharge = plan === 'MONTHLY' ? spec.monthlyCents : spec.priceCents;
  const discount =
    coupon.discountType === 'PERCENT'
      ? Math.round((listCharge * coupon.discountValue) / 10_000)
      : coupon.discountValue;
  const charge = Math.max(listCharge - discount, Math.min(MIN_CHARGE_CENTS, listCharge));
  const monthly = plan === 'MONTHLY' ? charge : Math.round(charge / spec.months);
  return {
    listChargeCents: listCharge,
    chargeCents: charge,
    discountCents: listCharge - charge,
    priceCents: charge,
    monthlyCents: monthly,
    totalCents: charge,
  };
}

export function describeCoupon(coupon: CouponLike): string {
  const amount =
    coupon.discountType === 'PERCENT'
      ? `${percent.format(coupon.discountValue / 100)}%`
      : brl.format(coupon.discountValue / 100);
  const scope =
    (coupon.appliesTo as CouponAppliesTo) === 'FIRST_CHARGE'
      ? 'só na primeira cobrança'
      : 'em todas as cobranças do plano';
  return `${amount} de desconto ${scope}`;
}

type CouponRow = typeof influencerCoupons.$inferSelect;
type SubscriptionRow = typeof subscriptions.$inferSelect;

@Injectable()
export class CouponService {
  constructor(
    private readonly db: TenantDatabase,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(CouponService.name);
  }

  async current(userId: string): Promise<AppliedCoupon | null> {
    return this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select({ redemption: couponRedemptions, coupon: influencerCoupons })
        .from(couponRedemptions)
        .innerJoin(influencerCoupons, eq(influencerCoupons.id, couponRedemptions.couponId))
        .innerJoin(subscriptions, eq(subscriptions.id, couponRedemptions.subscriptionId))
        .where(and(eq(subscriptions.userId, userId), isNull(couponRedemptions.removedAt)))
        .limit(1);
      if (!row) return null;
      return {
        code: row.coupon.code,
        appliesTo: row.redemption.appliesTo as CouponAppliesTo,
        description: describeCoupon(row.coupon),
        listChargeCents:
          row.redemption.plan === 'MONTHLY'
            ? row.redemption.listMonthlyCents
            : row.redemption.listTotalCents,
        discountCents: row.redemption.restoredAt ? 0 : row.redemption.discountCents,
      };
    });
  }

  async apply(userId: string, rawCode: string): Promise<AppliedCoupon> {
    const code = sanitizeCouponCode(rawCode);
    if (!code) throw new BadRequestException('Cupom inválido.');
    await this.db.runAsSystem(async (tx) => {
      const sub = await this.subscriptionOf(tx, userId);
      if (!sub) throw new BadRequestException('Assinatura não encontrada.');
      if (!COUPON_ALLOWED_STATUSES.has(sub.status)) {
        throw new BadRequestException('O cupom só pode ser usado antes do pagamento.');
      }
      const coupon = await this.usableCoupon(tx, code, sub.plan as SubscriptionPlan);
      await this.removeActive(tx, sub.id);
      await this.redeem(tx, sub, coupon);
    });
    await this.markPriceChanged(userId);
    const applied = await this.current(userId);
    if (!applied) throw new BadRequestException('Não foi possível aplicar o cupom.');
    return applied;
  }

  async remove(userId: string): Promise<void> {
    await this.db.runAsSystem(async (tx) => {
      const sub = await this.subscriptionOf(tx, userId);
      if (!sub || !COUPON_ALLOWED_STATUSES.has(sub.status)) return;
      if (await this.removeActive(tx, sub.id)) await this.restoreListPrice(tx, sub);
    });
    await this.markPriceChanged(userId);
  }

  async repriceAfterPlanSwitch(userId: string): Promise<void> {
    await this.db.runAsSystem(async (tx) => {
      const sub = await this.subscriptionOf(tx, userId);
      if (!sub) return;
      const [active] = await tx
        .select({ redemption: couponRedemptions, coupon: influencerCoupons })
        .from(couponRedemptions)
        .innerJoin(influencerCoupons, eq(influencerCoupons.id, couponRedemptions.couponId))
        .where(
          and(eq(couponRedemptions.subscriptionId, sub.id), isNull(couponRedemptions.removedAt)),
        )
        .limit(1);
      if (!active) return;
      await this.removeActive(tx, sub.id);
      if (this.allowsPlan(active.coupon, sub.plan as SubscriptionPlan)) {
        await this.redeem(tx, sub, active.coupon);
      }
    });
  }

  async applyFromSignup(userId: string): Promise<void> {
    try {
      const [session] = await this.db.runAsSystem((tx) =>
        tx
          .select({ couponCode: anamnesisSessions.couponCode })
          .from(anamnesisSessions)
          .where(
            and(
              eq(anamnesisSessions.userId, userId),
              eq(anamnesisSessions.flow, 'INITIAL'),
              isNotNull(anamnesisSessions.couponCode),
            ),
          )
          .orderBy(asc(anamnesisSessions.createdAt))
          .limit(1),
      );
      if (session?.couponCode) await this.apply(userId, session.couponCode);
    } catch (error) {
      this.logger.info(
        { event: 'signup_coupon_skipped', userId, reason: (error as Error).message },
        'signup_coupon_skipped',
      );
    }
  }

  async onPaymentSettled(subscriptionId: string): Promise<void> {
    const restored = await this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select({ redemption: couponRedemptions, sub: subscriptions })
        .from(couponRedemptions)
        .innerJoin(subscriptions, eq(subscriptions.id, couponRedemptions.subscriptionId))
        .where(
          and(
            eq(couponRedemptions.subscriptionId, subscriptionId),
            isNull(couponRedemptions.removedAt),
            isNull(couponRedemptions.restoredAt),
            eq(couponRedemptions.appliesTo, 'FIRST_CHARGE'),
          ),
        )
        .limit(1);
      if (!row) return null;
      await tx
        .update(couponRedemptions)
        .set({ restoredAt: new Date() })
        .where(eq(couponRedemptions.id, row.redemption.id));
      await this.restoreListPrice(tx, row.sub);
      return row.sub;
    });
    if (!restored) return;
    const plan = restored.plan as SubscriptionPlan;
    if (plan === 'MONTHLY' && restored.externalSubscriptionId) {
      try {
        await this.gateway.updateRecurringValue(
          restored.externalSubscriptionId,
          PLAN_CATALOG.MONTHLY.monthlyCents,
        );
      } catch (error) {
        this.logger.error(
          { event: 'coupon_restore_gateway_failed', subscriptionId, err: error },
          'coupon_restore_gateway_failed',
        );
      }
    }
    this.logger.info({ event: 'coupon_first_charge_restored', subscriptionId }, 'coupon_restored');
  }

  async dropIfUnavailable(userId: string): Promise<string | null> {
    const dropped = await this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select({
          sub: subscriptions,
          coupon: influencerCoupons,
          archivedAt: influencers.archivedAt,
          today: sql<string>`(now() at time zone ${TIMEZONE})::date::text`,
        })
        .from(couponRedemptions)
        .innerJoin(subscriptions, eq(subscriptions.id, couponRedemptions.subscriptionId))
        .innerJoin(influencerCoupons, eq(influencerCoupons.id, couponRedemptions.couponId))
        .leftJoin(influencers, eq(influencers.id, influencerCoupons.influencerId))
        .where(
          and(
            eq(subscriptions.userId, userId),
            isNull(couponRedemptions.removedAt),
            isNull(couponRedemptions.restoredAt),
          ),
        )
        .limit(1);
      if (!row) return null;
      const { coupon } = row;
      const available =
        coupon.active &&
        coupon.deletedAt === null &&
        row.archivedAt === null &&
        (!coupon.endsOn || row.today <= coupon.endsOn);
      if (available) return null;
      await this.removeActive(tx, row.sub.id);
      await this.restoreListPrice(tx, row.sub);
      return coupon.code;
    });
    if (dropped) {
      await this.markPriceChanged(userId);
      this.logger.info(
        { event: 'checkout_coupon_dropped', userId, code: dropped },
        'checkout_coupon_dropped',
      );
    }
    return dropped;
  }

  async consumePriceChanged(userId: string): Promise<boolean> {
    const key = this.keys.forUser(userId, 'checkout', 'price-changed');
    return (await this.redis.del(key)) > 0;
  }

  private async markPriceChanged(userId: string): Promise<void> {
    const key = this.keys.forUser(userId, 'checkout', 'price-changed');
    await this.redis.set(key, '1', 'EX', PRICE_CHANGED_TTL_SECONDS);
  }

  private async subscriptionOf(
    tx: TenantTransaction,
    userId: string,
  ): Promise<SubscriptionRow | undefined> {
    const [sub] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .limit(1);
    return sub;
  }

  private allowsPlan(coupon: CouponRow, plan: SubscriptionPlan): boolean {
    return !coupon.plans || coupon.plans.includes(plan);
  }

  private async usableCoupon(
    tx: TenantTransaction,
    code: string,
    plan: SubscriptionPlan,
  ): Promise<CouponRow> {
    const [row] = await tx
      .select({
        coupon: influencerCoupons,
        archivedAt: influencers.archivedAt,
        today: sql<string>`(now() at time zone ${TIMEZONE})::date::text`,
        used: sql<number>`(select count(*)::int from ${couponRedemptions} r
          where r.coupon_id = ${influencerCoupons.id} and r.removed_at is null)`,
      })
      .from(influencerCoupons)
      .leftJoin(influencers, eq(influencers.id, influencerCoupons.influencerId))
      .where(and(eq(influencerCoupons.code, code), isNull(influencerCoupons.deletedAt)))
      .limit(1);
    if (!row || !row.coupon.active || row.archivedAt) {
      throw new BadRequestException('Cupom inválido ou desativado.');
    }
    const { coupon, today } = row;
    if (coupon.startsOn && today < coupon.startsOn) {
      throw new BadRequestException('Este cupom ainda não está valendo.');
    }
    if (coupon.endsOn && today > coupon.endsOn) {
      throw new BadRequestException('Este cupom expirou.');
    }
    if (coupon.maxRedemptions !== null && row.used >= coupon.maxRedemptions) {
      throw new BadRequestException('Este cupom já atingiu o limite de usos.');
    }
    if (!this.allowsPlan(coupon, plan)) {
      throw new BadRequestException('Este cupom não vale para o plano escolhido.');
    }
    return coupon;
  }

  private async redeem(
    tx: TenantTransaction,
    sub: SubscriptionRow,
    coupon: CouponRow,
  ): Promise<void> {
    const plan = sub.plan as SubscriptionPlan;
    const spec = PLAN_CATALOG[plan];
    const price = priceWithCoupon(plan, coupon);
    await tx.insert(couponRedemptions).values({
      couponId: coupon.id,
      subscriptionId: sub.id,
      userId: sub.userId,
      plan,
      appliesTo: coupon.appliesTo,
      listTotalCents: spec.priceCents,
      listMonthlyCents: spec.monthlyCents,
      discountCents: price.discountCents,
    });
    await tx
      .update(subscriptions)
      .set({
        priceCents: price.priceCents,
        monthlyPriceCents: price.monthlyCents,
        totalPriceCents: price.totalCents,
      })
      .where(eq(subscriptions.id, sub.id));
  }

  private async removeActive(tx: TenantTransaction, subscriptionId: string): Promise<boolean> {
    const removed = await tx
      .update(couponRedemptions)
      .set({ removedAt: new Date() })
      .where(
        and(
          eq(couponRedemptions.subscriptionId, subscriptionId),
          isNull(couponRedemptions.removedAt),
        ),
      )
      .returning({ id: couponRedemptions.id });
    return removed.length > 0;
  }

  private async restoreListPrice(tx: TenantTransaction, sub: SubscriptionRow): Promise<void> {
    const spec = PLAN_CATALOG[sub.plan as SubscriptionPlan];
    await tx
      .update(subscriptions)
      .set({
        priceCents: spec.priceCents,
        monthlyPriceCents: spec.monthlyCents,
        totalPriceCents: spec.priceCents,
      })
      .where(eq(subscriptions.id, sub.id));
  }
}
