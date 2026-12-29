import type { Violation } from './agent-task';

const HOURS = String.raw`(\d{1,2}(?:[.,]\d+)?)\s*h(?:oras?)?(?![a-z])`;
const CLAIMS = [
  new RegExp(
    String.raw`\b(?:seu sono|sono (?:medio|curto|de|em|esta|ficou|foi|anda|vem)|dorm(?:e|iu|indo|ido))\b[^.!?\n]{0,40}?\b${HOURS}`,
    'g',
  ),
  new RegExp(
    String.raw`\b(?:media de|so|apenas|foram)\s+${HOURS}\s+(?:por noite\s+)?de sono\b`,
    'g',
  ),
];
const ADVICE =
  /\d\s*(?:a|ou|e|ate|-)\s*$|\b(?:ideal|recomend\w*|pelo menos|ao menos|no minimo|pede|precis\w*|busque|buscar|tente|tentar|mire|meta|prioriz\w*|entre)\b/;
const ABOUT_SLEEP = /\b(?:sono|dorm\w*)\b/;
const HOURS_FIELD = /sleep.*hours/i;
const STUDENT_WORDS = /^(?:message|feedback|notes?|freeText)$/;
const TOLERANCE_HOURS = 1;

export const SLEEP_CLAIM_MESSAGE =
  'a nota de sono vai de 1 a 5 e fala da qualidade, não de horas: tire as horas de sono e diga como o aluno avaliou o próprio sono';

export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const hoursOf = (text: string) => Number(text.replace(',', '.'));

function hoursSaid(text: string): number[] {
  const said = plain(text);
  return ABOUT_SLEEP.test(said)
    ? [...said.matchAll(new RegExp(HOURS, 'g'))].map(([, hours = '']) => hoursOf(hours))
    : [];
}

function knownHours(data: unknown): number[] {
  if (Array.isArray(data)) return data.flatMap(knownHours);
  if (data === null || typeof data !== 'object') return [];
  const record = data as Record<string, unknown>;
  const byStudent = record.from === 'student';
  return Object.entries(record).flatMap(([key, value]) => {
    if (typeof value === 'number') {
      const measured = record.kind === 'SLEEP' && (key === 'value' || key === 'valueNum');
      return measured || HOURS_FIELD.test(key) ? [value] : [];
    }
    if (typeof value === 'string')
      return byStudent || STUDENT_WORDS.test(key) ? hoursSaid(value) : [];
    return knownHours(value);
  });
}

const sentenceUntil = (text: string, end: number) => text.slice(0, end).replace(/^[^]*[.!?\n]/, '');

function claimedHours(text: string): number[] {
  const said = plain(text);
  return CLAIMS.flatMap((claim) => [...said.matchAll(claim)])
    .filter(({ 0: claim, 1: hours = '', index }) => {
      const before = sentenceUntil(said, index + claim.lastIndexOf(hours));
      return !ADVICE.test(before);
    })
    .map(([, hours = '']) => hoursOf(hours));
}

export function textsOf(value: unknown, path = ''): { path: string; text: string }[] {
  if (typeof value === 'string') return [{ path, text: value }];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) =>
    textsOf(child, path ? `${path}.${key}` : key),
  );
}

export function sleepClaimViolations(output: unknown, data: unknown): Violation[] {
  const claims = textsOf(output)
    .map(({ path, text }) => ({ path, hours: claimedHours(text) }))
    .filter(({ hours }) => hours.length > 0);
  if (claims.length === 0) return [];
  const known = knownHours(data);
  return claims
    .filter(({ hours }) =>
      hours.some((hour) => !known.some((n) => Math.abs(n - hour) < TOLERANCE_HOURS)),
    )
    .map(({ path }) => ({ path, message: SLEEP_CLAIM_MESSAGE }));
}
