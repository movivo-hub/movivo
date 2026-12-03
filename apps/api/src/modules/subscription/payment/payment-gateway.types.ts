import type { CheckoutPayer } from '@movivo/shared';
import type { SubscriptionPlan } from '../subscription-model';

export type GatewayName = 'MOCK' | 'ASAAS';

export type PaymentMethod = 'CARD' | 'PIX' | 'PIX_AUTOMATIC';

export interface StartPaymentInput {
  subscriptionId: string;
  userId: string;
  plan: SubscriptionPlan;
  monthlyCents: number;
  totalCents: number;
  months: number;
  method: PaymentMethod;
  payer?: CheckoutPayer;
  installments?: number;
  remoteIp: string;
  termsVersion: string;
  idempotencyKey?: string;
  returnUrl?: string;
}

export interface PaymentQrCode {
  encodedImage: string;
  payload: string;
  expirationDate: string;
}

export interface PaymentStartResult {
  status: 'PENDING' | 'CONFIRMED' | 'REFUSED' | 'EXPIRED';
  externalCustomerId?: string;
  externalSubscriptionId?: string;
  externalPaymentId?: string;
  externalInstallmentId?: string;
  externalAuthorizationId?: string;
  externalCheckoutSessionId?: string;
  qrCode?: PaymentQrCode;
  checkoutUrl?: string;
  nextBillingAt?: string;
}

export type GatewayEventType =
  | 'CHECKOUT_CONFIRMED'
  | 'AUTHORIZATION_ACTIVE'
  | 'PAYMENT_FAILED'
  | 'SUBSCRIPTION_CANCELED'
  | 'REFUNDED';

export interface GatewayEvent {
  type: GatewayEventType;
  eventId: string;
  externalSubscriptionId: string;
  externalPaymentId?: string;
  externalInstallmentId?: string;
  externalAuthorizationId?: string;
  externalCustomerId?: string;
  externalCheckoutSessionId?: string;
  externalPriceId?: string;
  termsVersion?: string;
  userId?: string;
  plan?: SubscriptionPlan;
  priceCents?: number;

  amountCents?: number;
  feeCents?: number;
  occurredAt?: string;
  dueDate?: string;
}

export interface IgnoredWebhookEvent {
  readonly ignored: true;
  readonly eventName: string;
}

export function isIgnoredWebhookEvent(
  value: GatewayEvent | IgnoredWebhookEvent,
): value is IgnoredWebhookEvent {
  return 'ignored' in value;
}

export interface GatewaySubscription {
  externalSubscriptionId: string;
  status: string;
}

export interface ExternalContractRefs {
  subscriptionId?: string | null;
  paymentId?: string | null;
  installmentId?: string | null;
  authorizationId?: string | null;
  checkoutSessionId?: string | null;
}

export interface PaymentGateway {
  readonly name: GatewayName;
  hasCredentials(): boolean;
  startPayment(input: StartPaymentInput): Promise<PaymentStartResult>;
  parseWebhookEvent(
    rawBody: Buffer,
    signature: string | undefined,
    timestamp: string | undefined,
  ): GatewayEvent | IgnoredWebhookEvent | null;
  cancelContract(refs: ExternalContractRefs): Promise<void>;
  refundContract(refs: ExternalContractRefs, reason: string): Promise<void>;
  getSubscription(externalSubscriptionId: string): Promise<GatewaySubscription | null>;
  updateRecurringValue(externalSubscriptionId: string, valueCents: number): Promise<void>;
}

export const PAYMENT_GATEWAY = Symbol('MOVIVO_PAYMENT_GATEWAY');

export class PaymentGatewayError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PaymentGatewayError';
  }
}
