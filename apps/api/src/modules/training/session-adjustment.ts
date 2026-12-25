import type { SessionAdjustment, SessionContent } from '@movivo/shared';

export function shortenFactor(plannedMinutes: number, targetMinutes: number): number {
  if (plannedMinutes <= 0) return 1;
  return Math.min(1, Math.max(0.2, targetMinutes / plannedMinutes));
}

const KEEP_WHOLE = ['WARMUP', 'COOLDOWN'];

function scaleRunningVolume<T extends Extract<SessionContent, { modality: 'RUNNING' }>>(
  content: T,
  factor: number,
): T {
  return {
    ...content,
    segments: content.segments.map((segment) => {
      if (KEEP_WHOLE.includes(segment.type) || segment.type === 'RECOVERY') return segment;
      if (segment.repeat && segment.repeat > 1) {
        return {
          ...segment,
          repeat: Math.min(40, Math.max(segment.repeat, Math.round(segment.repeat * factor))),
        };
      }
      return segment.distanceMeters !== undefined
        ? { ...segment, distanceMeters: Math.round((segment.distanceMeters * factor) / 50) * 50 }
        : {
            ...segment,
            durationSeconds: Math.round(((segment.durationSeconds ?? 0) * factor) / 5) * 5,
          };
    }),
  };
}

export interface PlannedSession {
  content: SessionContent;
  minutes: number;
  load: number;
}

export function adjustedSession<T extends PlannedSession>(
  session: T,
  adjustment: SessionAdjustment | null | undefined,
): T {
  if (!adjustment) return session;
  const progress =
    session.content.modality === 'RUNNING' ? Math.max(1, adjustment.progress?.factor ?? 1) : 1;
  const factor = progress * (adjustment.shorten?.factor ?? 1);
  return {
    ...session,
    content: applyAdjustment(session.content, adjustment),
    minutes: adjustment.shorten?.targetMinutes ?? Math.round(session.minutes * progress),
    load: Math.round(session.load * factor),
  };
}

export function applyAdjustment(
  content: SessionContent,
  adjustment: SessionAdjustment | null | undefined,
): SessionContent {
  if (!adjustment) return content;
  let result = content;

  if (result.modality === 'STRENGTH' && adjustment.substitutions?.length) {
    const swaps = new Map(adjustment.substitutions.map((s) => [s.fromExerciseId, s]));
    result = {
      ...result,
      exercises: result.exercises.map((exercise) => {
        const swap = swaps.get(exercise.exerciseId);
        return swap ? { ...exercise, exerciseId: swap.toExerciseId, name: swap.toName } : exercise;
      }),
    };
  }

  const progress = adjustment.progress?.factor;
  if (progress !== undefined && progress > 1 && result.modality === 'RUNNING') {
    result = scaleRunningVolume(result, progress);
  }

  const factor = adjustment.shorten?.factor;
  if (factor === undefined || factor >= 1) return result;

  switch (result.modality) {
    case 'STRENGTH': {
      const keep = Math.max(1, Math.ceil(result.exercises.length * Math.sqrt(factor)));
      return {
        ...result,
        exercises: result.exercises.slice(0, keep).map((exercise) => ({
          ...exercise,
          sets: Math.max(1, Math.round(exercise.sets * Math.sqrt(factor))),
        })),
      };
    }
    case 'RUNNING':
      return {
        ...result,
        segments: result.segments.map((segment) => {
          if (KEEP_WHOLE.includes(segment.type)) return segment;
          if (segment.repeat && segment.repeat > 1) {
            return { ...segment, repeat: Math.max(1, Math.round(segment.repeat * factor)) };
          }
          return segment.distanceMeters !== undefined
            ? {
                ...segment,
                distanceMeters: Math.max(
                  50,
                  Math.round((segment.distanceMeters * factor) / 50) * 50,
                ),
              }
            : {
                ...segment,
                durationSeconds: Math.max(10, Math.round((segment.durationSeconds ?? 0) * factor)),
              };
        }),
      };
    case 'HYROX':
      return {
        ...result,
        rounds: Math.max(1, Math.round(result.rounds * factor)),
        blocks:
          result.rounds === 1
            ? result.blocks.slice(0, Math.max(2, Math.ceil(result.blocks.length * factor)))
            : result.blocks,
      };
    case 'EXTERNAL_SPORT':
      return {
        ...result,
        plannedMinutes: Math.max(10, Math.round(result.plannedMinutes * factor)),
      };
  }
}
