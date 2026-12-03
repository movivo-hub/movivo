'use client';

import { ArrowDownRight, ArrowUpRight, Info, Minus, PlugZap, TriangleAlert } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import type { MarketingPeriodDays } from '@movivo/shared';
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';

import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart';
import { cn } from '@/lib/utils';

import { FOCUS_RING } from '../control-center-table';

const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const percentFormat = new Intl.NumberFormat('pt-BR', {
  style: 'percent',
  maximumFractionDigits: 1,
});

export function formatCount(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : integer.format(value);
}

export function formatDecimal(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : decimal.format(value);
}

export function formatPercent(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? '—'
    : percentFormat.format(value);
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '—';
  const total = Math.round(seconds);
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

export function ratio(
  numerator: number | null | undefined,
  denominator: number | null | undefined,
) {
  if (numerator == null || denominator == null || denominator <= 0) return null;
  return numerator / denominator;
}

export function shortDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

export const PERIOD_LABEL: Record<MarketingPeriodDays, string> = {
  7: '7 dias',
  30: '30 dias',
  90: '90 dias',
};

export function PeriodTabs({
  value,
  onChange,
}: {
  value: MarketingPeriodDays;
  onChange: (value: MarketingPeriodDays) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Período"
      className="inline-flex h-10 items-center rounded-lg border border-border bg-card p-1"
    >
      {([7, 30, 90] as const).map((option) => {
        const active = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option)}
            className={cn(
              'h-8 rounded-md px-3 text-xs font-semibold transition-colors',
              active
                ? 'bg-secondary text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
              FOCUS_RING,
            )}
          >
            {PERIOD_LABEL[option]}
          </button>
        );
      })}
    </div>
  );
}

export function ControlsBar({ children, aside }: { children?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">{children}</div>
      {aside ? <div className="text-xs text-muted-foreground">{aside}</div> : null}
    </div>
  );
}

export type DataSource = 'posthog' | 'movivo';

const SOURCE: Record<DataSource, { label: string; title: string; dot: string }> = {
  posthog: {
    label: 'PostHog',
    title: 'Navegação no site, medida no navegador pelo PostHog.',
    dot: 'bg-amber-500',
  },
  movivo: {
    label: 'Banco MOVIVO',
    title: 'Cadastro, trial e pagamento registrados no banco da MOVIVO.',
    dot: 'bg-verde-pulso',
  },
};

export function SourceTag({ source }: { source: DataSource }) {
  const tone = SOURCE[source];
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
      title={tone.title}
    >
      <span aria-hidden="true" className={cn('size-1.5 rounded-full', tone.dot)} />
      {tone.label}
    </span>
  );
}

export function Panel({
  title,
  description,
  source,
  actions,
  children,
  className,
  id,
  bodyClassName,
}: {
  title: string;
  description?: ReactNode;
  source?: DataSource;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  bodyClassName?: string;
}) {
  const headingId = useId();
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn('flex min-w-0 flex-col rounded-2xl border border-border bg-card', className)}
    >
      <header className="flex items-start justify-between gap-4 px-5 pt-5">
        <div className="min-w-0 flex-1">
          <h2 id={headingId} className="text-label font-semibold text-foreground">
            {title}
          </h2>
          {description ? (
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        {actions || source ? (
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            {source ? <SourceTag source={source} /> : null}
          </div>
        ) : null}
      </header>
      <div className={cn('flex-1 px-5 pb-5 pt-4', bodyClassName)}>{children}</div>
    </section>
  );
}

export function PanelGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mt-4 grid gap-4 lg:grid-cols-2', className)}>{children}</div>;
}

