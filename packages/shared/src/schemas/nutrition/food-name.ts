const PREPARATIONS: ReadonlySet<string> = new Set([
  'cru',
  'crua',
  'cozido',
  'cozida',
  'grelhado',
  'grelhada',
  'assado',
  'assada',
  'frito',
  'frita',
  'refogado',
  'refogada',
  'ensopado',
  'ensopada',
  'à milanesa',
  'no vapor',
  'na chapa',
]);

const CHICKEN_CUTS: ReadonlySet<string> = new Set([
  'peito',
  'coxa',
  'sobrecoxa',
  'fígado',
  'coração',
  'filé',
  'asa',
  'moela',
  'pele',
]);

const BEEF_CUTS_MASCULINE: ReadonlySet<string> = new Set([
  'acém',
  'bucho',
  'contra-filé',
  'coxão duro',
  'coxão mole',
  'cupim',
  'fígado',
  'filé mignon',
  'contra-filé de costela',
  'miolo de alcatra',
  'flanco',
  'lagarto',
  'músculo',
  'patinho',
  'peito',
  'rabo',
  'coração',
]);
const BEEF_CUTS_FEMININE: ReadonlySet<string> = new Set([
  'alcatra',
  'costela',
  'fraldinha',
  'maminha',
  'picanha',
  'paleta',
  'língua',
  'capa de contra-filé',
  'ponta de agulha',
]);

const OVERRIDES: ReadonlyMap<string, string> = new Map([
  ['soja, queijo (tofu)', 'Tofu'],
  ['nhoque, batata, cozido', 'Nhoque de batata cozido'],
]);

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
const lower = (text: string) => text.charAt(0).toLocaleLowerCase('pt-BR') + text.slice(1);

function tidy(text: string): string {
  return text
    .replace(/\s*\/\s*\d+\s*minutos?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const isQualifier = (token: string) => /^(com|sem)\s/i.test(token);
const isPreparation = (token: string) => PREPARATIONS.has(token.toLocaleLowerCase('pt-BR'));

function refine(head: string, token: string): string | null {
  const key = fold(token);
  const food = fold(head);
  if (food === 'ovo' && key === 'inteiro') return null;
  if (['pao', 'macarrao', 'biscoito'].includes(food) && key === 'trigo') return null;
  if (food === 'leite' && key === 'de vaca') return null;
  if (food === 'arroz' && key === 'tipo 1') return 'branco';
  if (key === 'file mingnon') return 'filé mignon';
  if (food === 'pao') {
    if (key === 'forma') return 'de forma';
    if (['aveia', 'centeio', 'milho'].includes(key)) return `de ${key}`;
  }
  return token;
}

export function normalizeFoodName(raw: string): string {
  const text = tidy(raw);
  if (text === '') return text;
  const override = OVERRIDES.get(fold(text));
  if (override) return override;

  const [first = '', ...others] = text.split(',').map((token) => token.trim());
  const tokens = others.filter(Boolean);
  if (tokens.length === 0) return capitalize(first);

  let head = first;
  let rest = tokens.flatMap((token) => {
    const refined = refine(first, token);
    return refined === null ? [] : [refined];
  });

  const next = rest[0] ? fold(rest[0]) : '';
  const trailingDe = /^(.+) de$/i.exec(rest[0] ?? '');
  const eggPart =
    fold(head) === 'ovo' ? rest.find((t) => ['gema', 'clara'].includes(fold(t))) : undefined;
  if (eggPart) {
    head = `${capitalize(eggPart)} de ovo`;
    rest = rest.filter((token) => token !== eggPart && fold(token) !== 'de galinha');
  } else if (trailingDe) {
    head = `${capitalize(trailingDe[1] ?? '')} de ${lower(head)}`;
    rest = rest.slice(1);
  } else if (fold(head) === 'queijo' && next.startsWith('requeijao')) {
    head = 'Requeijão';
    rest = rest.slice(1);
  } else if (
    fold(head) === 'frango' &&
    CHICKEN_CUTS.has(rest[0]?.toLocaleLowerCase('pt-BR') ?? '')
  ) {
    head = `${capitalize(rest[0] ?? '')} de frango`;
    rest = rest.slice(1);
  } else if (
    fold(head) === 'porco' &&
    rest[0] &&
    !isPreparation(rest[0]) &&
    !isQualifier(rest[0])
  ) {
    head = `${capitalize(rest[0])} de porco`;
    rest = rest.slice(1);
  } else if (fold(head) === 'carne' && next === 'bovina') {
    const cut = rest[1]?.toLocaleLowerCase('pt-BR') ?? '';
    if (cut === 'seca') {
      head = 'Carne seca';
      rest = rest.slice(2);
    } else if (cut === 'charque') {
      head = 'Charque';
      rest = rest.slice(2);
    } else if (cut === 'almôndegas') {
      head = 'Almôndegas bovinas';
      rest = rest.slice(2);
    } else if (BEEF_CUTS_MASCULINE.has(cut)) {
      head = `${capitalize(cut)} bovino`;
      rest = rest.slice(2);
    } else if (BEEF_CUTS_FEMININE.has(cut)) {
      head = `${capitalize(cut)} bovina`;
      rest = rest.slice(2);
    }
  } else if (rest[0]?.toLocaleLowerCase('pt-BR') === 'filé') {
    head = `Filé de ${lower(head)}`;
    rest = rest.slice(1);
  }

  const preparations = rest.filter(isPreparation);
  const qualifiers = rest.filter((token) => !isPreparation(token) && isQualifier(token));
  const core = rest.filter((token) => !isPreparation(token) && !isQualifier(token));
  return capitalize([head, ...core, ...preparations, ...qualifiers].join(' '));
}
