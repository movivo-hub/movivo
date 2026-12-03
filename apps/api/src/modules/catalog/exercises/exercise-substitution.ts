import {
  type CatalogExercise,
  type ContraindicationTag,
  type ExerciseLevel,
  type ExerciseLocation,
  offeredToLevel,
  servesLocation,
} from './exercise-catalog';

export interface SubstitutionConstraints {
  level: ExerciseLevel;
  location: ExerciseLocation;
  equipment: readonly string[];
  injuryTags: readonly ContraindicationTag[];
}

export function isViable(ex: CatalogExercise, c: SubstitutionConstraints): boolean {
  return (
    offeredToLevel(ex, c.level) &&
    servesLocation(ex, c.location) &&
    !ex.contraindicatedFor.some((t) => c.injuryTags.includes(t))
  );
}

export function isPlausibleSubstitution(
  target: CatalogExercise,
  candidate: CatalogExercise,
): boolean {
  if (candidate.pattern !== target.pattern) return false;
  if (target.pattern === 'CARDIO') return true;
  return candidate.muscleGroups.some((group) => target.muscleGroups.includes(group));
}

export function findSafeCandidates(
  target: CatalogExercise,
  c: SubstitutionConstraints,
  catalog: readonly CatalogExercise[],
): CatalogExercise[] {
  const byId = (id: string) => catalog.find((e) => e.id === id);
  const curated = target.substitutes.map(byId).filter((e): e is CatalogExercise => Boolean(e));
  const samePattern = catalog.filter(
    (e) => e.id !== target.id && isPlausibleSubstitution(target, e),
  );
  const seen = new Set<string>();
  const candidates: CatalogExercise[] = [];
  for (const candidate of [...curated, ...samePattern]) {
    if (candidate.id === target.id || seen.has(candidate.id)) continue;
    if (!isViable(candidate, c)) continue;
    seen.add(candidate.id);
    candidates.push(candidate);
  }
  return candidates;
}

export const STRICT_CONTRAINDICATION_TAGS: ReadonlySet<ContraindicationTag> = new Set([
  'CARDIAC',
  'BALANCE_FALL_RISK',
  'PREGNANCY',
]);

export function isEquivalentOrLowerRisk(
  target: CatalogExercise,
  candidate: CatalogExercise,
  restrictedTags: readonly ContraindicationTag[],
): boolean {
  for (const tag of candidate.contraindicatedFor) {
    if (!restrictedTags.includes(tag)) continue;
    if (STRICT_CONTRAINDICATION_TAGS.has(tag)) return false;
    if (!target.contraindicatedFor.includes(tag)) return false;
  }
  return true;
}

export function cautionTagsOf(
  candidate: CatalogExercise,
  restrictedTags: readonly ContraindicationTag[],
): ContraindicationTag[] {
  return candidate.contraindicatedFor.filter((tag) => restrictedTags.includes(tag));
}

export function findCautionCandidates(
  target: CatalogExercise,
  c: SubstitutionConstraints,
  catalog: readonly CatalogExercise[],
  parqTags: readonly ContraindicationTag[] = [],
): CatalogExercise[] {
  const restricted = [...new Set([...c.injuryTags, ...parqTags])];
  const safeIds = new Set(findSafeCandidates(target, c, catalog).map((e) => e.id));
  const byId = (id: string) => catalog.find((e) => e.id === id);
  const curated = target.substitutes.map(byId).filter((e): e is CatalogExercise => Boolean(e));
  const samePattern = catalog.filter(
    (e) => e.id !== target.id && isPlausibleSubstitution(target, e),
  );
  const seen = new Set<string>();
  const candidates: CatalogExercise[] = [];
  for (const candidate of [...curated, ...samePattern]) {
    if (candidate.id === target.id || seen.has(candidate.id) || safeIds.has(candidate.id)) continue;
    seen.add(candidate.id);
    if (!offeredToLevel(candidate, c.level) || !servesLocation(candidate, c.location)) continue;
    if (!isEquivalentOrLowerRisk(target, candidate, restricted)) continue;
    candidates.push(candidate);
  }
  const sharesEquipment = (e: CatalogExercise) =>
    e.equipment.some((item) => target.equipment.includes(item)) ? 0 : 1;
  return candidates
    .map((candidate, order) => ({ candidate, order }))
    .sort(
      (a, b) =>
        sharesEquipment(a.candidate) - sharesEquipment(b.candidate) ||
        a.candidate.contraindicatedFor.length - b.candidate.contraindicatedFor.length ||
        a.order - b.order,
    )
    .map(({ candidate }) => candidate);
}
