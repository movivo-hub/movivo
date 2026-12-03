'use client';

import {
  HYROX_STATION_LABELS,
  RUNNING_SESSION_KIND_LABELS,
  type EnduranceTarget,
  type HyroxBlock,
  type HyroxSessionContent,
  type HyroxStation,
  type IntensityZone,
  type PlanSession,
  type RunningSegment,
  type RunningSessionContent,
} from '@movivo/shared';
import { Plus, Trash2 } from 'lucide-react';

import { SEGMENT_LABEL } from '@/lib/protocol-format';
import { cn } from '@/lib/utils';

import { FOCUS_RING, ICON_BUTTON } from './control-center-table';
import { NumField, SelectField } from './plan-fields';

const ZONES: readonly { value: IntensityZone; label: string }[] = [
  { value: 'Z1', label: 'Z1 · muito leve' },
  { value: 'Z2', label: 'Z2 · leve' },
  { value: 'Z3', label: 'Z3 · moderada' },
  { value: 'Z4', label: 'Z4 · forte' },
  { value: 'Z5', label: 'Z5 · máxima' },
];

const TERRAINS = [
  { value: 'ANY', label: 'Qualquer' },
  { value: 'FLAT', label: 'Plano' },
  { value: 'HILLS', label: 'Com subidas' },
  { value: 'TRACK', label: 'Pista' },
  { value: 'TREADMILL', label: 'Esteira' },
  { value: 'TRAIL', label: 'Trilha' },
  { value: 'SAND', label: 'Areia' },
] as const;

const HYROX_KINDS = [
  { value: 'STATION_SKILL', label: 'Técnica das estações' },
  { value: 'STATION_STRENGTH', label: 'Força para as estações' },
  { value: 'COMPROMISED_RUNNING', label: 'Corrida comprometida' },
  { value: 'ENGINE', label: 'Condicionamento' },
  { value: 'SIMULATION', label: 'Simulado' },
] as const;

const SEGMENT_TYPES = (Object.keys(SEGMENT_LABEL) as RunningSegment['type'][]).map((value) => ({
  value,
  label: SEGMENT_LABEL[value],
}));
const RUNNING_KINDS = (
  Object.keys(RUNNING_SESSION_KIND_LABELS) as RunningSessionContent['kind'][]
).map((value) => ({ value, label: RUNNING_SESSION_KIND_LABELS[value] }));
const STATIONS = (Object.keys(HYROX_STATION_LABELS) as HyroxStation[]).map((value) => ({
  value,
  label: HYROX_STATION_LABELS[value],
}));

const MEASURE = [
  { value: 'TIME', label: 'Duração (min)' },
  { value: 'DISTANCE', label: 'Distância (m)' },
] as const;
type Measure = (typeof MEASURE)[number]['value'];

const zoneOf = (target: EnduranceTarget | undefined): IntensityZone | 'CUSTOM' =>
  target?.by === 'ZONE' ? target.zone : target ? 'CUSTOM' : 'Z2';

const ROW = 'grid grid-cols-2 gap-2 rounded-lg border border-border p-2.5 @2xl:items-end';
const ADD = cn(
  FOCUS_RING,
  'flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-input text-label font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-50 lg:min-h-10',
);

function ZoneField({
  target,
  ariaLabel,
  onChange,
}: {
  target: EnduranceTarget | undefined;
  ariaLabel: string;
  onChange: (target: EnduranceTarget) => void;
}) {
  const zone = zoneOf(target);
  return (
    <SelectField
      label="Intensidade"
      ariaLabel={ariaLabel}
      value={zone}
      options={
        zone === 'CUSTOM' ? [{ value: 'CUSTOM', label: 'Alvo personalizado' }, ...ZONES] : ZONES
      }
      onChange={(value) => {
        if (value !== 'CUSTOM') onChange({ by: 'ZONE', zone: value });
      }}
    />
  );
}

