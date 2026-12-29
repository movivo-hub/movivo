import type { Violation } from './agent-task';
import { plain, textsOf } from './sleep-claims';

const RUSH = String.raw`\bcorreria\b|\bfalt(?:a|ou) (?:de )?tempo\b|(?<!\d )\b(?:semana|rotina|fase|vida|dias?) (?:(?:mais|bem|tao|muito|super|foi|foram|esta|estava|anda|ficou|e) ){0,2}(?:corrid|puxad|agitad|apertad|chei)[oa]s?\b`;
const RUSH_CLAIM = new RegExp(RUSH);
const RUSH_TOLD = new RegExp(
  String.raw`${RUSH}|\b(?:sem|pouco) tempo\b|\btempo curto\b|\b(?:atarefad|ocupad|sobrecarregad|plantao|viagem|viaj)`,
);

const NOT_A_CLAIM = /\?\s*$|\b(?:talvez|pode ser|se (?:a|o|as|os|sua|seu|suas|seus))\b/;

export const UNSAID_REASON_MESSAGE =
  'o aluno não contou que a semana foi corrida nem que faltou tempo: fale só do fato ou pergunte o motivo';

function told(data: unknown): boolean {
  if (typeof data === 'string') return RUSH_TOLD.test(plain(data));
  if (data === null || typeof data !== 'object') return false;
  if ((data as { from?: unknown }).from === 'coach') return false;
  return Object.values(data).some(told);
}

const claimsRush = (text: string): boolean =>
  plain(text)
    .split(/(?<=[.!?])\s+|\n/)
    .some((sentence) => RUSH_CLAIM.test(sentence) && !NOT_A_CLAIM.test(sentence));

export function unsaidReasonViolations(output: unknown, data: unknown): Violation[] {
  const claims = textsOf(output).filter(({ text }) => claimsRush(text));
  if (claims.length === 0 || told(data)) return [];
  return claims.map(({ path }) => ({ path, message: UNSAID_REASON_MESSAGE }));
}
