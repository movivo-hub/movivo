import { z } from 'zod';

import type { SafetyScope, SafetySignalKind } from './coaching.schema';

export const councilSchema = z.enum(['CREF', 'CRN', 'CRM']);
export type Council = z.infer<typeof councilSchema>;

export const exceptionDomainSchema = z.enum(['TRAINING', 'NUTRITION', 'MEDICAL', 'GENERAL']);
export type ExceptionDomain = z.infer<typeof exceptionDomainSchema>;

export const COUNCIL_LABELS: Readonly<Record<Council, string>> = {
  CREF: 'Educação Física (CREF)',
  CRN: 'Nutrição (CRN)',
  CRM: 'Medicina (CRM)',
};

const DOMAINS_BY_COUNCIL: Readonly<Record<Council, readonly ExceptionDomain[]>> = {
  CREF: ['TRAINING', 'GENERAL'],
  CRN: ['NUTRITION', 'GENERAL'],
  CRM: ['MEDICAL', 'GENERAL'],
};

export function domainsForCouncil(council: Council): readonly ExceptionDomain[] {
  return DOMAINS_BY_COUNCIL[council];
}

export function canActOnDomain(council: Council, domain: ExceptionDomain): boolean {
  return DOMAINS_BY_COUNCIL[council].includes(domain);
}

const MEDICAL_SIGNALS: ReadonlySet<SafetySignalKind> = new Set([
  'PARQ_POSITIVE',
  'CHEST_PAIN',
  'FAINTING_OR_DIZZINESS',
  'SHORTNESS_OF_BREATH',
  'PREGNANCY',
  'RECENT_SURGERY',
  'MEDICATION_CHANGE',
  'MENTAL_DISTRESS',
]);

export function safetyDomainOf(kind: SafetySignalKind, scope: SafetyScope): ExceptionDomain {
  if (MEDICAL_SIGNALS.has(kind)) return 'MEDICAL';
  if (kind === 'EATING_DISORDER_SIGNS' || kind === 'RAPID_WEIGHT_CHANGE') return 'NUTRITION';
  if (scope === 'NUTRITION') return 'NUTRITION';
  if (scope === 'TRAINING') return 'TRAINING';
  return 'GENERAL';
}

export function canResolveSafety(
  council: Council,
  kind: SafetySignalKind,
  scope: SafetyScope,
): boolean {
  return canActOnDomain(council, safetyDomainOf(kind, scope));
}

export interface QueueActor {
  role: 'PROFESSIONAL' | 'ADMIN';
  council: Council | null;
  councilActive: boolean;
}

export function canActOnCase(actor: QueueActor, domain: ExceptionDomain): boolean {
  if (actor.role === 'ADMIN') return true;
  return actor.councilActive && actor.council !== null && canActOnDomain(actor.council, domain);
}

export function canCloseSafety(
  actor: { role: 'PROFESSIONAL' | 'ADMIN'; registeredCouncil: Council | null },
  kind: SafetySignalKind,
  scope: SafetyScope,
): boolean {
  if (actor.role === 'ADMIN') return true;
  return actor.registeredCouncil !== null && canResolveSafety(actor.registeredCouncil, kind, scope);
}