export function PanelTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1">
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={cn(
              'h-7 rounded-md px-2.5 text-xs font-medium transition-colors',
              active
                ? 'bg-secondary text-foreground'
                : 'text-muted-foreground hover:text-foreground',
              FOCUS_RING,
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function TabbedPanel<T extends string>({
  title,
  description,
  source,
  tabs,
  render,
  className,
}: {
  title: string;
  description?: ReactNode;
  source?: DataSource;
  tabs: ReadonlyArray<{ id: T; label: string }>;
  render: (tab: T) => ReactNode;
  className?: string;
}) {
  const [active, setActive] = useState<T | undefined>(tabs[0]?.id);
  return (
    <Panel title={title} description={description} source={source} className={className}>
      {active === undefined ? null : (
        <div className="-mx-5 -mt-1 mb-4 border-b border-border px-4 pb-3">
          <PanelTabs tabs={tabs} value={active} onChange={setActive} label={title} />
        </div>
      )}
      <div role="tabpanel" aria-label={tabs.find((tab) => tab.id === active)?.label}>
        {active === undefined ? null : render(active)}
      </div>
    </Panel>
  );
}

export function Delta({
  current,
  previous,
  better = 'up',
  mode = 'relative',
  periodDays,
  comparedTo,
}: {
  current: number | null | undefined;
  previous: number | null | undefined;
  better?: 'up' | 'down';
  mode?: 'relative' | 'points';
  periodDays?: MarketingPeriodDays;
  comparedTo?: string;
}) {
  const against = comparedTo
    ? ` vs. ${comparedTo}`
    : periodDays
      ? ` vs. ${PERIOD_LABEL[periodDays]} anteriores`
      : ' vs. período anterior';
  if (current == null || previous == null || (mode === 'relative' && previous === 0)) {
    return (
      <span
        className="inline-flex items-center gap-1 text-xs text-muted-foreground"
        title={`Sem base de comparação${against}.`}
      >
        <Minus aria-hidden="true" className="size-3" />
        sem base
      </span>
    );
  }
  const change = mode === 'relative' ? (current - previous) / previous : current - previous;
  const flat = Math.abs(change) < 0.0005;
  const up = change > 0;
  const good = flat ? null : better === 'up' ? up : !up;
  const text =
    mode === 'relative'
      ? percentFormat.format(Math.abs(change))
      : `${decimal.format(Math.abs(change) * 100)} p.p.`;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums',
        good === null && 'bg-secondary text-muted-foreground',
        good === true && 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
        good === false && 'bg-coral/12 text-[#b4441f] dark:text-coral',
      )}
      title={`${flat ? 'Estável' : up ? 'Subiu' : 'Caiu'} ${text}${against}.`}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {flat ? '0%' : text}
      <span className="sr-only">
        {flat ? ' estável' : up ? ' de alta' : ' de queda'}
        {against}
      </span>
    </span>
  );
}

export interface KpiItem {
  id: string;
  label: string;
  value: string;
  hint?: string;
  delta?: ReactNode;
  source?: DataSource;
  selectable?: boolean;
}

export function KpiStrip({
  items,
  selected,
  onSelect,
  children,
  label = 'Indicadores do período',
}: {
  items: readonly KpiItem[];
  selected?: string;
  onSelect?: (id: string) => void;
  children?: ReactNode;
  label?: string;
}) {
  const columns =
    items.length >= 4
      ? 'sm:grid-cols-2 xl:grid-cols-4'
      : items.length === 3
        ? 'sm:grid-cols-3'
        : 'sm:grid-cols-2';
  return (
    <section
      aria-label={label}
      className="mt-4 overflow-hidden rounded-2xl border border-border bg-card"
    >
      <div
        className={cn(
          'grid divide-y divide-border sm:divide-y-0',
          columns,
          'sm:[&>*]:border-l sm:[&>*]:border-border sm:[&>*:first-child]:border-l-0',
        )}
      >
        {items.map((item) => {
          const interactive = Boolean(onSelect) && item.selectable !== false;
          const active = interactive && item.id === selected;
          const body = (
            <>
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">{item.label}</span>
                {item.source ? <SourceTag source={item.source} /> : null}
              </span>
              <span className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="break-words font-mono text-2xl font-bold tracking-tight text-foreground">
                  {item.value}
                </span>
                {item.delta}
              </span>
              {item.hint ? (
                <span className="mt-1 block text-xs text-muted-foreground">{item.hint}</span>
              ) : null}
            </>
          );
          return interactive ? (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect?.(item.id)}
              className={cn(
                'relative flex flex-col p-5 text-left transition-colors hover:bg-muted/50',
                active && 'bg-muted/40',
                FOCUS_RING,
                'focus-visible:ring-offset-0',
              )}
            >
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-0.5 bg-[#0a7d52] dark:bg-verde-pulso"
                />
              ) : null}
              {body}
            </button>
          ) : (
            <div key={item.id} className="flex flex-col p-5">
              {body}
            </div>
          );
        })}
      </div>
      {children ? (
        <div className="border-t border-border px-2 pb-3 pt-4 sm:px-4">{children}</div>
      ) : null}
    </section>
  );
}

