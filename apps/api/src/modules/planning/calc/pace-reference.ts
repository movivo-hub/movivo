import type {
  EnduranceTarget,
  IntensityZone,
  PaceReference,
  PlanSession,
  TrainingPlanStructure,
  TrainingVenue,
} from '@movivo/shared';

import type { Range } from './params';

export interface PaceReferenceContext {
  recent5kSeconds: number | null;
  zonePacePctOf5k: Readonly<Record<string, Range>>;
  venues: { RUNNING?: TrainingVenue; HYROX?: TrainingVenue };
}

const ZONES: readonly IntensityZone[] = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'];
const PACE_MIN = 150;
const PACE_MAX = 900;
const PACE_STEP = 5;
const TREADMILL_VENUES: ReadonlySet<TrainingVenue> = new Set([
  'FULL_GYM',
  'CONDO_GYM',
  'HYROX_GYM',
]);
const PACE_MEANINGLESS_TERRAIN: ReadonlySet<string> = new Set(['HILLS', 'TRAIL', 'SAND']);

export function zoneOfRpe(rpe: number): IntensityZone {
  if (rpe <= 3) return 'Z1';
  if (rpe <= 4.5) return 'Z2';
  if (rpe <= 6.5) return 'Z3';
  if (rpe <= 8) return 'Z4';
  return 'Z5';
}

const roundToStep = (seconds: number) => Math.round(seconds / PACE_STEP) * PACE_STEP;

function zonesOf(target: EnduranceTarget): IntensityZone[] | null {
  if (target.by === 'ZONE') return [target.zone];
  if (target.by === 'RPE') {
    const from = ZONES.indexOf(zoneOfRpe(target.rpe.min));
    const to = ZONES.indexOf(zoneOfRpe(target.rpe.max));
    return ZONES.slice(Math.min(from, to), Math.max(from, to) + 1);
  }
  return null;
}

export function paceRangeOf(
  target: EnduranceTarget,
  context: Pick<PaceReferenceContext, 'recent5kSeconds' | 'zonePacePctOf5k'>,
): Range | null {
  if (target.by === 'PACE') return target.secondsPerKm;
  const zones = zonesOf(target);
  if (!zones || !context.recent5kSeconds) return null;
  const pace5k = context.recent5kSeconds / 5;
  const bounds = zones.flatMap((zone) => {
    const pct = context.zonePacePctOf5k[zone];
    return pct ? [pct] : [];
  });
  if (bounds.length !== zones.length) return null;
  const min = roundToStep((pace5k * Math.min(...bounds.map((b) => b.min))) / 100);
  const max = roundToStep((pace5k * Math.max(...bounds.map((b) => b.max))) / 100);
  if (min < PACE_MIN || max > PACE_MAX || min > max) return null;
  return { min, max };
}

function referenceOf(
  target: EnduranceTarget,
  treadmill: boolean,
  context: PaceReferenceContext,
): PaceReference | undefined {
  const secondsPerKm = paceRangeOf(target, context);
  return secondsPerKm ? { secondsPerKm, treadmill } : undefined;
}

function onTreadmill(terrain: string | undefined, venue: TrainingVenue | undefined): boolean {
  if (terrain === 'TREADMILL') return true;
  if (terrain === 'TRACK') return false;
  return venue !== undefined && TREADMILL_VENUES.has(venue);
}

function sessionWithReferences(session: PlanSession, context: PaceReferenceContext): PlanSession {
  const { content } = session;
  if (content.modality === 'RUNNING') {
    const meaningless = content.kind === 'HILLS' || PACE_MEANINGLESS_TERRAIN.has(content.terrain);
    const treadmill = onTreadmill(content.terrain, context.venues.RUNNING);
    return {
      ...session,
      content: {
        ...content,
        segments: content.segments.map((segment) => {
          const { paceReference: _fromAgent, ...rest } = segment;
          const reference =
            meaningless || segment.type === 'STRIDES'
              ? undefined
              : referenceOf(segment.target, treadmill, context);
          return reference ? { ...rest, paceReference: reference } : rest;
        }),
      },
    };
  }
  if (content.modality === 'HYROX') {
    const treadmill = onTreadmill(undefined, context.venues.HYROX);
    return {
      ...session,
      content: {
        ...content,
        blocks: content.blocks.map((block) => {
          if (block.type !== 'RUN') return block;
          const { paceReference: _fromAgent, ...rest } = block;
          const reference = referenceOf(block.target, treadmill, context);
          return reference ? { ...rest, paceReference: reference } : rest;
        }),
      },
    };
  }
  return session;
}

export function withPaceReferences(
  structure: TrainingPlanStructure,
  context: PaceReferenceContext,
): TrainingPlanStructure {
  return {
    ...structure,
    sessions: structure.sessions.map((session) => sessionWithReferences(session, context)),
  };
}
