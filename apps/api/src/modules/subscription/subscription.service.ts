import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  Inject,
  Injectable,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';
import {
  SUBSCRIPTION_PLANS,
  type BiologicalSex,
  type CancellationFeedback,
  type CheckoutPaymentResult,
  type CheckoutSummary,
  type CreateCheckoutBody,
  type SubscriptionStatus,
  type RefundResult,
  type SubscriptionView,
} from '@movivo/shared';

import { AppConfigService } from '../../core/config';
import type { SubscriptionRow } from '../../core/database/schema';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import {
  type AccessLevel,
  canTransition,
  contractIdsOf,
  InvalidTransitionError,
  isRecurringContract,
  paidThroughFor,
  PLAN_CATALOG,
  referencesContract,
  refundEligibleUntil,
  resolveAccess,
  SUBSCRIPTION_TERMS_VERSION,
  type SubscriptionPlan,
  TRIAL_DAYS,
} from './subscription-model';
import {
  type ExternalContractRefs,
  type GatewayEvent,
  type GatewayEventType,
  PAYMENT_GATEWAY,
  type PaymentGateway,
} from './payment/payment-gateway.types';
import { ShortLinkService } from '../short-link/short-link.service';
import { AccessLinkService } from '../../core/database/access-link.service';
import { CouponService } from './coupon.service';
import { CheckoutTokenService } from './checkout-token.service';
import { SubscriptionRepository } from './subscription.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
const CANCEL_LINK_TTL_MS = 365 * DAY_MS;
const PAYMENT_LOCK_TTL_MS = 30_000;
const RELEASE_LOCK = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

export function nextStatusForEvent(type: GatewayEventType): SubscriptionStatus {
  switch (type) {
    case 'CHECKOUT_CONFIRMED':
    case 'AUTHORIZATION_ACTIVE':
      return 'ACTIVE';
    case 'PAYMENT_FAILED':
      return 'PAST_DUE';
    case 'SUBSCRIPTION_CANCELED':
    case 'REFUNDED':
      return 'CANCELED';
  }
}

function catalogSnapshot(plan: SubscriptionPlan) {
  const spec = PLAN_CATALOG[plan];
  return {
    plan,
    priceCents: spec.priceCents,
    monthlyPriceCents: spec.monthlyCents,
    totalPriceCents: spec.priceCents,
    commitmentMonths: spec.months,
  };
}

@Injectable()
export class SubscriptionService {
  private get hostedCard(): boolean {
    return this.config.payment.provider === 'ASAAS';
  }

  constructor(
    private readonly repo: SubscriptionRepository,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    private readonly config: AppConfigService,
    private readonly logger: PinoLogger,
    private readonly checkoutTokens: CheckoutTokenService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly shortLinks: ShortLinkService,
    private readonly accessLinks: AccessLinkService,
    @Optional() private readonly coupons?: CouponService,
  ) {
    this.logger.setContext(SubscriptionService.name);
  }

  async createCheckoutLink(userId: string): Promise<string> {
    const sub = await this.repo.findByUserId(userId);
    if (!sub) throw new Error('assinatura ausente para gerar checkout');
    const { token } = await this.checkoutTokens.issue(userId);
    const site = this.config.whatsapp.publicSiteUrl;
    return `${site}/assinar/${token}`;
  }

  async createShortCheckoutLink(userId: string): Promise<string> {
    const sub = await this.repo.findByUserId(userId);
    if (!sub) throw new Error('assinatura ausente para gerar checkout');
    const { token, expiresAt } = await this.checkoutTokens.issue(userId);
    const site = this.config.whatsapp.publicSiteUrl;
    const code = await this.shortLinks.create(`${site}/assinar/${token}`, expiresAt);
    return `${site}/checkout/${code}`;
  }

  async createShortCancelLink(userId: string): Promise<string> {
    const site = this.config.whatsapp.publicSiteUrl;
    const { token, expiresAt } = await this.accessLinks.issue(
      'SUBSCRIPTION_PORTAL',
      userId,
      randomUUID(),
      CANCEL_LINK_TTL_MS,
    );
    const code = await this.shortLinks.create(`${site}/conta/${token}`, expiresAt);
    return `${site}/cancelar/${code}`;
  }

