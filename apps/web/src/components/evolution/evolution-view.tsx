'use client';

import {
  HYROX_STATION_LABELS,
  MEASUREMENT_LABELS,
  MEASUREMENT_UNITS,
  type MeasurementKind,
  type PredictionConfidence,
  type StreakDayState,
  type StudentPredictions,
  type StudentProgress,
} from '@movivo/shared';
import {
  CalendarDays,
  Check,
  ChevronDown,
  Dumbbell,
  Footprints,
  Gauge,
  Moon,
  Ruler,
  Target,
  Timer,
  Trophy,
  X,
  type LucideIcon,
} from 'lucide-react';
import Image from 'next/image';
import { useCallback, useEffect, useState, type ReactNode } from 'react';

import { StudentAlert, StudentGreeting, StudentShell } from '@/components/training/student-nav';
import { useTrainingApi } from '@/components/training/training-api-context';
import { Button } from '@/components/ui/button';
import type { EvolutionView as Evolution } from '@/lib/checkin-api';
import { TrainingApiError } from '@/lib/training-api';

const FORMAT = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'UTC',
});
const shortDate = (iso: string) => FORMAT.format(new Date(`${iso}T00:00:00Z`));
const number = (n: number, digits = 1) =>
  n.toLocaleString('pt-BR', { maximumFractionDigits: digits });

