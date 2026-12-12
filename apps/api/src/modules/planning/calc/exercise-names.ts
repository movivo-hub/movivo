const FILLER = new Set([
  'com',
  'no',
  'na',
  'nos',
  'nas',
  'de',
  'do',
  'da',
  'e',
  'o',
  'a',
  'os',
  'as',
  'em',
  'um',
  'uma',
  'exercicio',
  'exercicios',
  'maquina',
  'aparelho',
  'livre',
  'tambem',
  'tbm',
  'nao',
  'gosto',
  'odeio',
  'mto',
  'muito',
  'muita',
]);

export function normalizeName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const stem = (term: string) => (term.length > 4 && term.endsWith('s') ? term.slice(0, -1) : term);

export function namePhrases(text: string): string[][] {
  return text
    .replace(/\([^)]*\)/g, ' ')
    .split(/[,;.]|\s+e\s+|\s+ou\s+/i)
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase && !/^prefiro\b/i.test(phrase))
    .map((phrase) =>
      normalizeName(phrase)
        .split(' ')
        .filter((term) => term.length >= 3 && !FILLER.has(term))
        .map(stem),
    )
    .filter((terms) => terms.length > 0);
}

export function nameMatches(name: string, phrases: readonly (readonly string[])[]): boolean {
  const words = normalizeName(name).split(' ');
  return phrases.some((terms) =>
    terms.every((term) => words.some((word) => word.startsWith(term))),
  );
}
