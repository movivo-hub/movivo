import {
  aiQualityResponseSchema,
  auditOverviewResponseSchema,
  behaviorFlagsResponseSchema,
  type BehaviorFlagsUpdate,
  cicdActionResponseSchema,
  cicdResponseSchema,
  controlCenterIntegrationResponseSchema,
  controlCenterScriptTargetsResponseSchema,
  secretActionResponseSchema,
  staffActionResponseSchema,
  staffListResponseSchema,
  type StaffInviteInput,
  type StaffRole,
  systemActionResponseSchema,
  systemOpsResponseSchema,
  systemSecretsResponseSchema,
  type SecretWriteInput,
  privacyOverviewResponseSchema,
  type MarketingPeriodDays,
} from '@movivo/shared';

import { call } from './marketing-api';

export function getSystemOps(signal?: AbortSignal) {
  return call('GET', 'system/ops', systemOpsResponseSchema, undefined, signal);
}

const job = (queue: string, id: string, action: 'retry' | 'remove') =>
  `system/ops/queues/${queue}/jobs/${encodeURIComponent(id)}/${action}`;

export function retryFailedJob(queue: string, id: string) {
  return call('POST', job(queue, id, 'retry'), systemActionResponseSchema, {});
}

export function removeFailedJob(queue: string, id: string) {
  return call('POST', job(queue, id, 'remove'), systemActionResponseSchema, {});
}

export function retryAllFailed(queue: string) {
  return call('POST', `system/ops/queues/${queue}/retry-failed`, systemActionResponseSchema, {});
}

export function setQueuePaused(queue: string, paused: boolean) {
  return call(
    'POST',
    `system/ops/queues/${queue}/${paused ? 'pause' : 'resume'}`,
    systemActionResponseSchema,
    {},
  );
}

export function getSystemSecrets(signal?: AbortSignal) {
  return call('GET', 'system/secrets', systemSecretsResponseSchema, undefined, signal);
}

export function getBehaviorFlags(signal?: AbortSignal) {
  return call('GET', 'system/behavior-flags', behaviorFlagsResponseSchema, undefined, signal);
}

export function setBehaviorFlags(update: BehaviorFlagsUpdate) {
  return call('PUT', 'system/behavior-flags', behaviorFlagsResponseSchema, update);
}

export function getAiQuality(days: MarketingPeriodDays, signal?: AbortSignal) {
  return call('GET', `system/ai-quality?days=${days}`, aiQualityResponseSchema, undefined, signal);
}

export function testSecret(key: string) {
  return call('POST', `system/secrets/${key}/test`, secretActionResponseSchema, {});
}

export function setSecret(key: string, input: SecretWriteInput) {
  return call('PUT', `system/secrets/${key}`, secretActionResponseSchema, input);
}

export function getCicd(signal?: AbortSignal) {
  return call('GET', 'system/cicd', cicdResponseSchema, undefined, signal);
}

export function rerunWorkflow(id: number, failedOnly: boolean) {
  return call(
    'POST',
    `system/cicd/runs/${id}/${failedOnly ? 'rerun-failed' : 'rerun'}`,
    cicdActionResponseSchema,
    {},
  );
}

export function cancelWorkflow(id: number) {
  return call('POST', `system/cicd/runs/${id}/cancel`, cicdActionResponseSchema, {});
}

export function dispatchDeploy(ref = 'main') {
  return call('POST', 'system/cicd/dispatch', cicdActionResponseSchema, {
    workflow: 'deploy.yml',
    ref,
  });
}

export function getStaff(signal?: AbortSignal) {
  return call('GET', 'staff', staffListResponseSchema, undefined, signal);
}

export function inviteStaff(input: StaffInviteInput) {
  return call('POST', 'staff/invite', staffActionResponseSchema, input);
}

export type StaffAction =
  'resend-invite' | 'deactivate' | 'activate' | 'reset-mfa' | 'revoke-sessions';

export function staffAction(id: string, action: StaffAction) {
  return call('POST', `staff/${id}/${action}`, staffActionResponseSchema, {});
}

export function changeStaffRole(id: string, role: StaffRole) {
  return call('PUT', `staff/${id}/role`, staffActionResponseSchema, { role });
}

export function getAuditOverview(signal?: AbortSignal) {
  return call('GET', 'audit/overview', auditOverviewResponseSchema, undefined, signal);
}

export function getPrivacyOverview(signal?: AbortSignal) {
  return call('GET', 'compliance/overview', privacyOverviewResponseSchema, undefined, signal);
}

export function logoutWhatsapp() {
  return call('POST', 'integration/whatsapp/logout', controlCenterIntegrationResponseSchema, {});
}

export function searchScriptTargets(query: string, signal?: AbortSignal) {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  const suffix = params.size ? `?${params.toString()}` : '';
  return call(
    'GET',
    `scripts/targets${suffix}`,
    controlCenterScriptTargetsResponseSchema,
    undefined,
    signal,
  );
}