  async periodEndedNotice(userId: string): Promise<{
    firstName: string;
    planLabel: string;
    periodEnd: Date | null;
    checkoutUrl: string;
    cancelUrl: string;
  } | null> {
    const sub = await this.repo.findByUserId(userId);
    const plan = SUBSCRIPTION_PLANS.find((candidate) => candidate.id === sub?.plan);
    if (!sub || !plan) return null;
    return {
      firstName: (await this.repo.findFirstName(userId)) ?? 'atleta',
      planLabel: plan.label,
      periodEnd: sub.currentPeriodEnd ?? null,
      checkoutUrl: await this.createShortCheckoutLink(userId),
      cancelUrl: await this.createShortCancelLink(userId),
    };
  }

  async firstNameFor(userId: string): Promise<string> {
    return (await this.repo.findFirstName(userId)) ?? 'atleta';
  }

  async getCheckoutSummary(userId: string, expiresAt: number): Promise<CheckoutSummary | null> {
    const stored = await this.repo.findByUserId(userId);
    if (!stored) return null;
    const sub = await this.refreshCatalogPrice(userId, stored);
    const plan = SUBSCRIPTION_PLANS.find((candidate) => candidate.id === sub.plan);
    if (!plan) return null;
    return {
      plan: plan.id,
      label: plan.label,
      monthlyCents: sub.monthlyPriceCents ?? plan.monthlyCents,
      totalCents: sub.totalPriceCents ?? sub.priceCents,
      months: sub.commitmentMonths ?? plan.months,
      maxInstallments: plan.months,
      status: sub.status,
      expiresAt: new Date(expiresAt).toISOString(),
      methods: ['CARD', 'PIX'],
      hostedCard: this.hostedCard,
      checkoutUrl:
        sub.status === 'PENDING_PAYMENT' && sub.paymentMethod === 'CARD' && this.hostedCard
          ? hostedUrlOf(sub)
          : undefined,
      repurchaseAt: this.repurchaseAt(sub)?.toISOString() ?? null,
      coupon: (await this.coupons?.current(userId)) ?? null,
    };
  }