export interface TrendPoint {
  date: string;
  value: number | null;
}

export function TrendArea({
  points,
  unit,
  height = 220,
  suppressedLabel = 'menos de 10',
}: {
  points: readonly TrendPoint[];
  unit: string;
  height?: number;
  suppressedLabel?: string;
}) {
  const gradientId = useId().replace(/:/g, '');
  const config = useMemo(
    () => ({ value: { label: unit, color: 'currentColor' } }) satisfies ChartConfig,
    [unit],
  );
  if (!points.length) return null;
  const total = points.reduce((sum, point) => sum + (point.value ?? 0), 0);
  return (
    <div className="text-[#0a7d52] dark:text-verde-pulso">
      <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
        <AreaChart
          data={points as TrendPoint[]}
          margin={{ left: 4, right: 12, top: 8 }}
          accessibilityLayer
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity={0.22} />
              <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis
            dataKey="date"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={28}
            tickFormatter={shortDate}
          />
          <YAxis
            width={40}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
            className="font-mono"
            tickFormatter={(value: number) => integer.format(value)}
          />
          <ChartTooltip
            cursor={{ stroke: 'currentColor', strokeOpacity: 0.25 }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const raw = payload[0]?.payload as TrendPoint | undefined;
              return (
                <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
                  <p className="text-muted-foreground">{shortDate(String(label))}</p>
                  <p className="mt-0.5 font-mono font-semibold">
                    {raw?.value == null ? suppressedLabel : `${integer.format(raw.value)} ${unit}`}
                  </p>
                </div>
              );
            }}
          />
          <Area
            dataKey="value"
            type="monotone"
            stroke="currentColor"
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            connectNulls={false}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }}
          />
        </AreaChart>
      </ChartContainer>
      <p className="sr-only">
        {`Série diária de ${unit}: total de ${integer.format(total)} no período. `}
        {points
          .map(
            (point) =>
              `${shortDate(point.date)}: ${point.value == null ? suppressedLabel : integer.format(point.value)}`,
          )
          .join('; ')}
      </p>
    </div>
  );
}

export interface BarRow {
  key: string;
  label: string;
  value: number | null;
  secondary?: string;
  title?: string;
}

