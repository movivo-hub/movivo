import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';

import {
  type GatewayEvent,
  type GatewayEventType,
  type GatewaySubscription,
  type PaymentGateway,
  type PaymentStartResult,
  type StartPaymentInput,
} from './payment-gateway.types';

export const MOCK_WEBHOOK_SECRET = 'mock-webhook-secret-dev';
const TOLERANCE_SECONDS = 300;

function mockSignature(timestamp: string, rawBody: Buffer): string {
  return createHmac('sha256', MOCK_WEBHOOK_SECRET)
    .update(Buffer.concat([Buffer.from(`${timestamp}.`, 'utf8'), rawBody]))
    .digest('hex');
}

export class MockGateway implements PaymentGateway {
  readonly name = 'MOCK' as const;

  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext('MockGateway');
    this.logger.warn('gateway de pagamento em modo MOCK — nenhuma cobrança real (dev/CI)');
  }

  hasCredentials(): boolean {
    return true;
  }

  startPayment(input: StartPaymentInput): Promise<PaymentStartResult> {
    const id = randomUUID();
    this.logger.info(
      { userId: input.userId, plan: input.plan, method: input.method },
      'pagamento MOCK iniciado',
    );
    return Promise.resolve({
      status: 'PENDING',
      externalCustomerId: `mock_cus_${input.userId}`,
      externalSubscriptionId: `mock_sub_${id}`,
      ...(input.method === 'PIX' || input.method === 'PIX_AUTOMATIC'
        ? {
            qrCode: {
              encodedImage: 'mock-base64',
              payload: `mock-pix-${id}`,
              expirationDate: new Date(Date.now() + 3_600_000).toISOString(),
            },
          }
        : {}),
    });
  }

  parseWebhookEvent(
    rawBody: Buffer,
    signature: string | undefined,
    timestamp: string | undefined,
  ): GatewayEvent | null {
    if (!signature || !timestamp) return null;
    const ts = Number(timestamp);
    if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > TOLERANCE_SECONDS) {
      return null;
    }
    const expected = Buffer.from(mockSignature(timestamp, rawBody), 'hex');
    let provided: Buffer;
    try {
      provided = Buffer.from(signature, 'hex');
    } catch {
      return null;
    }
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
    try {
      return JSON.parse(rawBody.toString('utf8')) as GatewayEvent;
    } catch {
      return null;
    }
  }

  sign(rawBody: Buffer, timestamp: string): string {
    return mockSignature(timestamp, rawBody);
  }

  cancelContract(refs: import('./payment-gateway.types').ExternalContractRefs): Promise<void> {
    this.logger.info({ refs }, 'cancelamento MOCK');
    return Promise.resolve();
  }

  refundContract(
    refs: import('./payment-gateway.types').ExternalContractRefs,
    reason: string,
  ): Promise<void> {
    this.logger.info({ refs, reason }, 'estorno MOCK');
    return Promise.resolve();
  }

  updateRecurringValue(externalSubscriptionId: string, valueCents: number): Promise<void> {
    this.logger.info(
      { event: 'mock_recurring_value_updated', externalSubscriptionId, valueCents },
      'mock_recurring_value_updated',
    );
    return Promise.resolve();
  }

  getSubscription(externalSubscriptionId: string): Promise<GatewaySubscription | null> {
    return Promise.resolve({ externalSubscriptionId, status: 'active' });
  }

  emit(
    type: GatewayEventType,
    params: {
      userId: string;
      externalSubscriptionId?: string;
      plan?: GatewayEvent['plan'];
      priceCents?: number;
      amountCents?: number;
      feeCents?: number;
      occurredAt?: string;
    },
  ): GatewayEvent {
    return {
      type,
      eventId: `mock_evt_${randomUUID()}`,
      externalSubscriptionId: params.externalSubscriptionId ?? `mock_sub_${randomUUID()}`,
      userId: params.userId,
      plan: params.plan,
      priceCents: params.priceCents,
      amountCents: params.amountCents,
      feeCents: params.feeCents,
      occurredAt: params.occurredAt,
    };
  }
}