  async startCheckoutPayment(
    userId: string,
    body: CreateCheckoutBody,
    remoteIp: string,
  ): Promise<CheckoutPaymentResult> {
    if (body.method === 'PIX_AUTOMATIC') {
      throw new BadRequestException('Este meio de pagamento não está disponível nesta conta.');
    }
    if (!body.payer) {
      throw new BadRequestException('Dados do pagador ausentes.');
    }
    const lockKey = this.keys.forUser(userId, 'payment', 'start-lock');
    const lockToken = randomUUID();
    const acquired = await this.redis.set(lockKey, lockToken, 'PX', PAYMENT_LOCK_TTL_MS, 'NX');
    if (acquired !== 'OK') {
      throw new ConflictException('já existe um pagamento sendo iniciado para este contrato');
    }
    try {
      let sub = await this.repo.findByUserId(userId);
      if (!sub) throw new Error('assinatura ausente para iniciar pagamento');
      if (sub.status === 'ACTIVE' || sub.status === 'PAUSED') {
        throw new ConflictException('assinatura não aceita um novo pagamento neste estado');
      }
      if (sub.status === 'CANCELED' && this.repurchaseAt(sub)) {
        throw new ConflictException('assinatura cancelada ainda tem acesso pago vigente');
      }
      sub = await this.refreshCatalogPrice(userId, sub);
      const planChanged = body.plan !== undefined && body.plan !== sub.plan;
      if (body.plan !== undefined && planChanged) {
        sub = await this.switchPlan(userId, sub, body.plan);
        if (this.coupons) {
          await this.coupons.repriceAfterPlanSwitch(userId);
          sub = (await this.repo.findByUserId(userId)) ?? sub;
        }
      }
      const droppedCoupon = (await this.coupons?.dropIfUnavailable(userId)) ?? null;
      if (droppedCoupon) {
        throw new UnprocessableEntityException({
          code: 'COUPON_UNAVAILABLE',
          message: `O cupom ${droppedCoupon} não está mais disponível. O valor foi atualizado; confira e continue.`,
        });
      }
      const priceChanged = (await this.coupons?.consumePriceChanged(userId)) ?? false;
      const spec = PLAN_CATALOG[sub.plan];
      const installments = body.method === 'CARD' ? body.installments : undefined;
      if (
        installments !== undefined &&
        (installments > (sub.commitmentMonths ?? spec.months) ||
          (sub.plan === 'MONTHLY' && installments !== 1))
      ) {
        throw new Error('quantidade de parcelas incompatível com o plano');
      }
      const regenerate = body.regenerate === true;
      const retrying =
        sub.status === 'PENDING_PAYMENT' &&
        sub.paymentMethod === body.method &&
        !regenerate &&
        !planChanged &&
        !priceChanged;
      const reusableCheckoutUrl =
        retrying && body.method === 'CARD' && this.hostedCard ? hostedUrlOf(sub) : undefined;
      if (reusableCheckoutUrl) {
        return { status: 'PENDING', method: 'CARD', checkoutUrl: reusableCheckoutUrl };
      }
      const previous = !retrying && contractIdsOf(sub).length > 0 ? sub : null;
      const paymentAttempt = sub.paymentAttempt + (previous || regenerate ? 1 : 0);
      if (previous) await this.supersede(previous, paymentAttempt);
      const months = sub.commitmentMonths ?? spec.months;
      const result = await this.gateway.startPayment({
        subscriptionId: sub.id,
        userId,
        plan: sub.plan,
        monthlyCents: sub.monthlyPriceCents ?? spec.monthlyCents,
        totalCents: sub.totalPriceCents ?? sub.priceCents,
        months,
        method: body.method,
        payer: body.payer,
        installments,
        remoteIp,
        termsVersion: SUBSCRIPTION_TERMS_VERSION,
        idempotencyKey: `${sub.id}:${paymentAttempt}`,
        returnUrl: body.method === 'CARD' ? await this.createCheckoutLink(userId) : undefined,
      });
      const reopening = sub.status === 'EXPIRED' || sub.status === 'CANCELED';
      await this.repo.patch(userId, sub.id, {
        ...(reopening
          ? {
              currentPeriodStart: null,
              currentPeriodEnd: null,
              activatedAt: null,
              canceledAt: null,
              cancelReason: null,
            }
          : {}),
        status: 'PENDING_PAYMENT',
        paymentProvider: this.gateway.name === 'MOCK' ? null : this.gateway.name,
        paymentMethod: body.method,
        installmentCount: installments ?? 1,
        authorizedPaymentCount: null,
        paymentAttempt,
        externalCustomerId: result.externalCustomerId,
        externalSubscriptionId: result.externalSubscriptionId,
        externalPaymentId: result.externalPaymentId,
        externalInstallmentId: result.externalInstallmentId,
        externalAuthorizationId: result.externalAuthorizationId,
        externalCheckoutSessionId: result.externalCheckoutSessionId,
        checkoutUrl: result.checkoutUrl ?? null,
        termsVersion: SUBSCRIPTION_TERMS_VERSION,
        termsAcceptedAt: new Date(),
        nextBillingAt: parseOptionalDate(result.nextBillingAt),
      });
      return {
        status: result.status,
        method: body.method,
        qrCode: result.qrCode,
        nextBillingAt: result.nextBillingAt,
        checkoutUrl: result.checkoutUrl,
        message:
          result.status === 'PENDING'
            ? 'Aguardando confirmação do Asaas. O acesso será ativado pelo backend.'
            : undefined,
      };
    } finally {
      await this.redis.eval(RELEASE_LOCK, 1, lockKey, lockToken);
    }
  }

  async selectCheckoutPlan(userId: string, plan: SubscriptionPlan): Promise<void> {
    const sub = await this.repo.findByUserId(userId);
    if (!sub) throw new NotFoundException('Assinatura não encontrada.');
    if (sub.status === 'ACTIVE' || sub.status === 'PAUSED') {
      throw new ConflictException('assinatura não aceita troca de plano neste estado');
    }
    if (plan === sub.plan) return;
    await this.switchPlan(userId, sub, plan);
    await this.coupons?.repriceAfterPlanSwitch(userId);
  }