export function BarList({
  rows,
  valueLabel,
  emptyText = 'Sem dados no período.',
  max,
  limit = 8,
  format = formatCount,
}: {
  rows: readonly BarRow[];
  valueLabel: string;
  emptyText?: string;
  max?: number;
  limit?: number;
  format?: (value: number | null) => string;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!rows.length) {
    return <p className="py-6 text-center text-xs text-muted-foreground">{emptyText}</p>;
  }
  const visible = expanded ? rows : rows.slice(0, limit);
  const top = max ?? Math.max(...rows.map((row) => row.value ?? 0), 1);
  return (
    <div>
      <div className="mb-2 flex justify-end text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {valueLabel}
      </div>
      <ul className="space-y-1">
        {visible.map((row) => {
          const width = row.value ? Math.max((row.value / top) * 100, 1.5) : 0;
          return (
            <li
              key={row.key}
              className="relative flex h-8 items-center justify-between gap-3 px-2.5 text-xs"
              title={row.title}
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 rounded-md bg-accent dark:bg-verde-pulso/15"
                style={{ width: `${width}%` }}
              />
              <span className="relative min-w-0 truncate font-medium text-foreground">
                {row.label}
              </span>
              <span className="relative flex shrink-0 items-baseline gap-2 font-mono tabular-nums">
                {row.secondary ? (
                  <span className="text-muted-foreground">{row.secondary}</span>
                ) : null}
                <span className="font-semibold text-foreground">{format(row.value)}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {rows.length > limit ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className={cn(
            'mt-2 rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground',
            FOCUS_RING,
          )}
        >
          {expanded ? 'Mostrar menos' : `Ver todos (${rows.length})`}
        </button>
      ) : null}
    </div>
  );
}

export interface FunnelStep {
  key: string;
  label: string;
  value: number | null;
  source: DataSource;
  missing?: string;
  hint?: string;
}

export function FunnelSteps({ steps }: { steps: readonly FunnelStep[] }) {
  const base = steps.find((step) => step.value !== null && step.value > 0)?.value ?? null;
  const top = Math.max(...steps.map((step) => step.value ?? 0), 1);
  const cols =
    steps.length >= 6
      ? 'sm:grid-cols-3 xl:grid-cols-6'
      : steps.length === 5
        ? 'sm:grid-cols-5'
        : 'sm:grid-cols-4';
  return (
    <ol
      className={cn('grid gap-px overflow-hidden rounded-xl border border-border bg-border', cols)}
    >
      {steps.map((step, index) => {
        const previous = index > 0 ? (steps[index - 1]?.value ?? null) : null;
        const passRate = index > 0 ? ratio(step.value, previous) : null;
        const fromBase = base !== null && step.value !== null ? ratio(step.value, base) : null;
        const height = step.value ? Math.max((step.value / top) * 100, 3) : 0;
        return (
          <li key={step.key} className="flex flex-col bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-muted-foreground">
                {String(index + 1).padStart(2, '0')}
              </span>
              <SourceTag source={step.source} />
            </div>
            <p className="mt-2 min-h-9 text-xs font-semibold leading-snug text-foreground">
              {step.label}
            </p>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight" title={step.hint}>
              {step.value === null ? '—' : integer.format(step.value)}
            </p>
            <p className="mt-0.5 min-h-4 text-[11px] text-muted-foreground">
              {step.value === null
                ? (step.missing ?? 'sem dado')
                : step.value === base || index === 0
                  ? 'base do funil'
                  : passRate === null
                    ? '—'
                    : `${percentFormat.format(passRate)} da etapa anterior`}
            </p>
            <div className="mt-4 flex h-16 items-end rounded-md bg-secondary/60">
              <div
                aria-hidden="true"
                className="w-full rounded-md bg-[#0a7d52]/85 dark:bg-verde-pulso/80"
                style={{ height: `${height}%` }}
              />
            </div>
            <p className="mt-2 font-mono text-[11px] text-muted-foreground">
              {fromBase === null ? '—' : `${percentFormat.format(fromBase)} do total`}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

export function Notice({
  tone,
  title,
  children,
}: {
  tone: 'info' | 'warning' | 'setup';
  title: string;
  children?: ReactNode;
}) {
  const Icon = tone === 'warning' ? TriangleAlert : tone === 'setup' ? PlugZap : Info;
  return (
    <div
      role={tone === 'warning' ? 'alert' : 'status'}
      className={cn(
        'mt-4 flex gap-3 rounded-2xl border p-4 text-xs leading-relaxed',
        tone === 'warning' ? 'border-amber-500/50 bg-amber-500/10' : 'border-border bg-card',
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          'mt-0.5 size-4 shrink-0',
          tone === 'warning' ? 'text-amber-600' : 'text-muted-foreground',
        )}
      />
      <div>
        <p className="text-label font-semibold text-foreground">{title}</p>
        {children ? <div className="mt-1 text-muted-foreground">{children}</div> : null}
      </div>
    </div>
  );
}

export function CoverageNotes({ notes }: { notes: readonly string[] }) {
  if (!notes.length) return null;
  return (
    <details className="group mt-6 rounded-2xl border border-border bg-card px-5 py-4 text-xs">
      <summary
        className={cn('cursor-pointer select-none font-semibold text-foreground', FOCUS_RING)}
      >
        Como estes números são calculados
      </summary>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-muted-foreground">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </details>
  );
}

export function MarketingSkeleton() {
  return (
    <div role="status" aria-label="Carregando setor" className="space-y-4">
      <div className="h-12 w-64 animate-pulse rounded-lg bg-muted" />
      <div className="h-72 animate-pulse rounded-2xl bg-muted" />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-64 animate-pulse rounded-2xl bg-muted" />
        <div className="h-64 animate-pulse rounded-2xl bg-muted" />
      </div>
    </div>
  );
}

export function FitTable({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn('overflow-x-auto rounded-t-xl lg:overflow-x-visible', FOCUS_RING)}
    >
      {children}
    </div>
  );
}
