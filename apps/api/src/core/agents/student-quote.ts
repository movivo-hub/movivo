interface Word {
  text: string;
  opensClause: boolean;
}

const CLAUSE_END = /[\n;:!?()]+|[.,]+(?!\d)/;
const SHORT_EXCERPT_CHARS = 4;
const CONNECTIVES: ReadonlySet<string> = new Set(
  'a o as os e de do da dos das em no na nos nas'.split(' '),
);
const NEGATIONS: ReadonlySet<string> = new Set(['nao', 'nunca', 'nem', 'sem']);
const MEAL_HEADER: ReadonlySet<string> = new Set(
  'refeicao refeicoes cafe manha almoco lanche tarde jantar janta ceia pre pos treino hoje ontem'.split(
    ' ',
  ),
);

export function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function clausesOf(text: string): string[][] {
  return text
    .split(CLAUSE_END)
    .map((clause) =>
      plain(clause)
        .replace(/(\d)(?=\p{L})/gu, '$1 ')
        .split(' ')
        .filter((word) => word && !CONNECTIVES.has(word)),
    )
    .filter((words) => words.length > 0);
}

function editsBetween(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (const [i, letter] of [...a].entries()) {
    const next = [i + 1];
    for (const [j, other] of [...b].entries()) {
      const swap = (row[j] as number) + (letter === other ? 0 : 1);
      next.push(Math.min(swap, (row[j + 1] as number) + 1, (next[j] as number) + 1));
    }
    row = next;
  }
  return row[b.length] as number;
}

const typosAllowed = (length: number) => (length >= 7 ? 2 : length >= 4 ? 1 : 0);

function sameWord(said: string, quoted: string): boolean {
  if (said === quoted) return true;
  if (said[0] !== quoted[0] || /\d/.test(said + quoted)) return false;
  return editsBetween(said, quoted) <= typosAllowed(Math.min(said.length, quoted.length));
}

function sameUnit(said: string, quoted: string, before: string | undefined): boolean {
  return (
    /^\d+$/.test(before ?? '') &&
    said.length === 2 &&
    quoted.length === 2 &&
    said[0] === quoted[0] &&
    !/\d/.test(said + quoted)
  );
}

function startsAt(said: readonly Word[], clause: readonly string[], start: number): boolean {
  const previous = said[start - 1];
  if (previous && NEGATIONS.has(previous.text) && !said[start]?.opensClause) return false;
  return clause.every((word, index) => {
    const spoken = said[start + index]?.text;
    if (spoken === undefined) return false;
    return sameWord(spoken, word) || sameUnit(spoken, word, clause[index - 1]);
  });
}

const isMealHeader = (said: readonly Word[], clause: readonly string[]) =>
  clause.every(
    (word) => MEAL_HEADER.has(word) && said.some((spoken) => sameWord(spoken.text, word)),
  );

export function saidByStudent(excerpt: string, message: string): boolean {
  const quote = plain(excerpt);
  if (!quote) return false;
  if (quote === plain(message)) return true;
  if (quote.length < SHORT_EXCERPT_CHARS) return false;
  const said = clausesOf(message).flatMap((clause) =>
    clause.map((text, index): Word => ({ text, opensClause: index === 0 })),
  );
  const clauses = clausesOf(excerpt);
  return (
    clauses.flat().join(' ').length >= SHORT_EXCERPT_CHARS &&
    clauses.every(
      (clause) =>
        said.some((_word, start) => startsAt(said, clause, start)) || isMealHeader(said, clause),
    )
  );
}