  private async refreshCatalogPrice(
    userId: string,
    sub: SubscriptionRow,
  ): Promise<SubscriptionRow> {
    const unpaid =
      sub.status === 'TRIALING' ||
      sub.status === 'EXPIRED' ||
      (sub.status === 'CANCELED' && !this.repurchaseAt(sub));
    if (!unpaid) return sub;
    const spec = PLAN_CATALOG[sub.plan];
    const coupon = (await this.coupons?.current(userId)) ?? null;
    const listCharge = sub.plan === 'MONTHLY' ? spec.monthlyCents : spec.priceCents;
    const storedListCharge = coupon ? coupon.listChargeCents : sub.priceCents;
    if (storedListCharge === listCharge) return sub;
    const snapshot = catalogSnapshot(sub.plan);
    await this.repo.patch(userId, sub.id, snapshot);
    await this.coupons?.repriceAfterPlanSwitch(userId);
    this.logger.info(
      { event: 'checkout_price_updated', userId, plan: sub.plan },
      'checkout_price_updated',
    );
    return (await this.repo.findByUserId(userId)) ?? { ...sub, ...snapshot };
  }

  private async switchPlan(
    userId: string,
    sub: SubscriptionRow,
    plan: SubscriptionPlan,
  ): Promise<SubscriptionRow> {
    const snapshot = catalogSnapshot(plan);
    await this.repo.patch(userId, sub.id, snapshot);
    this.logger.info(
      { event: 'checkout_plan_changed', userId, from: sub.plan, to: plan },
      'checkout_plan_changed',
    );
    return { ...sub, ...snapshot };
  }

  async personaSlotFor(userId: string): Promise<BiologicalSex | null> {
    return this.repo.findBiologicalSex(userId);
  }

  async getAccess(userId: string): Promise<AccessLevel> {
    const sub = await this.repo.findByUserId(userId);
    return resolveAccess(sub, this.config.payment.pastDueGraceDays);
  }

  async startTrial(userId: string, plan: SubscriptionPlan = 'MONTHLY'): Promise<SubscriptionRow> {
    const existing = await this.repo.findByUserId(userId);
    if (existing) return existing;
    const trialStartedAt = new Date();
    const created = await this.repo.insert({
      userId,
      plan,
      priceCents: PLAN_CATALOG[plan].priceCents,
      monthlyPriceCents: PLAN_CATALOG[plan].monthlyCents,
      totalPriceCents: PLAN_CATALOG[plan].priceCents,
      commitmentMonths: PLAN_CATALOG[plan].months,
      status: 'TRIALING',
      trialStartedAt,
      trialEndsAt: new Date(trialStartedAt.getTime() + TRIAL_DAYS * DAY_MS),
    });
    if (this.coupons) {
      await this.coupons.applyFromSignup(userId);
      return (await this.repo.findByUserId(userId)) ?? created;
    }
    return created;
  }

  async expireTrial(userId: string, now: Date = new Date()): Promise<{ status: string }> {
    const current = await this.repo.findByUserId(userId);
    if (!current) return { status: 'NO_SUBSCRIPTION' };
    if (current.status === 'EXPIRED') return { status: 'IDEMPOTENT' };
    if (current.status !== 'TRIALING') return { status: `SKIP_${current.status}` };
    if (!current.trialEndsAt || current.trialEndsAt.getTime() > now.getTime()) {
      return { status: 'TRIAL_NOT_ENDED' };
    }
    await this.repo.patch(
      userId,
      current.id,
      { status: 'EXPIRED' },
      { actor: 'SYSTEM', reason: 'TRIAL_ENDED' },
    );
    return { status: 'EXPIRED' };
  }

  getForUser(userId: string): Promise<SubscriptionRow | null> {
    return this.repo.findByUserId(userId);
  }

