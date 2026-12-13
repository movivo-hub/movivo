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

const EXCEPTION = /^(?:menos|exceto|tirando|salvo|com excecao d[aeo]s?|a excecao d[aeo]s?)\s+/;

function rawPhrases(text: string): string[] {
  return text
    .replace(/\([^)]*\)/g, ' ')
    .split(/[,;.]|\s+e\s+|\s+ou\s+|\s+(?=(?:menos|exceto|tirando|salvo)\s)/i)
    .map((phrase) => normalizeName(phrase))
    .filter((phrase) => phrase && !/^prefiro\b/.test(phrase));
}

const termsOf = (phrase: string) =>
  phrase
    .split(' ')
    .filter((term) => term.length >= 3 && !FILLER.has(term))
    .map(stem);

export function namePhrases(text: string): string[][] {
  return rawPhrases(text)
    .filter((phrase) => !EXCEPTION.test(phrase))
    .map(termsOf)
    .filter((terms) => terms.length > 0);
}

export function nameExceptions(text: string): string[][] {
  return rawPhrases(text)
    .filter((phrase) => EXCEPTION.test(phrase))
    .map((phrase) => termsOf(phrase.replace(EXCEPTION, '')))
    .filter((terms) => terms.length > 0);
}

export function nameMatches(name: string, phrases: readonly (readonly string[])[]): boolean {
  const words = normalizeName(name).split(' ');
  return phrases.some((terms) =>
    terms.every((term) => words.some((word) => word.startsWith(term))),
  );
}

function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

const TYPO_MIN_LENGTH = 5;

export function nameMatchesLoosely(name: string, phrases: readonly (readonly string[])[]): boolean {
  const words = normalizeName(name).split(' ');
  return phrases.some((terms) =>
    terms.every((term) =>
      words.some(
        (word) =>
          word.startsWith(term) || (term.length >= TYPO_MIN_LENGTH && withinOneEdit(term, word)),
      ),
    ),
  );
}