function RunningEditor({
  session,
  content,
  onSession,
}: {
  session: PlanSession;
  content: RunningSessionContent;
  onSession: (session: PlanSession) => void;
}) {
  const set = (next: Partial<RunningSessionContent>) =>
    onSession({ ...session, content: { ...content, ...next } });
  const setSegment = (index: number, segment: RunningSegment) =>
    set({ segments: content.segments.map((s, i) => (i === index ? segment : s)) });

  return (
    <div className="space-y-3 p-3 @xl:p-4">
      <div className="grid grid-cols-2 gap-2">
        <SelectField
          label="Tipo de treino"
          ariaLabel={`Tipo de treino da sessão ${session.title}`}
          value={content.kind}
          options={RUNNING_KINDS}
          onChange={(kind) => set({ kind, workoutType: undefined })}
        />
        <SelectField
          label="Terreno"
          ariaLabel={`Terreno da sessão ${session.title}`}
          value={content.terrain}
          options={TERRAINS}
          onChange={(terrain) => set({ terrain })}
        />
      </div>
      <ol className="space-y-2" aria-label={`Trechos da sessão ${session.title}`}>
        {content.segments.map((segment, index) => {
          const measure: Measure = segment.distanceMeters !== undefined ? 'DISTANCE' : 'TIME';
          const name = `trecho ${index + 1} (${SEGMENT_LABEL[segment.type]})`;
          return (
            <li
              key={index}
              className={cn(ROW, '@2xl:grid-cols-[1.3fr_0.7fr_1.2fr_1fr_1.3fr_auto]')}
            >
              <SelectField
                label="Trecho"
                ariaLabel={`Tipo do ${name}`}
                value={segment.type}
                options={SEGMENT_TYPES}
                onChange={(type) => setSegment(index, { ...segment, type })}
              />
              <NumField
                label="Vezes"
                ariaLabel={`Repetições do ${name}`}
                value={segment.repeat ?? 1}
                min={1}
                max={40}
                onChange={(value) =>
                  setSegment(index, {
                    ...segment,
                    repeat: value && value > 1 ? value : undefined,
                  })
                }
              />
              <SelectField
                label="Medida"
                ariaLabel={`Medida do ${name}`}
                value={measure}
                options={MEASURE}
                onChange={(next) => {
                  const { distanceMeters: _d, durationSeconds: _t, ...rest } = segment;
                  setSegment(
                    index,
                    next === 'DISTANCE'
                      ? { ...rest, distanceMeters: 1_000 }
                      : { ...rest, durationSeconds: 600 },
                  );
                }}
              />
              {measure === 'DISTANCE' ? (
                <NumField
                  label="Metros"
                  ariaLabel={`Distância em metros do ${name}`}
                  value={segment.distanceMeters}
                  min={50}
                  max={50_000}
                  step={50}
                  onChange={(value) =>
                    setSegment(index, { ...segment, distanceMeters: value ?? 50 })
                  }
                />
              ) : (
                <NumField
                  label="Minutos"
                  ariaLabel={`Duração em minutos do ${name}`}
                  value={
                    segment.durationSeconds !== undefined
                      ? Math.round(segment.durationSeconds / 60)
                      : undefined
                  }
                  min={1}
                  max={240}
                  onChange={(value) =>
                    setSegment(index, { ...segment, durationSeconds: (value ?? 1) * 60 })
                  }
                />
              )}
              <ZoneField
                target={segment.target}
                ariaLabel={`Intensidade do ${name}`}
                onChange={(target) =>
                  setSegment(index, { ...segment, target, paceReference: undefined })
                }
              />
              <button
                type="button"
                aria-label={`Remover ${name}`}
                disabled={content.segments.length <= 1}
                onClick={() => set({ segments: content.segments.filter((_, i) => i !== index) })}
                className={cn(ICON_BUTTON, 'justify-self-end')}
              >
                <Trash2 aria-hidden="true" className="size-4" />
              </button>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        disabled={content.segments.length >= 20}
        onClick={() =>
          set({
            segments: [
              ...content.segments,
              { type: 'STEADY', durationSeconds: 600, target: { by: 'ZONE', zone: 'Z2' } },
            ],
          })
        }
        className={ADD}
      >
        <Plus aria-hidden="true" className="size-4" />
        Adicionar trecho
      </button>
    </div>
  );
}

const BLOCK_TYPES = [
  { value: 'RUN', label: 'Corrida' },
  { value: 'STATION', label: 'Estação' },
  { value: 'REST', label: 'Descanso' },
] as const;

const STATION_MEASURES = [
  { value: 'DISTANCE', label: 'Distância (m)' },
  { value: 'REPS', label: 'Repetições' },
  { value: 'TIME', label: 'Duração (s)' },
] as const;
type StationMeasure = (typeof STATION_MEASURES)[number]['value'];

function blockOfType(type: HyroxBlock['type']): HyroxBlock {
  if (type === 'RUN') return { type, distanceMeters: 1_000, target: { by: 'ZONE', zone: 'Z2' } };
  if (type === 'STATION') return { type, station: 'SKIERG', distanceMeters: 500 };
  return { type, durationSeconds: 90 };
}

function blockName(block: HyroxBlock, index: number): string {
  const what =
    block.type === 'RUN'
      ? 'corrida'
      : block.type === 'STATION'
        ? HYROX_STATION_LABELS[block.station]
        : 'descanso';
  return `bloco ${index + 1} (${what})`;
}

function HyroxEditor({
  session,
  content,
  onSession,
}: {
  session: PlanSession;
  content: HyroxSessionContent;
  onSession: (session: PlanSession) => void;
}) {
  const set = (next: Partial<HyroxSessionContent>) =>
    onSession({ ...session, content: { ...content, ...next } });
  const setBlock = (index: number, block: HyroxBlock) =>
    set({ blocks: content.blocks.map((b, i) => (i === index ? block : b)) });

  return (
    <div className="space-y-3 p-3 @xl:p-4">
      <div className="grid grid-cols-2 gap-2">
        <SelectField
          label="Tipo de sessão"
          ariaLabel={`Tipo da sessão ${session.title}`}
          value={content.kind}
          options={HYROX_KINDS}
          onChange={(kind) => set({ kind })}
        />
        <NumField
          label="Voltas"
          ariaLabel={`Voltas do circuito da sessão ${session.title}`}
          value={content.rounds}
          min={1}
          max={10}
          onChange={(rounds) => set({ rounds: rounds ?? 1 })}
        />
      </div>
      <ol className="space-y-2" aria-label={`Blocos da sessão ${session.title}`}>
        {content.blocks.map((block, index) => {
          const name = blockName(block, index);
          const stationMeasure: StationMeasure | null =
            block.type !== 'STATION'
              ? null
              : block.distanceMeters !== undefined
                ? 'DISTANCE'
                : block.reps !== undefined
                  ? 'REPS'
                  : 'TIME';
          return (
            <li key={index} className={cn(ROW, '@2xl:grid-cols-[1fr_1.4fr_1.2fr_1fr_1fr_auto]')}>
              <SelectField
                label="Bloco"
                ariaLabel={`Tipo do ${name}`}
                value={block.type}
                options={BLOCK_TYPES}
                onChange={(type) => {
                  if (type !== block.type) setBlock(index, blockOfType(type));
                }}
              />
              {block.type === 'RUN' ? (
                <>
                  <NumField
                    label="Metros"
                    ariaLabel={`Distância em metros do ${name}`}
                    value={block.distanceMeters}
                    min={100}
                    max={10_000}
                    step={100}
                    onChange={(value) =>
                      setBlock(index, { ...block, distanceMeters: value ?? 100 })
                    }
                  />
                  <ZoneField
                    target={block.target}
                    ariaLabel={`Intensidade do ${name}`}
                    onChange={(target) =>
                      setBlock(index, { ...block, target, paceReference: undefined })
                    }
                  />
                </>
              ) : block.type === 'STATION' ? (
                <>
                  <SelectField
                    label="Estação"
                    ariaLabel={`Estação do ${name}`}
                    value={block.station}
                    options={STATIONS}
                    onChange={(station) => setBlock(index, { ...block, station })}
                  />
                  <SelectField
                    label="Medida"
                    ariaLabel={`Medida do ${name}`}
                    value={stationMeasure ?? 'DISTANCE'}
                    options={STATION_MEASURES}
                    onChange={(measure) => {
                      const { distanceMeters: _d, reps: _r, durationSeconds: _t, ...rest } = block;
                      setBlock(
                        index,
                        measure === 'DISTANCE'
                          ? { ...rest, distanceMeters: 100 }
                          : measure === 'REPS'
                            ? { ...rest, reps: 20 }
                            : { ...rest, durationSeconds: 60 },
                      );
                    }}
                  />
                  <NumField
                    label={
                      stationMeasure === 'DISTANCE'
                        ? 'Metros'
                        : stationMeasure === 'REPS'
                          ? 'Repetições'
                          : 'Segundos'
                    }
                    ariaLabel={`Volume do ${name}`}
                    value={block.distanceMeters ?? block.reps ?? block.durationSeconds}
                    min={stationMeasure === 'DISTANCE' ? 5 : stationMeasure === 'REPS' ? 1 : 10}
                    max={
                      stationMeasure === 'DISTANCE'
                        ? 5_000
                        : stationMeasure === 'REPS'
                          ? 300
                          : 3_600
                    }
                    onChange={(value) =>
                      setBlock(
                        index,
                        stationMeasure === 'DISTANCE'
                          ? { ...block, distanceMeters: value ?? 5 }
                          : stationMeasure === 'REPS'
                            ? { ...block, reps: value ?? 1 }
                            : { ...block, durationSeconds: value ?? 10 },
                      )
                    }
                  />
                </>
              ) : (
                <NumField
                  className="col-span-1 @2xl:col-span-3"
                  label="Segundos"
                  ariaLabel={`Duração em segundos do ${name}`}
                  value={block.durationSeconds}
                  min={10}
                  max={900}
                  step={10}
                  onChange={(value) => setBlock(index, { ...block, durationSeconds: value ?? 10 })}
                />
              )}
              <button
                type="button"
                aria-label={`Remover ${name}`}
                disabled={content.blocks.length <= 1}
                onClick={() => set({ blocks: content.blocks.filter((_, i) => i !== index) })}
                className={cn(ICON_BUTTON, 'justify-self-end')}
              >
                <Trash2 aria-hidden="true" className="size-4" />
              </button>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        disabled={content.blocks.length >= 24}
        onClick={() => set({ blocks: [...content.blocks, blockOfType('STATION')] })}
        className={ADD}
      >
        <Plus aria-hidden="true" className="size-4" />
        Adicionar bloco
      </button>
    </div>
  );
}

export function EnduranceEditor({
  session,
  onSession,
}: {
  session: PlanSession;
  onSession: (session: PlanSession) => void;
}) {
  const { content } = session;
  if (content.modality === 'RUNNING') {
    return <RunningEditor session={session} content={content} onSession={onSession} />;
  }
  if (content.modality === 'HYROX') {
    return <HyroxEditor session={session} content={content} onSession={onSession} />;
  }
  return null;
}
