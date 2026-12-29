import { allergenInName } from './calc/allergens';
import { fold, stringsOf } from './tasks/common';

export const FOOD_CHANGE_DOMAIN = 'FOOD';
export const FOOD_CHANGE_WINDOW_MS = 30 * 60_000;
export const FOOD_CHANGE_DELAY_MS = 2 * 60_000;

const CATEGORY_TERMS: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [
    /\bpeix/,
    [
      'peixe',
      'tilapia',
      'salmao',
      'atum',
      'sardinha',
      'merluza',
      'pescada',
      'bacalhau',
      'linguado',
      'saint peter',
    ],
  ],
  [/frutos? do mar|marisco/, ['camarao', 'lula', 'polvo', 'marisco', 'mexilhao', 'siri']],
  [
    /carne vermelha|\bcarne\b|\bboi\b|bovin/,
    [
      'carne',
      'patinho',
      'alcatra',
      'acem',
      'musculo',
      'picanha',
      'maminha',
      'file mignon',
      'bovin',
    ],
  ],
  [/\bporco|suin/, ['porco', 'lombo', 'pernil', 'bacon', 'linguica', 'presunto', 'suin']],
  [/\bfrango|\bave\b|\baves\b/, ['frango', 'peito de frango', 'sobrecoxa', 'peru', 'chester']],
  [
    /lactic|laticin|\bleite\b|derivados do leite/,
    ['leite', 'queijo', 'iogurte', 'requeijao', 'manteiga', 'ricota', 'cottage', 'whey'],
  ],
  [/\bovo/, ['ovo', 'omelete', 'clara']],
  [/gluten|\btrigo\b/, ['pao', 'trigo', 'macarrao', 'biscoito', 'torrada', 'cuscuz de trigo']],
];

function singular(term: string): string {
  return term.length > 4 && term.endsWith('s') ? term.slice(0, -1) : term;
}

export function foodTermsOf(food: string): string[] {
  const folded = fold(food).trim();
  if (!folded) return [];
  const terms = new Set([folded, singular(folded)]);
  for (const [pattern, related] of CATEGORY_TERMS) {
    if (pattern.test(folded)) related.forEach((term) => terms.add(term));
  }
  return [...terms];
}

export function planMentionsFood(structure: unknown, food: string): boolean {
  const text = fold(JSON.stringify(structure ?? ''));
  return foodTermsOf(food).some((term) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${escaped}`).test(text);
  });
}

export function planOffersAllergen(structure: unknown, allergen: string): boolean {
  const offers = allergenInName([allergen]);
  return stringsOf(structure).some(({ text }) => offers(text));
}

const STEM_LENGTH = 5;
const stemsOf = (text: string) =>
  (fold(text).match(/[a-z0-9]{3,}/g) ?? []).map((word) => word.slice(0, STEM_LENGTH));

export function foodWrittenIn(food: string, texts: readonly string[]): boolean {
  const written = new Set(texts.flatMap(stemsOf));
  const words = stemsOf(food);
  return words.length > 0 && words.every((word) => written.has(word));
}

export function foodChangeInstruction(changes: readonly string[]): string {
  const listed = [...new Set(changes.map((change) => change.trim()).filter(Boolean))];
  return [
    `O aluno informou pelo WhatsApp uma mudança na alimentação: ${listed.join('; ')}.`,
    'Refaça o plano alimentar trocando TODOS os alimentos, preparações e opções de refeição (inclusive as refeições livres) que conflitam com isso por equivalentes que ele aceita, com a mesma função nutricional.',
    'Mantenha a meta de energia, a distribuição de macronutrientes, a quantidade e os horários das refeições e a estratégia atual. Não mude o que não tem relação com a mudança informada.',
  ].join('\n');
}
