'use client';

import type { OverviewRevenueMonth } from '@movivo/shared';
import { Info } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';

import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart';
import { cn } from '@/lib/utils';

import { count, money, moneyCompact, monthShort, monthYear } from '../finance/finance-ui';
import { ChangeBadge } from './overview-ui';

type SeriesKey = 'mrrCents' | 'receivedCents' | 'resultCents' | 'payingSubscribers';

const SERIES: ReadonlyArray<{
  key: SeriesKey;
  tab: string;
  title: string;
  money: boolean;
  definition: string;
}> = [
  {
    key: 'mrrCents',
    tab: 'MRR',
    title: 'Receita recorrente (MRR)',
    money: true,
    definition: 'Mensalidades das assinaturas pagantes no fim de cada mês (hoje, no mês corrente).',
  },
  {
    key: 'receivedCents',
    tab: 'Recebido',
    title: 'Recebido no mês',
    money: true,
    definition: 'Bruto que entrou em cada mês, já sem os estornos.',
  },
  {
    key: 'resultCents',
    tab: 'Resultado',
    title: 'Resultado do mês',
    money: true,
    definition: 'Recebido menos despesas, anúncios e taxas de cada mês.',
  },
  {
    key: 'payingSubscribers',
    tab: 'Pagantes',
    title: 'Alunos pagantes',
    money: false,
    definition: 'Assinaturas pagantes no fim de cada mês.',
  },
];

const compactCount = new Intl.NumberFormat('pt-BR', { notation: 'compact' });
const MRR_SERIES = SERIES[0] as (typeof SERIES)[number];

export function RevenueChart({ months }: { months: readonly OverviewRevenueMonth[] }) {
  const [seriesKey, setSeriesKey] = useState<SeriesKey>('mrrCents');
  const [hovered, setHovered] = useState<number | null>(null);
  const gradientId = useId().replace(/:/g, '');
  const headingId = useId();
  const series = SERIES.find((item) => item.key === seriesKey) ?? MRR_SERIES;
  const config = useMemo(
    () => ({ value: { label: series.title, color: 'currentColor' } }) satisfies ChartConfig,
    [series.title],
  );
  const points = months.map((month) => ({ month: month.month, value: month[seriesKey] }));
  const current = points.at(-1)?.value ?? null;
  const previous = points.at(-2)?.value ?? null;
  const format = (value: number) => (series.money ? money(value) : count(value));
  const activeMonth = hovered === null ? null : (points[hovered]?.month ?? null);

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col rounded-2xl border border-border bg-card"
    >
      <header className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 sm:px-6 sm:pt-6">
        <div className="min-w-0">
          <h2
            id={headingId}
            className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground"
          >
            Receita ao longo do tempo
            <span title={series.definition} className="inline-flex">
              <Info aria-hidden="true" className="size-3.5" />
              <span className="sr-only">{series.definition}</span>
            </span>
          </h2>
          <p className="mt-1.5 font-mono text-3xl font-semibold tracking-tight text-foreground">
            {current === null ? '—' : format(current)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{series.title} neste mês</p>
        </div>
        <div className="flex flex-col items-end gap-3">
          <ChangeBadge
            current={current}
            previous={previous}
            better="UP"
            comparedTo="mês passado"
            withLabel
          />
          <div
            role="tablist"
            aria-label="Série do gráfico"
            className="flex rounded-lg border border-border bg-muted/40 p-0.5"
          >
            {SERIES.map((item) => {
              const active = item.key === seriesKey;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSeriesKey(item.key)}
                  className={cn(
                    'h-7 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none',
                    active
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {item.tab}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className="px-2 pt-4 pb-4 text-foreground sm:px-4">
        <ChartContainer config={config} className="aspect-auto h-64 w-full sm:h-72">
          <AreaChart
            data={points}
            margin={{ left: 4, right: 16, top: 12, bottom: 4 }}
            accessibilityLayer
            onMouseMove={(state) => {
              const index = Number(state?.activeTooltipIndex);
              setHovered(Number.isInteger(index) ? index : null);
            }}
            onMouseLeave={() => setHovered(null)}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity={0.28} />
                <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="4 4" strokeOpacity={0.5} />
            <XAxis
              dataKey="month"
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
              minTickGap={8}
              height={36}
              tick={(props) => (
                <MonthTick
                  x={Number(props.x)}
                  y={Number(props.y)}
                  month={String(props.payload.value)}
                  active={props.payload.value === activeMonth}
                />
              )}
            />
            <YAxis
              width={64}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
              className="font-mono"
              tickFormatter={(value: number) =>
                series.money ? moneyCompact(value) : compactCount.format(value)
              }
            />
            <ChartTooltip
              cursor={{ stroke: 'currentColor', strokeOpacity: 0.5, strokeWidth: 1.5 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const raw = payload[0]?.payload as { month: string; value: number } | undefined;
                if (!raw) return null;
                return (
                  <div className="rounded-xl border border-border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg">
                    <p className="font-medium text-muted-foreground">{monthYear(raw.month)}</p>
                    <p className="mt-1 flex items-center gap-2">
                      <span aria-hidden="true" className="size-2 rounded-full bg-foreground" />
                      <span className="text-muted-foreground">{series.tab}</span>
                      <span className="ml-3 font-mono font-semibold">{format(raw.value)}</span>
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
              dot={false}
              activeDot={{ r: 4.5, strokeWidth: 2, stroke: 'var(--card)', fill: 'currentColor' }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ChartContainer>
        <p className="sr-only">
          {`${series.title} nos últimos ${points.length} meses: `}
          {points.map((point) => `${monthShort(point.month)}: ${format(point.value)}`).join('; ')}
        </p>
      </div>
    </section>
  );
}

function MonthTick({
  x,
  y,
  month,
  active,
}: {
  x: number;
  y: number;
  month: string;
  active: boolean;
}) {
  const label = monthShort(month);
  const width = 56;
  return (
    <g transform={`translate(${x},${y + 4})`}>
      {active ? (
        <rect x={-width / 2} y={0} width={width} height={24} rx={12} className="fill-foreground" />
      ) : null}
      <text
        x={0}
        y={16}
        textAnchor="middle"
        className={cn(
          'text-xs',
          active ? 'fill-background font-semibold' : 'fill-muted-foreground',
        )}
      >
        {label}
      </text>
    </g>
  );
}