function clock(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

function Delta({ value, unit, better }: { value: number; unit: string; better: 'up' | 'down' }) {
  if (Math.abs(value) < 0.05) return <span className="text-muted-foreground">mantido</span>;
  const good = better === 'up' ? value > 0 : value < 0;
  return (
    <span className={`font-bold ${good ? 'text-emerald-700' : 'text-destructive'}`}>
      {value > 0 ? '+' : '−'}
      {number(Math.abs(value))} {unit}
    </span>
  );
}

const MEASURE_KINDS: MeasurementKind[] = ['WEIGHT', 'WAIST', 'HIP', 'ARM', 'THIGH'];

function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const height = 32;
  const points = values.map((v, i) => [
    (i / (values.length - 1)) * 100,
    height - 4 - ((v - min) / span) * (height - 8),
  ]);
  const last = points[points.length - 1] ?? [0, 0];
  return (
    <div role="img" aria-label={label} className="relative h-10 w-full">
      <svg
        aria-hidden="true"
        viewBox={`0 0 100 ${height}`}
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full overflow-visible"
      >
        <polyline
          points={points.map(([x, y]) => `${x},${y}`).join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          className="text-verde-pulso"
        />
      </svg>
      <span
        aria-hidden="true"
        className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-petroleo ring-2 ring-card"
        style={{ left: `${last[0]}%`, top: `${((last[1] ?? 0) / height) * 100}%` }}
      />
    </div>
  );
}

const EYEBROW =
  'truncate text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase';
const PANEL = 'flex flex-col gap-3 rounded-2xl border border-border p-4 sm:p-5';

function Card({
  label,
  title,
  icon,
  description,
  children,
}: {
  label: string;
  title: string;
  icon?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className="flex flex-col gap-4 rounded-3xl bg-card p-5 shadow-sm sm:p-6"
    >
      <div className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 text-h3 font-extrabold text-foreground">
          {icon}
          {title}
        </h2>
        {description ? <p className="text-label text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

function tileLayout(count: number): { columns: string; spanLast: boolean } {
  const mobile = count % 2 === 0 ? 'grid-cols-2' : 'grid-cols-1';
  const desktop =
    count === 1 ? 'sm:grid-cols-1' : count % 3 === 0 ? 'sm:grid-cols-3' : 'sm:grid-cols-2';
  return {
    columns: `${mobile} ${desktop}`,
    spanLast: count > 1 && count % 2 === 1 && count % 3 !== 0,
  };
}

function TileGrid<T>({
  items,
  keyOf,
  label,
  columns,
  wide,
  children,
}: {
  items: readonly T[];
  keyOf: (item: T) => string;
  label?: string;
  columns?: string;
  wide?: (item: T) => boolean;
  children: (item: T) => ReactNode;
}) {
  const regular = wide ? items.filter((item) => !wide(item)) : items;
  const layout = tileLayout(regular.length);
  const lastRegular = regular[regular.length - 1];
  return (
    <ul
      aria-label={label}
      className={`grid auto-rows-fr gap-px overflow-hidden rounded-2xl border border-border bg-border ${columns ?? layout.columns}`}
    >
      {items.map((item) => {
        const span = wide?.(item)
          ? 'col-span-full'
          : !columns && layout.spanLast && item === lastRegular
            ? 'sm:col-span-2'
            : '';
        return (
          <li
            key={keyOf(item)}
            className={`flex min-w-0 flex-col gap-1 bg-card p-3.5 sm:p-5 ${span}`}
          >
            {children(item)}
          </li>
        );
      })}
    </ul>
  );
}

function TileValue({
  children,
  unit,
  compact = false,
}: {
  children: ReactNode;
  unit?: string;
  compact?: boolean;
}) {
  return (
    <span
      className={`font-bold tracking-tight whitespace-nowrap text-foreground tabular-nums ${compact ? 'text-lg sm:text-2xl' : 'text-xl sm:text-2xl'}`}
    >
      {children}
      {unit ? (
        <>
          {unit === '%' ? '' : ' '}
          <span className="text-label font-semibold text-muted-foreground sm:text-body">
            {unit}
          </span>
        </>
      ) : null}
    </span>
  );
}

function TileCaption({ children, bottom = false }: { children: ReactNode; bottom?: boolean }) {
  return (
    <span className={`text-label text-muted-foreground ${bottom ? 'mt-auto pt-2' : ''}`}>
      {children}
    </span>
  );
}

function recordParts(label: string): { kind: string; subject: string | null } {
  const [kind = label, ...rest] = label.split(' · ');
  return { kind, subject: rest.length > 0 ? rest.join(' · ') : null };
}

function RecordGrid({ records }: { records: StudentProgress['records'] }) {
  return (
    <TileGrid items={records} keyOf={(record) => record.label}>
      {(record) => {
        const { kind, subject } = recordParts(record.label);
        const [main, reps] = record.value.split(' × ');
        return (
          <>
            <span className={EYEBROW}>{kind}</span>
            <TileValue unit={reps ? `× ${reps}` : undefined}>{main}</TileValue>
            {subject ? (
              <span className="line-clamp-2 text-label hyphens-auto text-foreground [overflow-wrap:anywhere]">
                {subject}
              </span>
            ) : null}
            <TileCaption bottom>
              <time dateTime={record.date}>{shortDate(record.date)}</time>
            </TileCaption>
          </>
        );
      }}
    </TileGrid>
  );
}

type Stat = { label: string; value: string; unit?: string };

function StatGrid({ stats }: { stats: Stat[] }) {
  return (
    <TileGrid items={stats} keyOf={(stat) => stat.label} columns="grid-cols-3">
      {(stat) => (
        <>
          <span className={EYEBROW}>{stat.label}</span>
          <TileValue unit={stat.unit} compact>
            {stat.value}
          </TileValue>
        </>
      )}
    </TileGrid>
  );
}

type Bar = { date: string; value: number; display: string; description: string };

function WeekBars({ label, total, bars }: { label: string; total: string; bars: Bar[] }) {
  const max = Math.max(1, ...bars.map((bar) => bar.value));
  return (
    <div role="region" aria-label={label} className={PANEL}>
      <div className="flex items-baseline justify-between gap-3">
        <p className={EYEBROW}>{label}</p>
        <span className="shrink-0 text-label text-muted-foreground tabular-nums">{total}</span>
      </div>
      <ul
        aria-label={label}
        className="grid h-28 items-end gap-1.5 sm:gap-3"
        style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}
      >
        {bars.map((bar, index) => {
          const current = index === bars.length - 1;
          return (
            <li
              key={bar.date}
              className="flex h-full min-w-0 flex-col items-center justify-end gap-1.5"
            >
              <span className="text-[0.6875rem] font-medium text-muted-foreground tabular-nums">
                {bar.value > 0 ? bar.display : ''}
              </span>
              <div
                role="img"
                aria-label={bar.description}
                className={`w-full max-w-10 rounded-md ${bar.value === 0 ? 'bg-border' : current ? 'bg-verde-pulso' : 'bg-petroleo/80'}`}
                style={{
                  height: bar.value === 0 ? '2px' : `${Math.max(6, (bar.value / max) * 64)}px`,
                }}
              />
              <span
                className={`text-[0.625rem] tabular-nums ${current ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}
              >
                {shortDate(bar.date)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Trend({
  label,
  children,
  values,
  description,
}: {
  label: string;
  children: ReactNode;
  values: number[];
  description: string;
}) {
  return (
    <div className={PANEL}>
      <p className={EYEBROW}>{label}</p>
      <p className="text-label text-foreground tabular-nums">{children}</p>
      <Sparkline values={values} label={description} />
    </div>
  );
}

const STREAK_DAY: Record<StreakDayState, { label: string; className: string; icon?: LucideIcon }> =
  {
    DONE: { label: 'treinou', className: 'bg-verde-pulso text-petroleo', icon: Dumbbell },
    REST: { label: 'descanso', className: 'bg-white/12 text-white/70', icon: Moon },
    MISSED: {
      label: 'treino não feito',
      className: 'border-[1.5px] border-coral/80 text-coral',
      icon: X,
    },
    PENDING: { label: 'hoje, em aberto', className: 'border-[1.5px] border-verde-pulso' },
    FUTURE: { label: 'ainda não chegou', className: 'bg-white/[0.04]' },
  };

function StreakDot({ state, size }: { state: StreakDayState; size: string }) {
  const { className, icon: Icon } = STREAK_DAY[state];
  return (
    <span className={`grid place-items-center rounded-full ${size} ${className}`}>
      {Icon ? <Icon aria-hidden="true" strokeWidth={2.25} className="size-[56%]" /> : null}
    </span>
  );
}

const STREAK_LEGEND: ReadonlyArray<{ state: StreakDayState; text: string }> = [
  { state: 'DONE', text: 'treinou' },
  { state: 'REST', text: 'descanso' },
  { state: 'MISSED', text: 'não feito' },
];

const WEEKDAYS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];

function StreakCard({ streak }: { streak: StudentProgress['streak'] }) {
  const today = streak.days.find((d) => d.state === 'PENDING' || d.state === 'FUTURE');
  const restToday =
    !streak.activeToday && streak.days.filter((d) => d.state !== 'FUTURE').at(-1)?.state === 'REST';
  const message = streak.activeToday
    ? 'Constância de hoje garantida. Bora manter!'
    : restToday
      ? 'Hoje é dia de descanso: sua constância está protegida.'
      : today?.state === 'PENDING'
        ? 'Treine hoje para a sua constância seguir crescendo.'
        : 'Cada treino feito acende um dia.';
  return (
    <section
      aria-label="Constância"
      className="flex flex-col gap-5 overflow-hidden rounded-3xl bg-petroleo p-5 text-white shadow-sm sm:p-6"
    >
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <p className="flex items-center gap-2 text-label font-bold tracking-widest text-verde-pulso uppercase">
            <Image
              src="/brand/movivo-symbol.svg"
              alt=""
              width={22}
              height={17}
              className="h-[17px] w-[22px]"
            />
            Constância
          </p>
          <p className="text-[2.5rem] leading-none font-extrabold tabular-nums">
            {streak.current}{' '}
            <span className="font-sans text-body font-normal text-white/70">
              {streak.current === 1 ? 'dia ativo' : 'dias ativos'}
            </span>
          </p>
        </div>
        <p className="shrink-0 text-right text-label text-white/60">
          Recorde
          <span className="block text-body font-bold text-white tabular-nums">
            {streak.best} {streak.best === 1 ? 'dia' : 'dias'}
          </span>
        </p>
      </div>
      <p className="text-label text-white/80">{message}</p>
      <div className="w-full">
        <div className="grid grid-cols-7 text-center" aria-hidden="true">
          {WEEKDAYS.map((d, i) => (
            <span key={i} className="text-[0.6875rem] font-semibold text-white/40">
              {d}
            </span>
          ))}
        </div>
        <ol
          aria-label="Dias das últimas 4 semanas"
          className="mt-2 grid grid-cols-7 justify-items-center gap-y-2 sm:gap-y-3"
        >
          {streak.days.map((day) => {
            const style = STREAK_DAY[day.state];
            return (
              <li
                key={day.date}
                title={`${shortDate(day.date)}: ${style.label}`}
                aria-label={`${shortDate(day.date)}: ${style.label}`}
                className="grid size-9 place-items-center sm:size-11"
              >
                <StreakDot state={day.state} size="size-full" />
              </li>
            );
          })}
        </ol>
      </div>
      <ul
        className="flex flex-wrap gap-x-4 gap-y-1.5 border-t border-white/10 pt-4 text-label text-white/60"
        aria-hidden="true"
      >
        {STREAK_LEGEND.map(({ state, text }) => (
          <li key={state} className="flex items-center gap-1.5">
            <StreakDot state={state} size="size-4" />
            {text}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ends(values: readonly number[]): { first: number; last: number } | null {
  const first = values[0];
  const last = values[values.length - 1];
  if (values.length < 2 || first === undefined || last === undefined) return null;
  return { first, last };
}

function StrengthCard({ strength }: { strength: StudentProgress['strength'] }) {
  return (
    <Card
      label="Força"
      title="Força"
      icon={<Dumbbell size={20} className="text-verde-pulso" aria-hidden="true" />}
      description="A série mais pesada de cada treino e o 1RM estimado (a carga que você levantaria uma vez)."
    >
      <TileGrid items={strength} keyOf={(exercise) => exercise.exerciseId}>
        {(exercise) => {
          const first = exercise.points[0];
          const last = exercise.points[exercise.points.length - 1];
          const e1rm = exercise.points.map((p) => p.e1rmKg).filter((v): v is number => v !== null);
          const evolved = exercise.points.length > 1 && first?.topLoadKg && last?.topLoadKg;
          return (
            <>
              <h3 className="line-clamp-2 text-label font-semibold hyphens-auto text-foreground [overflow-wrap:anywhere]">
                {exercise.name}
              </h3>
              {last?.topLoadKg ? (
                <TileValue unit={last.reps ? `× ${last.reps}` : undefined}>
                  {number(last.topLoadKg)} kg
                </TileValue>
              ) : null}
              <TileCaption>
                {evolved && first?.topLoadKg && last?.topLoadKg ? (
                  <>
                    <Delta value={last.topLoadKg - first.topLoadKg} unit="kg" better="up" /> desde{' '}
                    {number(first.topLoadKg)} kg
                  </>
                ) : (
                  `${exercise.sessions} ${exercise.sessions === 1 ? 'treino' : 'treinos'}`
                )}
              </TileCaption>
              {e1rm.length > 1 ? (
                <TileCaption>
                  1RM estimado: {number(e1rm[0] ?? 0)} → {number(e1rm[e1rm.length - 1] ?? 0)} kg
                </TileCaption>
              ) : null}
              <div className="mt-auto pt-2">
                <Sparkline
                  values={e1rm.length > 1 ? e1rm : exercise.points.map((p) => p.topLoadKg ?? 0)}
                  label={`Evolução de ${exercise.name}`}
                />
              </div>
            </>
          );
        }}
      </TileGrid>
    </Card>
  );
}

function RunningCard({ running }: { running: NonNullable<StudentProgress['running']> }) {
  const paces = running.points
    .map((p) => p.paceSecondsPerKm)
    .filter((v): v is number => v !== null);
  const hrs = running.points.map((p) => p.avgHeartRate).filter((v): v is number => v !== null);
  const pace = ends(paces);
  const totalKm = running.weeks.reduce((sum, w) => sum + w.km, 0);
  return (
    <Card
      label="Corrida"
      title="Corrida"
      icon={<Footprints size={20} className="text-verde-pulso" aria-hidden="true" />}
    >
      <StatGrid
        stats={[
          { label: 'Total', value: number(running.totalKm), unit: 'km' },
          { label: 'Mais longa', value: number(running.longestKm), unit: 'km' },
          running.bestPaceSecondsPerKm
            ? { label: 'Ritmo', value: clock(running.bestPaceSecondsPerKm), unit: '/km' }
            : { label: 'Ritmo', value: '—' },
        ]}
      />
      {pace ? (
        <Trend
          label="Ritmo médio"
          values={paces.map((p) => -p)}
          description="Evolução do ritmo médio"
        >
          {clock(pace.first)} → <strong className="font-semibold">{clock(pace.last)} /km</strong>{' '}
          <Delta value={pace.last - pace.first} unit="s/km" better="down" />
        </Trend>
      ) : null}
      {hrs.length > 1 ? (
        <p className="text-label text-muted-foreground">
          FC média nas corridas: {hrs[0]} → {hrs[hrs.length - 1]} bpm. Correr no mesmo ritmo com o
          coração mais calmo é sinal de resistência.
        </p>
      ) : null}
      <WeekBars
        label="Quilômetros por semana"
        total={`${number(totalKm)} km`}
        bars={running.weeks.map((w) => ({
          date: w.weekStart,
          value: w.km,
          display: number(w.km, 0),
          description: `${number(w.km)} km na semana de ${shortDate(w.weekStart)}`,
        }))}
      />
    </Card>
  );
}

function HyroxCard({ hyrox }: { hyrox: NonNullable<StudentProgress['hyrox']> }) {
  const totals = hyrox.points.map((p) => p.totalSeconds).filter((v): v is number => v !== null);
  const total = ends(totals);
  return (
    <Card
      label="HYROX"
      title="HYROX"
      icon={<Timer size={20} className="text-verde-pulso" aria-hidden="true" />}
    >
      {total ? (
        <Trend
          label="Tempo total"
          values={totals.map((t) => -t)}
          description="Evolução do tempo total no HYROX"
        >
          {clock(total.first)} → <strong className="font-semibold">{clock(total.last)}</strong>{' '}
          <Delta value={(total.last - total.first) / 60} unit="min" better="down" />
        </Trend>
      ) : (
        <p className="text-label text-muted-foreground">
          {hyrox.sessions} {hyrox.sessions === 1 ? 'sessão registrada' : 'sessões registradas'}.
        </p>
      )}
      {hyrox.stations.length > 0 ? (
        <ul
          aria-label="Estações"
          className="flex flex-col divide-y divide-border rounded-2xl border border-border"
        >
          {hyrox.stations.map((s) => (
            <li
              key={s.station}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 sm:px-5"
            >
              <span className="text-label font-semibold text-foreground">
                {HYROX_STATION_LABELS[s.station]}
              </span>
              <span className="text-label text-muted-foreground tabular-nums">
                {clock(s.firstSeconds)} →{' '}
                <strong className="font-semibold text-foreground">{clock(s.bestSeconds)}</strong>{' '}
                <Delta value={s.bestSeconds - s.firstSeconds} unit="s" better="down" />
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

const RACE_LABELS: Record<StudentPredictions['running'][number]['race'], string> = {
  '5K': '5 km',
  '10K': '10 km',
  HALF: 'Meia (21 km)',
  MARATHON: 'Maratona (42 km)',
};

const CONFIDENCE: Record<PredictionConfidence, { label: string; dot: string }> = {
  HIGH: { label: 'confiável', dot: 'bg-verde-pulso' },
  MEDIUM: { label: 'aproximada', dot: 'bg-amber-400' },
  LOW: { label: 'só um norte', dot: 'bg-coral' },
};

function ConfidenceChip({ value }: { value: PredictionConfidence }) {
  const chip = CONFIDENCE[value];
  return (
    <span className="inline-flex items-center gap-1.5 text-label text-muted-foreground">
      <span aria-hidden="true" className={`size-1.5 rounded-full ${chip.dot}`} />
      {chip.label}
    </span>
  );
}

type Prediction =
  | { kind: 'race'; race: StudentPredictions['running'][number] }
  | { kind: 'hyrox'; hyrox: NonNullable<StudentPredictions['hyrox']> };

function PredictionsCard({ predictions }: { predictions: StudentPredictions }) {
  const { basedOn, hyrox } = predictions;
  const items: Prediction[] = [
    ...predictions.running.map((race) => ({ kind: 'race' as const, race })),
    ...(hyrox ? [{ kind: 'hyrox' as const, hyrox }] : []),
  ];
  return (
    <Card
      label="Previsões"
      title="Previsões de prova"
      icon={<Gauge size={20} className="text-verde-pulso" aria-hidden="true" />}
      description={
        basedOn
          ? `Estimativa pelo seu melhor treino recente: ${number(basedOn.distanceKm, 2)} km em ${clock(basedOn.seconds)} (${shortDate(basedOn.date)}).`
          : undefined
      }
    >
      <TileGrid
        items={items}
        keyOf={(item) => (item.kind === 'race' ? item.race.race : 'hyrox')}
        wide={(item) => item.kind === 'hyrox'}
      >
        {(item) =>
          item.kind === 'race' ? (
            <>
              <span className={EYEBROW}>{RACE_LABELS[item.race.race]}</span>
              <TileValue>{clock(item.race.seconds)}</TileValue>
              <TileCaption>{clock(item.race.paceSecondsPerKm)} /km</TileCaption>
              <span className="mt-auto pt-2">
                <ConfidenceChip value={item.race.confidence} />
              </span>
            </>
          ) : (
            <>
              <span className={EYEBROW}>Prova HYROX (Open)</span>
              <TileValue>{clock(item.hyrox.seconds)}</TileValue>
              <TileCaption>
                Corrida 8 km {clock(item.hyrox.runSeconds)} · estações{' '}
                {clock(item.hyrox.stationsSeconds)} · trocas {clock(item.hyrox.roxzoneSeconds)}
              </TileCaption>
              <TileCaption>
                {item.hyrox.measuredStations} de 8 estações medidas nos seus treinos; as outras usam
                um tempo de referência.
              </TileCaption>
              <span className="mt-auto pt-2">
                <ConfidenceChip value={item.hyrox.confidence} />
              </span>
            </>
          )
        }
      </TileGrid>
      <p className="text-label text-muted-foreground">
        É uma estimativa, não uma promessa: treinos leves deixam o número mais conservador e provas
        longas pedem treinos longos. Quanto mais você registra, mais certeira ela fica.
      </p>
    </Card>
  );
}

export function EvolutionView() {
  const api = useTrainingApi();
  const [data, setData] = useState<Evolution | null>(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<MeasurementKind>('WAIST');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.getEvolution());
      setError('');
    } catch (caught) {
      setError(
        caught instanceof TrainingApiError && caught.status === 401
          ? 'Abra o link mais recente enviado no seu WhatsApp.'
          : 'Não foi possível carregar sua evolução agora.',
      );
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const parsed = Number(value.replace(',', '.'));
    if (!Number.isFinite(parsed)) return;
    setBusy(true);
    try {
      await api.addMeasurements([
        {
          kind,
          value: parsed,
          method: kind === 'WEIGHT' ? 'SCALE' : 'SELF_TAPE',
          measuredOn: new Date().toISOString().slice(0, 10),
        },
      ]);
      setValue('');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) {
    return (
      <StudentShell current="/evolucao">
        <StudentAlert>{error}</StudentAlert>
      </StudentShell>
    );
  }
  if (!data) {
    return (
      <StudentShell current="/evolucao" busy>
        <p className="py-10 text-center text-muted-foreground">Carregando sua evolução…</p>
      </StudentShell>
    );
  }

  const progress = data.progress;
  const totalSessions = data.weeks.reduce((sum, w) => sum + w.sessions, 0);
  const consistency = progress?.consistency;
  return (
    <StudentShell current="/evolucao">
      <StudentGreeting firstName={data.firstName} title="sua evolução">
        A régua é você: o quanto avançou desde o seu ponto de partida.
      </StudentGreeting>

      {progress ? <StreakCard streak={progress.streak} /> : null}

      <Card
        label="Últimas 4 semanas"
        title="Últimas 4 semanas"
        icon={<CalendarDays size={20} className="text-verde-pulso" aria-hidden="true" />}
      >
        {consistency ? (
          <StatGrid
            stats={[
              consistency.adherencePct === null
                ? { label: 'Do plano', value: '—' }
                : { label: 'Do plano', value: String(consistency.adherencePct), unit: '%' },
              { label: 'Treinos', value: String(consistency.sessions28d) },
              {
                label: 'Tempo',
                value: `${Math.floor(consistency.minutes28d / 60)}h${String(consistency.minutes28d % 60).padStart(2, '0')}`,
              },
            ]}
          />
        ) : null}
        <WeekBars
          label="Treinos por semana"
          total={`${totalSessions} no total`}
          bars={data.weeks.map((w) => ({
            date: w.weekStart,
            value: w.sessions,
            display: String(w.sessions),
            description: `${w.sessions} treino(s) na semana de ${shortDate(w.weekStart)}`,
          }))}
        />
      </Card>

      {progress && progress.records.length > 0 ? (
        <Card
          label="Recordes"
          title="Seus recordes"
          icon={<Trophy size={20} className="text-verde-pulso" aria-hidden="true" />}
        >
          <RecordGrid records={progress.records} />
        </Card>
      ) : null}

      {progress?.predictions && progress.predictions.running.length > 0 ? (
        <PredictionsCard predictions={progress.predictions} />
      ) : null}

      {progress && progress.strength.length > 0 ? (
        <StrengthCard strength={progress.strength} />
      ) : null}
      {progress?.running ? <RunningCard running={progress.running} /> : null}
      {progress?.hyrox ? <HyroxCard hyrox={progress.hyrox} /> : null}

      <Card
        label="Estratégia"
        title="Sua estratégia"
        icon={<Target size={20} className="text-verde-pulso" aria-hidden="true" />}
      >
        <p className="-mt-2 text-body font-semibold text-foreground">
          {data.strategyTitle ?? 'Estamos montando a sua estratégia.'}
        </p>
        {data.tasks.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className={EYEBROW}>Metas</p>
            <ul
              aria-label="Metas"
              className="flex flex-col divide-y divide-border rounded-2xl border border-border"
            >
              {data.tasks.map((t) => {
                const done = t.target > 0 && t.progress >= t.target;
                const pct =
                  t.target > 0 ? Math.min(100, Math.round((t.progress / t.target) * 100)) : 0;
                return (
                  <li
                    key={`${t.title}-${t.windowEnd}`}
                    className="flex flex-col gap-2.5 px-4 py-3.5 sm:px-5"
                  >
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="flex min-w-0 items-center gap-1.5 text-label font-semibold text-foreground">
                        {done ? (
                          <Check
                            size={14}
                            className="shrink-0 text-emerald-700"
                            aria-hidden="true"
                          />
                        ) : null}
                        {t.title}
                      </span>
                      <span className="shrink-0 text-label text-muted-foreground tabular-nums">
                        {t.progress}/{t.target}
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-border">
                      <div
                        className={`h-full rounded-full ${done ? 'bg-verde-pulso' : 'bg-petroleo'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
        {data.milestones.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className={EYEBROW}>Marcos</p>
            <ul
              aria-label="Marcos"
              className="flex flex-col divide-y divide-border rounded-2xl border border-border"
            >
              {data.milestones.map((m) => (
                <li
                  key={m.milestone.description}
                  className="flex items-baseline justify-between gap-4 px-4 py-3.5 sm:px-5"
                >
                  <span className="min-w-0 text-label text-foreground">
                    {m.milestone.description}
                  </span>
                  <span className="shrink-0 text-label text-muted-foreground tabular-nums">
                    até {shortDate(m.dueOn)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>

      <Card
        label="Medidas"
        title="Corpo e medidas"
        icon={<Ruler size={20} className="text-verde-pulso" aria-hidden="true" />}
        description={
          Object.keys(data.measurements).length === 0
            ? 'Opcional, mas ajuda muito: medir de tempos em tempos mostra o que a balança não conta.'
            : undefined
        }
      >
        {Object.keys(data.measurements).length > 0 ? (
          <TileGrid items={Object.entries(data.measurements)} keyOf={([k]) => k}>
            {([k, points]) => {
              const first = points[0];
              const last = points[points.length - 1];
              const unit = MEASUREMENT_UNITS[k as MeasurementKind] ?? '';
              const delta = first && last && points.length > 1 ? last.value - first.value : null;
              const name = MEASUREMENT_LABELS[k as MeasurementKind] ?? k;
              return (
                <>
                  <span className={EYEBROW}>{name}</span>
                  <TileValue unit={unit}>{last?.value.toLocaleString('pt-BR')}</TileValue>
                  {delta !== null && first ? (
                    <TileCaption>
                      {`${delta > 0 ? '+' : ''}${delta.toFixed(1).replace('.', ',')} desde ${shortDate(first.on)}`}
                    </TileCaption>
                  ) : (
                    <TileCaption>primeira medida</TileCaption>
                  )}
                  <div className="mt-auto pt-2">
                    <Sparkline values={points.map((p) => p.value)} label={`Evolução de ${name}`} />
                  </div>
                </>
              );
            }}
          </TileGrid>
        ) : null}
        <form
          onSubmit={save}
          className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
        >
          <label className="flex flex-col gap-1.5 text-label text-muted-foreground">
            Medida
            <span className="relative">
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as MeasurementKind)}
                className="h-11 w-full appearance-none rounded-xl border border-border bg-card pr-10 pl-3 text-body text-foreground outline-none focus-visible:border-petroleo focus-visible:ring-2 focus-visible:ring-ring"
              >
                {MEASURE_KINDS.map((m) => (
                  <option key={m} value={m}>
                    {MEASUREMENT_LABELS[m]}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
            </span>
          </label>
          <label className="flex flex-col gap-1.5 text-label text-muted-foreground">
            Valor ({kind === 'WEIGHT' ? 'kg' : 'cm'})
            <input
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="h-11 w-full rounded-xl border border-border bg-card px-3 text-body text-foreground tabular-nums outline-none focus-visible:border-petroleo focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          <Button
            type="submit"
            disabled={busy || value.trim() === ''}
            className="col-span-2 h-11 rounded-xl bg-petroleo px-6 font-semibold text-white hover:bg-petroleo/85 sm:col-span-1"
          >
            Registrar
          </Button>
        </form>
        {error && (
          <p
            role="alert"
            className="rounded-xl border border-destructive bg-destructive/10 p-3 text-label"
          >
            {error}
          </p>
        )}
      </Card>
    </StudentShell>
  );
}
