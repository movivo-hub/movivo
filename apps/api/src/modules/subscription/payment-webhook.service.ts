import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { REDIS_CLIENT } from '../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../core/redis/redis-key.util';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import type { WhatsappOutboundJob } from '../jobs/whatsapp-outbound.contract';
import {
  type GatewayEvent,
  isIgnoredWebhookEvent,
  PAYMENT_GATEWAY,
  type PaymentGateway,
} from './payment/payment-gateway.types';
import type { PaymentReconciliationJob } from './payment-reconciliation.worker';
import { InvalidTransitionError } from './subscription-model';
import {
  dunningMessage,
  firstPaymentFailedMessage,
  paymentConfirmationMessage,
} from './subscription-messages';
import { SubscriptionService } from './subscription.service';

const EVENT_DEDUP_TTL_SECONDS = 7 * 24 * 3600;

export type WebhookVerdict = 'ACCEPTED' | 'REJECTED';

export interface PaymentWebhookInput {
  readonly rawBody: Buffer | undefined;
  readonly signature: string | undefined;
  readonly timestamp: string | undefined;
  readonly correlationId: string;
}

@Injectable()
export class PaymentWebhookService {
  constructor(
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    private readonly subscriptions: SubscriptionService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly queues: QueueManager,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PaymentWebhookService.name);
  }

  async ingest(input: PaymentWebhookInput): Promise<WebhookVerdict> {
    if (!input.rawBody) {
      return this.reject('missing_body', input.correlationId);
    }

    const event = this.gateway.parseWebhookEvent(input.rawBody, input.signature, input.timestamp);
    if (!event) {
      return this.reject('bad_signature', input.correlationId);
    }
    if (isIgnoredWebhookEvent(event)) {
      this.logger.info(
        {
          event: 'webhook_ignored',
          eventName: event.eventName,
          correlationId: input.correlationId,
        },
        'evento de pagamento sem efeito na MOVIVO — ignorado',
      );
      return 'ACCEPTED';
    }

    await this.enqueueReconciliation(event, input);

    const dedupKey = this.keys.global('pay-evt', this.hash(event.eventId));
    const fresh = await this.redis.set(dedupKey, '1', 'EX', EVENT_DEDUP_TTL_SECONDS, 'NX');
    if (fresh !== 'OK') {
      this.logger.info(
        { event: 'webhook_replay', type: event.type, correlationId: input.correlationId },
        'evento de pagamento repetido — ignorado',
      );
      return 'ACCEPTED';
    }

    try {
      const result = await this.subscriptions.applyGatewayEvent(event);
      const resolvedUserId = result.userId ?? event.userId;
      if (resolvedUserId) {
        await this.afterTransition(
          event.type,
          event.eventId,
          resolvedUserId,
          result.status,
          input.correlationId,
        );
      }
    } catch (error) {
      if (error instanceof InvalidTransitionError) {
        this.logger.warn(
          {
            event: 'webhook_invalid_transition',
            err: error.message,
            correlationId: input.correlationId,
          },
          'evento de pagamento em transição inválida — ignorado',
        );
        return 'ACCEPTED';
      }
      throw error;
    }
    return 'ACCEPTED';
  }

  private async enqueueReconciliation(
    event: GatewayEvent,
    input: PaymentWebhookInput,
  ): Promise<void> {
    const job: PaymentReconciliationJob = {
      gateway: this.gateway.name,
      event,
      rawPayload: parseJson(input.rawBody),
      correlationId: input.correlationId,
    };
    await this.queues.enqueue(QUEUE.paymentReconciliation, 'reconcile', job, {
      jobId: `${this.gateway.name}_${this.hash(event.eventId)}`,
    });
  }

  private async afterTransition(
    type: string,
    eventId: string,
    userId: string,
    status: string,
    correlationId: string,
  ): Promise<void> {
    if (status !== 'ACTIVE' && status !== 'RENEWED' && type === 'CHECKOUT_CONFIRMED') return;
    if (
      status === 'IDEMPOTENT' ||
      status === 'NO_SUBSCRIPTION' ||
      status === 'STALE_EVENT' ||
      status === 'STALE_CONTRACT'
    ) {
      return;
    }

    if (type === 'CHECKOUT_CONFIRMED' || type === 'AUTHORIZATION_ACTIVE') {
      this.logger.info(
        {
          event: status === 'RENEWED' ? 'subscription_renewed' : 'subscription_created',
          userId,
          correlationId,
        },
        status === 'RENEWED' ? 'assinatura renovada' : 'assinatura ativada',
      );
      await this.queues.enqueue(QUEUE.whatsappOutbound, 'payment-confirmed', {
        userId,
        type: 'CONVERSATION_MESSAGE',
        text: paymentConfirmationMessage(await this.subscriptions.createShortCancelLink(userId)),
        dedupeId: `payment_${this.hash(eventId).slice(0, 56)}`,
      } satisfies WhatsappOutboundJob);
    } else if (type === 'PAYMENT_FAILED') {
      this.logger.info({ event: 'payment_failed', userId, correlationId }, 'pagamento falhou');
      await this.enqueueDunning(userId, status === 'PENDING_PAYMENT');
    } else if (status === 'CANCELED') {
      this.logger.info(
        { event: 'subscription_cancelled', userId, correlationId },
        'assinatura cancelada',
      );
    }
  }

  private async enqueueDunning(userId: string, firstPayment: boolean): Promise<void> {
    const sub = await this.subscriptions.getForUser(userId);
    if (!sub) return;
    const checkoutUrl = await this.subscriptions.createCheckoutLink(userId);
    const job: WhatsappOutboundJob = {
      userId,
      type: 'CONVERSATION_MESSAGE',
      text: firstPayment ? firstPaymentFailedMessage(checkoutUrl) : dunningMessage(checkoutUrl),
      dedupeId: `dunning_${sub.id}_${Date.now()}`,
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'dunning', job);
  }

  private reject(reason: string, correlationId: string): WebhookVerdict {
    this.logger.warn(
      { event: 'webhook_rejected', reason, correlationId },
      'webhook de pagamento rejeitado (401, nada persistido)',
    );
    return 'REJECTED';
  }

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
}

function parseJson(rawBody: Buffer | undefined): unknown {
  if (!rawBody) return {};
  try {
    return JSON.parse(rawBody.toString('utf8'));
  } catch {
    return { unparsed: true };
  }
}