  async getView(userId: string): Promise<SubscriptionView | null> {
    const sub = await this.repo.findByUserId(userId);
    if (!sub) return null;
    return {
      plan: sub.plan,
      status: sub.status,
      access: resolveAccess(sub, this.config.payment.pastDueGraceDays),
      currentPeriodEnd: sub.currentPeriodEnd ? sub.currentPeriodEnd.toISOString() : null,
      paymentMethod:
        sub.paymentMethod === 'CARD' ||
        sub.paymentMethod === 'PIX' ||
        sub.paymentMethod === 'PIX_AUTOMATIC'
          ? sub.paymentMethod
          : null,
      refundEligibleUntil: refundEligibleUntil(sub)?.toISOString() ?? null,
      canRepurchaseAt: this.repurchaseAt(sub)?.toISOString() ?? null,
    };
  }

  private repurchaseAt(sub: SubscriptionRow): Date | null {
    return sub.status === 'CANCELED' &&
      resolveAccess(sub, this.config.payment.pastDueGraceDays) === 'FULL' &&
      sub.currentPeriodEnd
      ? sub.currentPeriodEnd
      : null;
  }
  async applyGatewayEvent(event: GatewayEvent): Promise<{ status: string; userId?: string }> {
    const current = event.userId
      ? await this.repo.findByUserId(event.userId)
      : await this.repo.findForGatewayEvent(event);
    if (!current) {
      this.logger.warn({ event: event.type }, 'evento sem assinatura — ignorado');
      return { status: 'NO_SUBSCRIPTION' };
    }

    if (
      event.type === 'PAYMENT_FAILED' &&
      event.occurredAt &&
      new Date(event.occurredAt).getTime() < current.updatedAt.getTime()
    ) {
      this.logger.warn(
        { userId: current.userId, event: event.type },
        'evento de falha anterior ao estado vigente — acesso preservado',
      );
      return { status: 'STALE_EVENT', userId: current.userId };
    }

    const negative = event.type !== 'CHECKOUT_CONFIRMED' && event.type !== 'AUTHORIZATION_ACTIVE';
    if (negative && !referencesContract(event, current)) {
      this.logger.warn(
        { userId: current.userId, event: event.type },
        'evento de contrato substituído — acesso preservado',
      );
      return { status: 'STALE_CONTRACT', userId: current.userId };
    }

    if (event.type === 'REFUNDED' && current.cancelReason === 'ARREPENDIMENTO_ESTORNO_PENDENTE') {
      await this.repo.patch(current.userId, current.id, { cancelReason: 'ARREPENDIMENTO' });
      this.logger.info(
        { event: 'refund_manual_confirmed', userId: current.userId },
        'estorno manual confirmado pelo Asaas',
      );
      return { status: 'IDEMPOTENT', userId: current.userId };
    }

    if (event.type === 'PAYMENT_FAILED' && current.status === 'PENDING_PAYMENT') {
      this.logger.info(
        { userId: current.userId, event: event.type },
        'primeira cobrança não liquidada — segue pendente, sem carência',
      );
      return { status: 'PENDING_PAYMENT', userId: current.userId };
    }

    if (
      event.type === 'CHECKOUT_CONFIRMED' &&
      event.plan !== undefined &&
      event.plan !== current.plan
    ) {
      this.logger.warn(
        { userId: event.userId, expectedPlan: current.plan, receivedPlan: event.plan },
        'checkout confirmado com plano divergente — ignorado',
      );
      return { status: 'PLAN_MISMATCH', userId: current.userId };
    }

    if (
      event.type === 'CHECKOUT_CONFIRMED' &&
      current.status === 'ACTIVE' &&
      isRecurringContract(current) &&
      referencesContract(event, current)
    ) {
      const paidThrough = paidThroughFor(current, event.dueDate);
      if (current.currentPeriodEnd && paidThrough <= current.currentPeriodEnd) {
        return { status: 'IDEMPOTENT', userId: current.userId };
      }
      await this.repo.patch(
        current.userId,
        current.id,
        {
          status: 'ACTIVE',
          currentPeriodStart: event.dueDate ? new Date(event.dueDate) : new Date(),
          currentPeriodEnd: paidThrough,
          externalPaymentId: event.externalPaymentId,
        },
        { actor: 'SYSTEM', reason: event.type },
      );
      this.logger.info({ userId: current.userId, event: event.type }, 'período renovado');
      return { status: 'RENEWED', userId: current.userId };
    }

    const target = nextStatusForEvent(event.type);

    if (
      event.type === 'CHECKOUT_CONFIRMED' &&
      current.status === 'ACTIVE' &&
      current.externalSubscriptionId === event.externalSubscriptionId
    ) {
      return { status: 'IDEMPOTENT', userId: current.userId };
    }
    if (current.status === target && event.type !== 'CHECKOUT_CONFIRMED') {
      return { status: 'IDEMPOTENT', userId: current.userId };
    }

    if (!canTransition(current.status, target)) {
      throw new InvalidTransitionError(current.status, target);
    }

    const userId = current.userId;
    const resolvedEvent = { ...event, userId };
    await this.repo.patch(userId, current.id, this.patchFor(resolvedEvent, target, current), {
      actor: 'SYSTEM',
      reason: event.type,
    });
    this.logger.info(
      { userId, from: current.status, to: target, event: event.type },
      'transição de assinatura aplicada',
    );
    return { status: target, userId };
  }

