import type { Violation } from '../../core/agents/agent-task';

export const DEVIATION_NOTE_MAX_LENGTH = 600;

const NOTE_PREFIX = 'Fora da metodologia, por decisão dos especialistas (para auditoria): ';

export function deviationNotes(advisories: readonly Violation[]): string[] {
  const messages = [
    ...new Set(advisories.map((violation) => violation.message.trim().replace(/\.$/, ''))),
  ].filter(Boolean);
  if (messages.length === 0) return [];
  const text = `${NOTE_PREFIX}${messages.join('; ')}.`;
  return [
    text.length <= DEVIATION_NOTE_MAX_LENGTH
      ? text
      : `${text.slice(0, DEVIATION_NOTE_MAX_LENGTH - 1).trimEnd()}…`,
  ];
}
