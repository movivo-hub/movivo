import type { Violation, ViolationSeverity } from '../../../core/agents/agent-task';

export const UNSAFE_EXCESS_FACTOR = 2;

export function deviation(path: string, message: string): Violation {
  return { path, message, severity: 'ADVISORY' };
}

export function excessSeverity(value: number, limit: number): ViolationSeverity {
  return value > limit * UNSAFE_EXCESS_FACTOR ? 'BLOCKING' : 'ADVISORY';
}

export function excess(path: string, message: string, value: number, limit: number): Violation {
  const severity = excessSeverity(value, limit);
  return severity === 'BLOCKING'
    ? {
        path,
        message: `${message}. Passa do dobro do limite da metodologia e não é seguro: reduza`,
        severity,
      }
    : { path, message, severity };
}
