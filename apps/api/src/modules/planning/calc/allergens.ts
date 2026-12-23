import type { Violation } from '../../../core/agents/agent-task';
import { fold, healthRecords } from '../tasks/common';
import { ALLERGEN_FAMILIES, type AllergenFamily } from './allergen-families';

const MIN_TERM_LENGTH = 3;
const CUE_WINDOW_WORDS = 4;
const LIST_GAP_WORDS = 3;

const AWARE_OF_ALLERGY =
  /\b(alergi\w*|alergen\w*|intoleran\w*|reacao|registr\w*|anot\w*|derivad\w*)\b|\b(de|fica|ficou|fique) fora\b|\bnao (\w+ )?(pode|deve|entra|serve|vale|segur\w*|indicad\w*|recomendad\w*)\b/;
const SUGGESTS = String.raw`use|usa|usar|usando|por(?! (causa|conta|conter|ter|ser|isso))|coloqu\w*|junt\w*|adicion\w*|acrescent\w*|inclu\w*|prefir\w*|(va|vai|vamo) de|pode (comer|usar|tomar)`;
const LEAVES_OUT = String.raw`sem|zero|livre de|evit\w*|nao|nunca|nem|nada de|troqu\w*|troca\w*|substitu\w*|no lugar d\w*|em vez d\w*|retir\w*|remov\w*|(par|deix)\w* de`;
const CUES = new RegExp(
  String.raw`\b(?:(?<out>(?:nao|nunca|sem|nem|evit\w*) (?:${SUGGESTS})|${LEAVES_OUT})|(?<suggested>${SUGGESTS}))\b`,
  'g',
);
const PLANT_VERSION = String.raw`(?:vegan[oa]|vegetal|vegetai)`;
const NAME_BEFORE = String.raw`(?:(?!(?:e|ou|com|mai)\b)\w+ ){1,3}`;

export function allergenTerms(state: Record<string, unknown>): string[] {
  return healthRecords(state)
    .filter((record) => record.kind === 'FOOD_ALLERGY')
    .map((record) => fold(record.summary.replace(/\s*\(.*\)\s*$/, '').trim()))
    .filter((term) => term.length >= MIN_TERM_LENGTH);
}

const singular = (word: string) =>
  word
    .replace(/(oes|aes|aos)$/, 'ao')
    .replace(/eis$/, 'el')
    .replace(/ns$/, 'm')
    .replace(/([rz])es$/, '$1')
    .replace(/s$/, '');

const normalized = (text: string): string =>
  (fold(text).match(/[a-z0-9]+|[,:()]/g) ?? [])
    .map((token) => (/\w/.test(token) ? singular(token) : ','))
    .join(' ');

const anyOf = (names: readonly string[]) => `(?:${names.join('|')})`;

interface Matcher {
  foods: RegExp;
  spare: (sentence: string) => string;
}

const without = (text: string, patterns: readonly string[]) =>
  patterns.reduce(
    (rest, pattern) => rest.replace(new RegExp(String.raw`\b${pattern}\b`, 'g'), ' '),
    text,
  );

const withoutPauses = (text: string) => text.replaceAll(' ,', '');

function matcherOf(family: AllergenFamily, term: string): Matcher {
  const free = `${NAME_BEFORE}(?:sem|zero|livre de) ${anyOf(family.safeWithout)}`;
  const versions = family.plantVersionIsSafe ? [free, `${NAME_BEFORE}${PLANT_VERSION}`] : [free];
  return {
    foods: new RegExp(String.raw`\b${anyOf([...family.foods, term])}\b`, 'g'),
    spare: (sentence) => without(withoutPauses(without(sentence, versions)), family.safe),
  };
}

const isTriggered = (family: AllergenFamily, term: string) =>
  new RegExp(String.raw`\b${anyOf(family.triggers)}\b`).test(without(term, family.safe));

function matchersFor(term: string): Matcher[] {
  const families = ALLERGEN_FAMILIES.filter((family) => isTriggered(family, term));
  return families.length > 0
    ? families.map((family) => matcherOf(family, term))
    : [{ foods: new RegExp(String.raw`\b${term}\b`, 'g'), spare: withoutPauses }];
}

const eachAllergen = (terms: readonly string[]) => [
  ...new Set(
    terms
      .flatMap((term) => term.split(/[,;/]|\s+e\s+/))
      .map((term) => normalized(term))
      .filter((term) => term.length >= MIN_TERM_LENGTH),
  ),
];

function cueBefore(words: string): 'out' | 'suggested' | null {
  const last = [...words.matchAll(CUES)].at(-1);
  if (!last) return null;
  return last.groups?.out ? 'out' : 'suggested';
}

const wordsOf = (text: string) => text.split(' ').filter(Boolean);

function offeredIn(sentence: string, { foods, spare }: Matcher): string[] {
  const text = spare(sentence);
  const aware = AWARE_OF_ALLERGY.test(text);
  const offered: string[] = [];
  let leftOutUntil: number | null = null;
  for (const hit of text.matchAll(foods)) {
    const before = text.slice(0, hit.index);
    const cue = cueBefore(wordsOf(before).slice(-CUE_WINDOW_WORDS).join(' '));
    const sameList =
      leftOutUntil !== null && wordsOf(text.slice(leftOutUntil, hit.index)).length < LIST_GAP_WORDS;
    if (cue === 'out' || (cue === null && sameList)) leftOutUntil = hit.index + hit[0].length;
    else if (cue === 'suggested' || !aware) offered.push(hit[0]);
  }
  return offered;
}

type AllergenFinder = (text: string) => { food: string; allergen: string }[];

function allergenFinder(terms: readonly string[]): AllergenFinder {
  const known = eachAllergen(terms).map((allergen) => ({
    allergen,
    matchers: matchersFor(allergen),
  }));
  return (text) => {
    const sentences = text.split(/[\n.!?;]+/).map(normalized);
    return known.flatMap(({ allergen, matchers }) => {
      const foods = sentences.flatMap((sentence) =>
        matchers.flatMap((matcher) => offeredIn(sentence, matcher)),
      );
      return [...new Set(foods)].map((food) => ({ food, allergen }));
    });
  };
}

export function allergenInName(terms: readonly string[]): (foodName: string) => boolean {
  const find = allergenFinder(terms);
  return (foodName) => find(foodName.replace(/[,()]/g, ' ')).length > 0;
}

export function allergenViolations(
  texts: readonly { path: string; text: string }[],
  terms: readonly string[],
): Violation[] {
  const find = allergenFinder(terms);
  return texts.flatMap(({ path, text }) =>
    find(text).map(({ food, allergen }) => ({
      path,
      message: `sugere "${food}", que não combina com a alergia ou intolerância registrada (${allergen}): deixe de fora, troque por outro do mesmo grupo que ele possa comer e diga, na mesma frase, que ficou de fora por causa da alergia`,
    })),
  );
}