  async recordWinbackReason(userId: string, reason: string): Promise<{ status: string }> {
    const sub = await this.repo.findByUserId(userId);
    if (!sub) return { status: 'NO_SUBSCRIPTION' };
    await this.repo.patch(userId, sub.id, { cancelReason: reason });
    this.logger.info({ event: 'winback_responded', userId }, 'winback_responded');
    return { status: 'RECORDED' };
  }

  async cancel(
    userId: string,
    reason?: string,
    feedback?: CancellationFeedback,
  ): Promise<{ status: string }> {
    const current = await this.repo.findByUserId(userId);
    if (!current) return { status: 'NO_SUBSCRIPTION' };
    if (current.status === 'CANCELED') return { status: 'CANCELED' };
    if (!canTransition(current.status, 'CANCELED')) {
      throw new InvalidTransitionError(current.status, 'CANCELED');
    }
    if (mayStillCharge(current) && contractIdsOf(current).length > 0) {
      await this.gateway.cancelContract(contractRefsOf(current));
    }
    await this.repo.patch(
      userId,
      current.id,
      {
        status: 'CANCELED',
        canceledAt: new Date(),
        cancelReason: feedback?.reason ?? reason ?? null,
      },
      { actor: 'USER', reason: feedback?.reason ?? reason ?? null },
    );
    if (feedback) {
      await this.repo
        .recordCancellationFeedback(userId, current.id, feedback)
        .catch((error: unknown) =>
          this.logger.error(
            { event: 'cancellation_feedback_failed', userId, err: String(error) },
            'motivo do cancelamento não gravado',
          ),
        );
    }
    this.logger.info(
      { event: 'subscription_cancelled', userId, reason: feedback?.reason ?? null },
      'subscription_cancelled',
    );
    return { status: 'CANCELED' };
  }

  async requestRefund(userId: string, now: Date = new Date()): Promise<RefundResult | null> {
    const current = await this.repo.findByUserId(userId);
    if (!current) return null;
    if (!refundEligibleUntil(current, now)) {
      throw new ConflictException('prazo de arrependimento encerrado ou sem pagamento a estornar');
    }
    if (current.status !== 'CANCELED' && mayStillCharge(current) && contractIdsOf(current).length) {
      await this.gateway.cancelContract(contractRefsOf(current));
    }
    let outcome: RefundResult['status'] = 'REFUNDED';
    try {
      await this.gateway.refundContract(
        { installmentId: current.externalInstallmentId, paymentId: current.externalPaymentId },
        'Arrependimento do consumidor (CDC art. 49)',
      );
    } catch (error) {
      outcome = 'PENDING_MANUAL';
      this.logger.error(
        {
          event: 'refund_manual_required',
          userId,
          subscriptionId: current.id,
          err: error instanceof Error ? error.message : String(error),
        },
        'estorno por arrependimento recusado pelo gateway — tratar manualmente',
      );
    }
    await this.repo.patch(
      userId,
      current.id,
      {
        status: 'CANCELED',
        canceledAt: current.canceledAt ?? now,
        cancelReason: outcome === 'REFUNDED' ? 'ARREPENDIMENTO' : 'ARREPENDIMENTO_ESTORNO_PENDENTE',
        currentPeriodEnd: now,
      },
      { actor: 'USER', reason: 'ARREPENDIMENTO' },
    );
    this.logger.info({ event: 'subscription_refund_requested', userId, outcome }, 'arrependimento');
    return { status: outcome };
  }

