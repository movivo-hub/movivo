import {
  socialAiSuggestResponseSchema,
  socialCalendarResponseSchema,
  socialWriteResponseSchema,
  type BrandProfileInput,
  type SocialAiSuggestInput,
  type SocialMetricInput,
  type SocialPostInput,
  type SocialPostStatusInput,
} from '@movivo/shared';

import { ControlCenterApiError } from './control-center-api';
import { call } from './marketing-api';

export function getSocialCalendar(signal?: AbortSignal) {
  return call('GET', 'marketing/social', socialCalendarResponseSchema, undefined, signal);
}

export function createSocialPost(input: SocialPostInput) {
  return call('POST', 'marketing/social/posts', socialWriteResponseSchema, input);
}

export function updateSocialPost(id: string, input: SocialPostInput) {
  return call('PUT', `marketing/social/posts/${id}`, socialWriteResponseSchema, input);
}

export function setSocialPostStatus(id: string, input: SocialPostStatusInput) {
  return call('POST', `marketing/social/posts/${id}/status`, socialWriteResponseSchema, input);
}

export function deleteSocialPost(id: string) {
  return call('POST', `marketing/social/posts/${id}/delete`, socialWriteResponseSchema, {});
}

export function updateBrandProfile(network: string, input: BrandProfileInput) {
  return call('PUT', `marketing/social/profiles/${network}`, socialWriteResponseSchema, input);
}

export function createSocialNetwork(input: BrandProfileInput) {
  return call('POST', 'marketing/social/profiles', socialWriteResponseSchema, input);
}

export function archiveSocialNetwork(network: string) {
  return call(
    'POST',
    `marketing/social/profiles/${network}/archive`,
    socialWriteResponseSchema,
    {},
  );
}

export function saveSocialMetric(input: SocialMetricInput) {
  return call('POST', 'marketing/social/metrics', socialWriteResponseSchema, input);
}

export function deleteSocialMedia(id: string) {
  return call('POST', `marketing/social/media/${id}/delete`, socialWriteResponseSchema, {});
}

export function suggestSocial(input: SocialAiSuggestInput) {
  return call('POST', 'marketing/social/ai/suggest', socialAiSuggestResponseSchema, input);
}

export function socialMediaUrl(id: string): string {
  return `/api/dashboard/control/marketing/social/media/${id}/file`;
}

export async function uploadSocialMedia(form: FormData) {
  const response = await fetch('/api/dashboard/control/marketing/social/media', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    body: form,
  });
  const value = (await response.json().catch(() => null)) as { message?: unknown } | null;
  if (!response.ok) {
    const message =
      typeof value?.message === 'string' && value.message.length < 300
        ? value.message
        : response.status === 413
          ? 'O arquivo passa de 25 MB.'
          : 'Não foi possível guardar a mídia.';
    throw new ControlCenterApiError(response.status, message);
  }
  return socialWriteResponseSchema.parse(value);
}
