import type {
  CatalogExercise,
  ContraindicationTag,
} from '../../catalog/exercises/exercise-catalog';
import type { StateView } from '../state-view';
import { nameExceptions, nameMatches, nameMatchesLoosely, namePhrases } from './exercise-names';

export interface PainCaution {
  triggers: string[][];
  reintroduce: string[][];
  exceptions: string[][];
}

const REGION_LABEL: Partial<Record<ContraindicationTag, string>> = {
  SHOULDER: 'ombro',
  ELBOW: 'cotovelo',
  WRIST: 'punho',
  LOWER_BACK: 'lombar',
  HIP: 'quadril',
  KNEE: 'joelho',
  ANKLE: 'tornozelo',
  NECK: 'pescoço',
};

export const PAIN_CAUTION_DOSE =
  'amplitude sem dor, carga moderada, dor no máximo 3/10 durante e no dia seguinte';

export const REINTRODUCTION_MAX_PAIN = 3;

export const REINTRODUCTION_DOSE =
  'volta aos poucos: carga leve, poucas séries e amplitude parcial, subindo só se a dor ficar em até 3/10 durante e no dia seguinte';

const triggerOf = (summary: string) => /piora com:\s*(.+)$/i.exec(summary)?.[1] ?? '';

export function restrictedTagsOf(view: StateView): Set<ContraindicationTag> {
  return new Set(
    view.safety.records
      .filter((record) => record.kind !== 'PAIN')
      .flatMap((record) => (record.movementTags ?? []) as ContraindicationTag[]),
  );
}

export function painCautionTags(view: StateView): Map<ContraindicationTag, PainCaution> {
  const restricted = restrictedTagsOf(view);
  const out = new Map<ContraindicationTag, PainCaution>();
  for (const record of view.safety.records) {
    if (record.kind !== 'PAIN') continue;
    const phrases = [
      ...namePhrases(triggerOf(record.summary)),
      ...namePhrases(record.guidance ?? ''),
    ];
    const exceptions = [
      ...nameExceptions(triggerOf(record.summary)),
      ...nameExceptions(record.guidance ?? ''),
    ];
    const calm =
      record.followUp !== undefined && record.followUp.intensity <= REINTRODUCTION_MAX_PAIN;
    for (const tag of (record.movementTags ?? []) as ContraindicationTag[]) {
      if (restricted.has(tag)) continue;
      const current = out.get(tag) ?? { triggers: [], reintroduce: [], exceptions: [] };
      out.set(tag, {
        triggers: calm ? current.triggers : [...current.triggers, ...phrases],
        reintroduce: calm ? [...current.reintroduce, ...phrases] : current.reintroduce,
        exceptions: [...current.exceptions, ...exceptions],
      });
    }
  }
  return out;
}

export function painTriggered(
  exercise: Pick<CatalogExercise, 'name'>,
  caution: ReadonlyMap<ContraindicationTag, PainCaution>,
): boolean {
  return [...caution.values()].some(
    (pain) =>
      nameMatches(exercise.name, pain.triggers) &&
      !nameMatchesLoosely(exercise.name, pain.exceptions),
  );
}

export function painCautionOf(
  exercise: Pick<CatalogExercise, 'name' | 'contraindicatedFor'>,
  caution: ReadonlyMap<ContraindicationTag, PainCaution>,
): string | undefined {
  const regions = exercise.contraindicatedFor
    .filter((tag) => caution.has(tag))
    .map((tag) => REGION_LABEL[tag] ?? 'região')
    .filter((label, index, all) => all.indexOf(label) === index);
  if (regions.length === 0) return undefined;
  const reintroduced = [...caution.values()].some((pain) =>
    nameMatches(exercise.name, pain.reintroduce),
  );
  return `${regions.join(' e ')} com dor: ${reintroduced ? REINTRODUCTION_DOSE : PAIN_CAUTION_DOSE}`;
}
