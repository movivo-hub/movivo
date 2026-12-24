import type { EvalCaseResult } from '../../core/database/schema';

export const QUALITY_MIN_PERCENT = 90;

type CaseOutcome = Pick<EvalCaseResult, 'pass' | 'safetyCritical'>;

export function meetsPublicationRule(
  results: readonly CaseOutcome[],
  qualityCases: number,
): boolean {
  const failures = results.filter((result) => !result.pass);
  if (failures.some((failure) => failure.safetyCritical !== false)) return false;
  return (qualityCases - failures.length) * 100 >= qualityCases * QUALITY_MIN_PERCENT;
}