  async issueCheckoutLink(userId: string): Promise<string | null> {
    const sub = await this.repo.findByUserId(userId);
    if (!sub) return null;
    return this.createShortCheckoutLink(userId);
  }

  async expirePeriod(userId: string, now: Date = new Date()): Promise<{ status: string }> {
    const current = await this.repo.findByUserId(userId);
    if (!current) return { status: 'NO_SUBSCRIPTION' };
    if (current.status !== 'ACTIVE') return { status: `SKIP_${current.status}` };
    if (!current.currentPeriodEnd) return { status: 'NO_PERIOD' };
    const margin = isRecurringContract(current) ? this.config.payment.pastDueGraceDays * DAY_MS : 0;
    if (current.currentPeriodEnd.getTime() + margin > now.getTime()) {
      return { status: 'PERIOD_NOT_ENDED' };
    }
    await this.repo.patch(
      userId,
      current.id,
      { status: 'EXPIRED' },
      { actor: 'SYSTEM', reason: 'PERIOD_ENDED' },
    );
    this.logger.info({ event: 'subscription_period_expired', userId }, 'período pago encerrado');
    return { status: 'EXPIRED' };
  }

  private async supersede(sub: SubscriptionRow, paymentAttempt: number): Promise<void> {
    await this.repo.patch(sub.userId, sub.id, {
      externalSubscriptionId: null,
      externalPaymentId: null,
      externalInstallmentId: null,
      externalAuthorizationId: null,
      externalCheckoutSessionId: null,
      checkoutUrl: null,
      paymentAttempt,
    });
    if (!mayStillCharge(sub)) return;
    try {
      await this.gateway.cancelContract(contractRefsOf(sub));
    } catch (error) {
      if (sub.status === 'EXPIRED' || sub.status === 'CANCELED') {
        this.logger.warn(
          { userId: sub.userId, err: error instanceof Error ? error.message : String(error) },
          'cancelamento do contrato expirado falhou — seguindo com a nova compra',
        );
        return;
      }
      await this.repo.patch(sub.userId, sub.id, {
        externalSubscriptionId: sub.externalSubscriptionId,
        externalPaymentId: sub.externalPaymentId,
        externalInstallmentId: sub.externalInstallmentId,
        externalAuthorizationId: sub.externalAuthorizationId,
        externalCheckoutSessionId: sub.externalCheckoutSessionId,
        checkoutUrl: sub.checkoutUrl,
        paymentAttempt: sub.paymentAttempt,
      });
      throw error;
    }
  }

  async pause(userId: string): Promise<{ status: string }> {
    const current = await this.repo.findByUserId(userId);
    if (!current) return { status: 'NO_SUBSCRIPTION' };
    if (!canTransition(current.status, 'PAUSED')) {
      throw new InvalidTransitionError(current.status, 'PAUSED');
    }
    if (
      this.gateway.name !== 'MOCK' &&
      (current.externalSubscriptionId ||
        current.externalPaymentId ||
        current.externalInstallmentId ||
        current.externalAuthorizationId)
    ) {
      throw new ConflictException(
        'pausa indisponível para este contrato; use o cancelamento para impedir novas cobranças',
      );
    }
    await this.repo.patch(userId, current.id, { status: 'PAUSED' }, { actor: 'USER' });
    this.logger.info({ event: 'subscription_paused', userId }, 'subscription_paused');
    return { status: 'PAUSED' };
  }

