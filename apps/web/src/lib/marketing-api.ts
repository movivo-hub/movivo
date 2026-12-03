import {
  adSpendLedgerResponseSchema,
  couponsResponseSchema,
  type CouponsResponse,
  adSpendWriteResponseSchema,
  influencerArchiveResponseSchema,
  influencerDetailResponseSchema,
  influencersResponseSchema,
  type ContractInput,
  type CouponInput,
  type CreateAdSpendInput,
  type InfluencerDetailResponse,
  type InfluencerEmailInput,
  type InfluencerInput,
  type InfluencersResponse,
  type MarkPayoutPaidInput,
  type PayoutInput,
} from '@movivo/shared';
import { ControlCenterApiError } from './control-center-api';

interface Parser<T> {
  parse: (value: unknown) => T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function call<T>(
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  schema: Parser<T>,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/dashboard/control/${path}`, {
    method,
    credentials: 'same-origin',
    headers:
      body === undefined
        ? { Accept: 'application/json' }
        : { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const value = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const message =
      isRecord(value) && typeof value.message === 'string' && value.message.length < 300
        ? value.message
        : response.status === 403
          ? 'Seu acesso permite ver, mas não alterar estes dados.'
          : 'Não foi possível concluir a ação.';
    const code = isRecord(value) && typeof value.code === 'string' ? value.code : undefined;
    throw new ControlCenterApiError(response.status, message, code);
  }
  try {
    return schema.parse(value);
  } catch {
    throw new ControlCenterApiError(502, 'O servidor devolveu dados fora do formato esperado.');
  }
}

const adSpendLedgerSchema = adSpendLedgerResponseSchema;
const adSpendWriteSchema = adSpendWriteResponseSchema;

export function getAdSpendLedger(signal?: AbortSignal) {
  return call('GET', 'marketing/ad-spend', adSpendLedgerSchema, undefined, signal);
}

export function createAdSpend(input: CreateAdSpendInput) {
  return call('POST', 'marketing/ad-spend', adSpendWriteSchema, input);
}

export function reverseAdSpend(id: string, reason: string) {
  return call('POST', `marketing/ad-spend/${encodeURIComponent(id)}/reverse`, adSpendWriteSchema, {
    reason,
  });
}

export function getInfluencers(signal?: AbortSignal): Promise<InfluencersResponse> {
  return call('GET', 'marketing/influencers', influencersResponseSchema, undefined, signal);
}

export function getInfluencer(id: string, signal?: AbortSignal): Promise<InfluencerDetailResponse> {
  return call(
    'GET',
    `marketing/influencers/${encodeURIComponent(id)}`,
    influencerDetailResponseSchema,
    undefined,
    signal,
  );
}

export function createInfluencer(input: InfluencerInput) {
  return call('POST', 'marketing/influencers', influencerDetailResponseSchema, input);
}

export function updateInfluencer(id: string, input: InfluencerInput) {
  return call('PUT', `marketing/influencers/${id}`, influencerDetailResponseSchema, input);
}

export function archiveInfluencer(id: string) {
  return call('POST', `marketing/influencers/${id}/archive`, influencerArchiveResponseSchema, {});
}

export function createCoupon(influencerId: string, input: CouponInput) {
  return call(
    'POST',
    `marketing/influencers/${influencerId}/coupons`,
    influencerDetailResponseSchema,
    input,
  );
}

export function updateCoupon(couponId: string, input: CouponInput) {
  return call(
    'PUT',
    `marketing/influencers/coupons/${couponId}`,
    influencerDetailResponseSchema,
    input,
  );
}

export function createContract(influencerId: string, input: ContractInput) {
  return call(
    'POST',
    `marketing/influencers/${influencerId}/contracts`,
    influencerDetailResponseSchema,
    input,
  );
}

export function updateContract(contractId: string, input: ContractInput) {
  return call(
    'PUT',
    `marketing/influencers/contracts/${contractId}`,
    influencerDetailResponseSchema,
    input,
  );
}

export function createPayout(influencerId: string, input: PayoutInput) {
  return call(
    'POST',
    `marketing/influencers/${influencerId}/payouts`,
    influencerDetailResponseSchema,
    input,
  );
}

export function payPayout(payoutId: string, input: MarkPayoutPaidInput) {
  return call(
    'POST',
    `marketing/influencers/payouts/${payoutId}/pay`,
    influencerDetailResponseSchema,
    input,
  );
}

export function sendInfluencerEmail(influencerId: string, input: InfluencerEmailInput) {
  return call(
    'POST',
    `marketing/influencers/${influencerId}/emails`,
    influencerDetailResponseSchema,
    input,
  );
}

export function getCoupons(signal?: AbortSignal): Promise<CouponsResponse> {
  return call('GET', 'marketing/coupons', couponsResponseSchema, undefined, signal);
}

export function createBrandCoupon(input: CouponInput): Promise<CouponsResponse> {
  return call('POST', 'marketing/coupons', couponsResponseSchema, input);
}

export function updateBrandCoupon(couponId: string, input: CouponInput): Promise<CouponsResponse> {
  return call('PUT', `marketing/coupons/${couponId}`, couponsResponseSchema, input);
}

export function setCouponActive(couponId: string, active: boolean): Promise<CouponsResponse> {
  return call(
    'POST',
    `marketing/coupons/${couponId}/${active ? 'activate' : 'deactivate'}`,
    couponsResponseSchema,
    {},
  );
}

export function deleteCoupon(couponId: string): Promise<CouponsResponse> {
  return call('POST', `marketing/coupons/${couponId}/delete`, couponsResponseSchema, {});
}
