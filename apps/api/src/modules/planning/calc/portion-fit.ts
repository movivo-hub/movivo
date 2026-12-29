export interface PortionFood {
  energyKcal: number;
  proteinG: number;
}

export interface PortionDraft {
  grams: number;
  food: PortionFood;
  fixed?: boolean;
}

export interface PortionTarget {
  energyKcal: number;
  proteinG: number;
}

export interface PortionFit {
  factors: number[];
  reached: boolean;
}

export const PROTEIN_SOURCE_ENERGY_SHARE = 0.3;
export const PORTION_SCALE = { min: 0.25, max: 4 };
const COMFORTABLE_SCALE = { min: 0.4, max: 2.5 };
const PROTEIN_MISS = 0.15;

const clampScale = (value: number) =>
  Math.min(PORTION_SCALE.max, Math.max(PORTION_SCALE.min, value));
const withinScale = (value: number) => value >= PORTION_SCALE.min && value <= PORTION_SCALE.max;

export function isProteinSource(food: PortionFood): boolean {
  return (
    food.energyKcal > 0 && (food.proteinG * 4) / food.energyKcal >= PROTEIN_SOURCE_ENERGY_SHARE
  );
}

interface Totals {
  energyKcal: number;
  proteinG: number;
}

function totalsOf(items: readonly PortionDraft[]): Totals {
  return items.reduce(
    (sum, { grams, food }) => ({
      energyKcal: sum.energyKcal + (food.energyKcal * grams) / 100,
      proteinG: sum.proteinG + (food.proteinG * grams) / 100,
    }),
    { energyKcal: 0, proteinG: 0 },
  );
}

function uniformFit(items: readonly PortionDraft[], target: PortionTarget): PortionFit {
  const raw = totalsOf(items).energyKcal;
  const wanted = raw > 0 ? target.energyKcal / raw : 1;
  const factor = clampScale(wanted);
  return { factors: items.map(() => factor), reached: withinScale(wanted) };
}

export function fitPortions(items: readonly PortionDraft[], target: PortionTarget): PortionFit {
  const fixed = totalsOf(items.filter((item) => item.fixed));
  const free = items.filter((item) => !item.fixed);
  const fit = scalePortions(free, {
    energyKcal: target.energyKcal - fixed.energyKcal,
    proteinG: target.proteinG - fixed.proteinG,
  });
  const comfortable = fit.factors.every(
    (factor) => factor >= COMFORTABLE_SCALE.min && factor <= COMFORTABLE_SCALE.max,
  );
  const factorOf = new Map(free.map((item, index) => [item, fit.factors[index] ?? 1]));
  const factors = items.map((item) => factorOf.get(item) ?? 1);
  const reachedG = totalsOf(
    items.map((item, index) => ({ ...item, grams: item.grams * (factors[index] ?? 1) })),
  ).proteinG;
  const balanced = Math.abs(reachedG - target.proteinG) <= target.proteinG * PROTEIN_MISS;
  return free.length > 0 && fit.reached && comfortable && balanced
    ? { reached: true, factors }
    : scalePortions(items, target);
}

function scalePortions(items: readonly PortionDraft[], target: PortionTarget): PortionFit {
  const sources = items.filter(({ food }) => isProteinSource(food));
  const rest = items.filter(({ food }) => !isProteinSource(food));
  if (target.proteinG <= 0 || sources.length === 0 || rest.length === 0) {
    return uniformFit(items, target);
  }
  const s = totalsOf(sources);
  const r = totalsOf(rest);
  const determinant = s.energyKcal * r.proteinG - r.energyKcal * s.proteinG;
  if (Math.abs(determinant) < 1e-6) return uniformFit(items, target);

  const sourceScale =
    (target.energyKcal * r.proteinG - r.energyKcal * target.proteinG) / determinant;
  const restScale = (s.energyKcal * target.proteinG - target.energyKcal * s.proteinG) / determinant;
  const reached = withinScale(sourceScale) && withinScale(restScale);
  const source = clampScale(sourceScale);
  const other = reached
    ? restScale
    : clampScale((target.energyKcal - source * s.energyKcal) / r.energyKcal);
  return {
    factors: items.map(({ food }) => (isProteinSource(food) ? source : other)),
    reached,
  };
}
