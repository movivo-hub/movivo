import {
  externalSportName,
  HYROX_STATION_LABELS,
  paceReferenceParts,
  runningSessionLabel,
  type EnduranceTarget,
  type PaceReference,
  type PlanSession,
} from '@movivo/shared';
import { withoutEmDash } from '../../core/text/punctuation';

export const COLOR = {
  petroleo: '#06302A',
  pulso: '#25E27E',
  coral: '#FF6A3D',
  nevoa: '#F4F7F3',
  grafite: '#14201C',
  musgo: '#5B6B63',
  branco: '#FFFFFF',
} as const;
export const ENERGY_LABELS: Record<string, string> = {
  DEFICIT: 'Déficit moderado de calorias',
  MAINTENANCE: 'Manutenção de calorias',
  SURPLUS: 'Superávit moderado de calorias',
  RECOMPOSITION: 'Recomposição corporal',
  PERFORMANCE_FUELING: 'Calorias para o desempenho',
};
export const SEGMENT_LABELS: Record<string, string> = {
  WARMUP: 'Aquecimento',
  STEADY: 'Contínuo',
  WORK: 'Estímulo',
  RECOVERY: 'Recuperação',
  STRIDES: 'Educativos/acelerações',
  COOLDOWN: 'Desaquecimento',
};
export const TECHNIQUE_LABELS: Record<string, string> = {
  DROP_SET: 'drop-set',
  REST_PAUSE: 'rest-pause',
  CLUSTER_SET: 'cluster',
  SUPERSET: 'superset',
  ISOMETRIC_HOLD: 'isometria',
  CONTROLLED_TEMPO: 'cadência controlada',
  PYRAMID: 'pirâmide',
};

export const PLAN_PDF_KINDS = { treino: 'training', alimentacao: 'nutrition' } as const;
export type PlanPdfKind = keyof typeof PLAN_PDF_KINDS;

export function pdfText(text: string): string {
  const drawable = text.normalize('NFC').replace(/[^\n\x20-\x7E\u00A0-\u00FF–—‘’“”•…]/gu, '');
  return withoutEmDash(drawable)
    .replace(/[ \t]+,/g, ',')
    .trim();
}

export function pace(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
}

export function targetLabel(target: EnduranceTarget): string {
  switch (target.by) {
    case 'ZONE':
      return `zona ${target.zone.slice(1)}`;
    case 'PACE':
      return `ritmo ${pace(target.secondsPerKm.min)}–${pace(target.secondsPerKm.max)}/km`;
    case 'HEART_RATE':
      return `FC ${target.bpm.min}–${target.bpm.max} bpm`;
    case 'RPE':
      return `esforço ${target.rpe.min}–${target.rpe.max}/10`;
  }
}

export function referenceNote(
  reference: PaceReference | undefined,
  target?: EnduranceTarget,
): string {
  if (!reference) return '';
  const { pace: outdoor, treadmill } = paceReferenceParts(reference);
  return target?.by === 'PACE'
    ? ` (esteira ~${treadmill})`
    : ` (ref. ~${outdoor} · esteira ~${treadmill})`;
}

export function volume(distanceMeters?: number, durationSeconds?: number): string {
  if (distanceMeters !== undefined) {
    return distanceMeters >= 1000
      ? `${(distanceMeters / 1000).toLocaleString('pt-BR')} km`
      : `${distanceMeters} m`;
  }
  const seconds = durationSeconds ?? 0;
  return seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
}

export function sessionLines(session: Pick<PlanSession, 'content'>): string[] {
  const { content } = session;
  if (content.modality === 'STRENGTH') {
    return [
      content.focus,
      ...content.exercises.map((e, i) => {
        const amount = e.durationSeconds
          ? `${e.sets} × ${volume(undefined, e.durationSeconds)}`
          : `${e.sets} × ${e.reps ? (e.reps.min === e.reps.max ? e.reps.min : `${e.reps.min}–${e.reps.max}`) : ''} reps`;
        const extras = [
          `descanso ${e.restSeconds} s`,
          e.rir !== undefined ? `${e.rir} rep. em reserva` : null,
          e.technique ? TECHNIQUE_LABELS[e.technique] : null,
          e.group ? `bloco ${e.group}` : null,
        ].filter(Boolean);
        const warmup = e.warmup?.length
          ? ` (aquecimento: ${e.warmup.map((w) => `${w.sets} × ${w.reps ? `${w.reps.min}–${w.reps.max}` : volume(undefined, w.durationSeconds)}`).join(', ')})`
          : '';
        return `${i + 1}. ${e.name}: ${amount} · ${extras.join(' · ')}${warmup}${e.notes ? `. ${e.notes}` : ''}`;
      }),
    ];
  }
  if (content.modality === 'RUNNING') {
    return [
      runningSessionLabel(content),
      ...content.segments.map((s) => {
        const reps = s.repeat && s.repeat > 1 ? `${s.repeat} × ` : '';
        const notes = s.notes ? `. ${s.notes}` : '';
        return `${SEGMENT_LABELS[s.type] ?? s.type}: ${reps}${volume(s.distanceMeters, s.durationSeconds)} · ${targetLabel(s.target)}${referenceNote(s.paceReference, s.target)}${notes}`;
      }),
    ];
  }
  if (content.modality === 'HYROX') {
    return [
      content.rounds > 1 ? `${content.rounds} voltas pelo circuito:` : 'Circuito:',
      ...content.blocks.map((b) => {
        if (b.type === 'RUN') {
          return `Corrida ${volume(b.distanceMeters)} · ${targetLabel(b.target)}${referenceNote(b.paceReference, b.target)}`;
        }
        if (b.type === 'REST') return `Pausa ${volume(undefined, b.durationSeconds)}`;
        const amount = b.reps ? `${b.reps} reps` : volume(b.distanceMeters, b.durationSeconds);
        return `${HYROX_STATION_LABELS[b.station]}: ${amount}${b.loadKg ? ` (${b.loadKg} kg)` : ''}`;
      }),
    ];
  }
  return [
    `${externalSportName(content.sport, content.label)}: ${content.plannedMinutes} min, esforço ~${content.plannedRpe}/10. Você já pratica; o plano se organiza em volta.`,
  ];
}
