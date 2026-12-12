import type {
  CatalogExercise,
  ContraindicationTag,
} from '../../catalog/exercises/exercise-catalog';
import type { StateView } from '../state-view';
import { nameMatches, namePhrases } from './exercise-names';

export interface PainCaution {
  triggers: string[][];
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
    const triggers = [
      ...namePhrases(triggerOf(record.summary)),
      ...namePhrases(record.guidance ?? ''),
    ];
    for (const tag of (record.movementTags ?? []) as ContraindicationTag[]) {
      if (restricted.has(tag)) continue;
      out.set(tag, { triggers: [...(out.get(tag)?.triggers ?? []), ...triggers] });
    }
  }
  return out;
}

export function painTriggered(
  exercise: Pick<CatalogExercise, 'name'>,
  caution: ReadonlyMap<ContraindicationTag, PainCaution>,
): boolean {
  return [...caution.values()].some((pain) => nameMatches(exercise.name, pain.triggers));
}

export function painCautionOf(
  exercise: Pick<CatalogExercise, 'contraindicatedFor'>,
  caution: ReadonlyMap<ContraindicationTag, PainCaution>,
): string | undefined {
  const regions = exercise.contraindicatedFor
    .filter((tag) => caution.has(tag))
    .map((tag) => REGION_LABEL[tag] ?? 'região')
    .filter((label, index, all) => all.indexOf(label) === index);
  return regions.length > 0 ? `${regions.join(' e ')} com dor: ${PAIN_CAUTION_DOSE}` : undefined;
}