  async resume(userId: string): Promise<{ status: string }> {
    const current = await this.repo.findByUserId(userId);
    if (!current) return { status: 'NO_SUBSCRIPTION' };
    if (!canTransition(current.status, 'ACTIVE')) {
      throw new InvalidTransitionError(current.status, 'ACTIVE');
    }
    await this.repo.patch(userId, current.id, { status: 'ACTIVE' }, { actor: 'USER' });
    this.logger.info({ event: 'subscription_resumed', userId }, 'subscription_resumed');
    return { status: 'ACTIVE' };
  }

  private patchFor(
    event: GatewayEvent & { userId: string },
    target: SubscriptionStatus,
    current: SubscriptionRow,
  ): Partial<SubscriptionRow> {
    if (event.type === 'CHECKOUT_CONFIRMED' || event.type === 'AUTHORIZATION_ACTIVE') {
      const plan = event.plan ?? current.plan;
      const catalog = PLAN_CATALOG[plan];
      const now = new Date();
      const keepsPeriod =
        !isRecurringContract(current) &&
        current.currentPeriodEnd !== null &&
        referencesContract(event, current);
      return {
        status: 'ACTIVE',
        plan,
        priceCents: current.priceCents,
        monthlyPriceCents: current.monthlyPriceCents ?? catalog.monthlyCents,
        totalPriceCents: current.totalPriceCents ?? current.priceCents,
        commitmentMonths: current.commitmentMonths ?? catalog.months,
        externalSubscriptionId: event.externalSubscriptionId,
        externalCustomerId: event.externalCustomerId ?? current.externalCustomerId,
        externalPaymentId: event.externalPaymentId,
        externalInstallmentId: event.externalInstallmentId,
        externalAuthorizationId: event.externalAuthorizationId,
        externalCheckoutSessionId: event.externalCheckoutSessionId,
        checkoutUrl: null,
        externalPriceId: event.externalPriceId,
        termsVersion: event.termsVersion,
        termsAcceptedAt: event.termsVersion ? now : undefined,
        paymentProvider: this.gateway.name === 'MOCK' ? null : this.gateway.name,
        ...(current.status === 'PAST_DUE' || current.status === 'PAUSED'
          ? {}
          : { activatedAt: now }),
        ...(keepsPeriod
          ? {}
          : {
              currentPeriodStart: now,
              currentPeriodEnd: paidThroughFor({ ...current, plan }, event.dueDate, now),
            }),
      };
    }
    if (target === 'CANCELED') {
      const now = new Date();
      return {
        status: 'CANCELED',
        canceledAt: now,
        cancelReason: event.type === 'REFUNDED' ? 'refund' : null,
        ...(event.type === 'REFUNDED' ? { currentPeriodEnd: now } : {}),
      };
    }
    return { status: target };
  }
}

function mayStillCharge(sub: SubscriptionRow): boolean {
  return sub.status === 'PENDING_PAYMENT' || sub.paymentMethod === null || isRecurringContract(sub);
}

function contractRefsOf(sub: SubscriptionRow): ExternalContractRefs {
  switch (sub.paymentMethod) {
    case 'PIX_AUTOMATIC':
      return { authorizationId: sub.externalAuthorizationId };
    case 'PIX':
      return { paymentId: sub.externalPaymentId };
    case 'CARD':
      if (sub.status === 'PENDING_PAYMENT' && sub.externalCheckoutSessionId) {
        return { checkoutSessionId: sub.externalCheckoutSessionId };
      }
      return sub.plan === 'MONTHLY'
        ? { subscriptionId: sub.externalSubscriptionId }
        : { installmentId: sub.externalInstallmentId };
    default:
      return {
        subscriptionId: sub.externalSubscriptionId,
        paymentId: sub.externalPaymentId,
        installmentId: sub.externalInstallmentId,
        authorizationId: sub.externalAuthorizationId,
        checkoutSessionId: sub.externalCheckoutSessionId,
      };
  }
}

function hostedUrlOf(sub: Pick<SubscriptionRow, 'checkoutUrl'>): string | undefined {
  if (!sub.checkoutUrl) return undefined;
  try {
    const url = new URL(sub.checkoutUrl);
    const official = url.hostname === 'asaas.com' || url.hostname.endsWith('.asaas.com');
    return url.protocol === 'https:' && official ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function parseOptionalDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}
