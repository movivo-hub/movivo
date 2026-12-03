import {
  connectorConsentInfoSchema,
  connectorConsentResponseSchema,
  connectorInfoResponseSchema,
  ideaChatActionResponseSchema,
  ideaChatDetailResponseSchema,
  ideaChatListResponseSchema,
} from '@movivo/shared';

import { call } from './marketing-api';

const BASE = 'marketing/social/assistant/chats';

export function listIdeaChats(archived: boolean, signal?: AbortSignal) {
  return call(
    'GET',
    `${BASE}${archived ? '?archived=true' : ''}`,
    ideaChatListResponseSchema,
    undefined,
    signal,
  );
}

export function getIdeaChat(id: string, signal?: AbortSignal) {
  return call('GET', `${BASE}/${id}`, ideaChatDetailResponseSchema, undefined, signal);
}

export function createIdeaChat() {
  return call('POST', BASE, ideaChatDetailResponseSchema, {});
}

export function sendIdeaMessage(id: string, content: string) {
  return call('POST', `${BASE}/${id}/messages`, ideaChatDetailResponseSchema, { content });
}

export function updateIdeaChat(id: string, input: { title?: string; archived?: boolean }) {
  return call('PUT', `${BASE}/${id}`, ideaChatDetailResponseSchema, input);
}

export function deleteIdeaChat(id: string) {
  return call('POST', `${BASE}/${id}/delete`, ideaChatActionResponseSchema, {});
}

export function saveChatIdea(
  id: string,
  messageId: string,
  index: number,
  status: 'IDEA' | 'DRAFT',
) {
  return call('POST', `${BASE}/${id}/ideas/save`, ideaChatActionResponseSchema, {
    messageId,
    index,
    status,
  });
}

export function getConnectorInfo(signal?: AbortSignal) {
  return call('GET', 'connector', connectorInfoResponseSchema, undefined, signal);
}

export function revokeConnector(id: string) {
  return call('POST', `connector/grants/${id}/revoke`, ideaChatActionResponseSchema, {});
}

export function getConsentRequest(request: string, signal?: AbortSignal) {
  return call(
    'GET',
    `connector/requests/${encodeURIComponent(request)}`,
    connectorConsentInfoSchema,
    undefined,
    signal,
  );
}

export function decideConsent(request: string, approve: boolean) {
  return call('POST', 'connector/consent', connectorConsentResponseSchema, { request, approve });
}
