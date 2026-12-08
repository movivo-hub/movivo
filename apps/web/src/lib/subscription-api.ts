import type {
  CancelSubscriptionBody,
  CheckoutLinkResult,
  CheckoutPaymentResult,
  CheckoutSummary,
  CreateCheckoutBody,
  RefundResult,
  SubscriptionPlanId,
} from '@movivo/shared';

import { publicEnv } from './env';

const BASE = publicEnv.apiUrl;

export function formatBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}

export type ManageAction = 'cancel' | 'pause' | 'resume';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, { ...init, cache: 'no-store' });
  if (!response.ok) throw new Error(`request_failed_${response.status}`);
  return (await response.json()) as T;
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function getCheckoutSummary(token: string): Promise<CheckoutSummary> {
  return request<CheckoutSummary>(`/subscription/checkout/${encodeURIComponent(token)}`);
}

export function startCheckoutPayment(
  token: string,
  body: CreateCheckoutBody,
): Promise<CheckoutPaymentResult> {
  return post<CheckoutPaymentResult>(
    `/subscription/checkout/${encodeURIComponent(token)}/payment`,
    body,
  );
}

export function manageSubscription(
  token: string,
  action: ManageAction,
  body?: CancelSubscriptionBody,
): Promise<{ status: string }> {
  return post<{ status: string }>(`/subscription/${encodeURIComponent(token)}/${action}`, body);
}

export function requestRefund(token: string): Promise<RefundResult> {
  return post<RefundResult>(`/subscription/${encodeURIComponent(token)}/refund`);
}

export function getCheckoutLink(token: string): Promise<CheckoutLinkResult> {
  return post<CheckoutLinkResult>(`/subscription/${encodeURIComponent(token)}/checkout-link`);
}

export function requestAccessLink(phone: string): Promise<{ accepted: true }> {
  return post<{ accepted: true }>('/subscription/access-link', { phone });
}

export function renewExpiredLink(code: string): Promise<{ accepted: true }> {
  return post<{ accepted: true }>('/subscription/link-renewal', { code });
}

async function postWithMessage<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const value = (await response.json().catch(() => null)) as { message?: unknown } | null;
  if (!response.ok) {
    const message =
      typeof value?.message === 'string' && value.message.length < 200
        ? value.message
        : 'Não foi possível aplicar o cupom agora.';
    throw new Error(message);
  }
  return value as T;
}

export function applyCheckoutCoupon(
  token: string,
  code: string,
  plan?: SubscriptionPlanId,
): Promise<CheckoutSummary> {
  return postWithMessage<CheckoutSummary>(
    `/subscription/checkout/${encodeURIComponent(token)}/coupon`,
    plan ? { code, plan } : { code },
  );
}

export function selectCheckoutPlan(
  token: string,
  plan: SubscriptionPlanId,
): Promise<CheckoutSummary> {
  return postWithMessage<CheckoutSummary>(
    `/subscription/checkout/${encodeURIComponent(token)}/plan`,
    { plan },
  );
}

export function removeCheckoutCoupon(token: string): Promise<CheckoutSummary> {
  return postWithMessage<CheckoutSummary>(
    `/subscription/checkout/${encodeURIComponent(token)}/coupon/remove`,
  );
}
