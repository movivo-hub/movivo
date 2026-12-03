import { normalizeForMatch } from '../../../core/attendance-rules/text-normalize';
import type { CatalogExercise } from './exercise-catalog';

export const CATALOG_SEARCH_DEFAULT_LIMIT = 20;
export const CATALOG_SEARCH_MAX_LIMIT = 50;

const STOPWORDS: ReadonlySet<string> = new Set([
  'a',
  'o',
  'as',
  'os',
  'e',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'na',
  'no',
  'nas',
  'nos',
  'em',
  'com',
  'sem',
  'para',
  'pra',
  'por',
  'um',
  'uma',
]);

export function catalogSearchTerms(query: string): string[] {
  const tokens = normalizeForMatch(query).split(' ').filter(Boolean);
  const meaningful = tokens.filter((token) => !STOPWORDS.has(token));
  return [...new Set(meaningful)];
}

interface Scored {
  exercise: CatalogExercise;
  matched: number;
  inName: number;
  prefix: number;
  startsWithQuery: boolean;
}

function words(text: string): string[] {
  return normalizeForMatch(text).split(' ').filter(Boolean);
}

export function searchCatalog(
  catalog: readonly CatalogExercise[],
  query: string,
  limit: number = CATALOG_SEARCH_DEFAULT_LIMIT,
): CatalogExercise[] {
  const terms = catalogSearchTerms(query);
  if (terms.length === 0) return [];
  const wholeQuery = terms.join(' ');
  const scored: Scored[] = [];
  for (const exercise of catalog) {
    const nameWords = words(exercise.name);
    const otherWords = words(
      [exercise.id.replace(/_/gu, ' '), ...exercise.muscleGroups, ...exercise.equipment].join(' '),
    );
    let inName = 0;
    let prefix = 0;
    let elsewhere = 0;
    for (const term of terms) {
      if (nameWords.some((word) => word.includes(term))) {
        inName++;
        if (nameWords.some((word) => word.startsWith(term))) prefix++;
      } else if (otherWords.some((word) => word.includes(term))) {
        elsewhere++;
      }
    }
    const matched = inName + elsewhere;
    if (matched === 0) continue;
    scored.push({
      exercise,
      matched,
      inName,
      prefix,
      startsWithQuery: nameWords.join(' ').startsWith(wholeQuery),
    });
  }
  scored.sort(
    (a, b) =>
      b.matched - a.matched ||
      b.inName - a.inName ||
      b.prefix - a.prefix ||
      Number(b.startsWithQuery) - Number(a.startsWithQuery) ||
      a.exercise.name.length - b.exercise.name.length ||
      a.exercise.name.localeCompare(b.exercise.name, 'pt-BR'),
  );
  const bounded = Math.min(Math.max(Math.trunc(limit) || 1, 1), CATALOG_SEARCH_MAX_LIMIT);
  return scored.slice(0, bounded).map((entry) => entry.exercise);
}
