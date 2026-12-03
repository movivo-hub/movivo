'use client';

import Link from 'next/link';
import { useMemo, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, XAxis, YAxis } from 'recharts';

import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart';
import { cn } from '@/lib/utils';

import { TBODY_ROW, THEAD_ROW } from '../control-center-table';
import { FitTable } from '../marketing/marketing-ui';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brlRound = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
});
const compact = new Intl.NumberFormat('pt-BR', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

export function money(cents: number | null | undefined): string {
  return cents === null || cents === undefined ? '—' : brl.format(cents / 100);
}

export function moneyRound(cents: number | null | undefined): string {
  return cents === null || cents === undefined ? '—' : brlRound.format(cents / 100);
}

export function moneyCompact(cents: number): string {
  const value = cents / 100;
  return Math.abs(value) < 1000 ? brlRound.format(value) : `R$ ${compact.format(value)}`;
}

export function signedMoney(cents: number): string {
  if (cents === 0) return money(0);
  return `${cents > 0 ? '+' : '−'} ${brl.format(Math.abs(cents) / 100)}`;
}

export function count(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : integer.format(value);
}

export function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${oneDecimal.format(value)}%`;
}

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

export function monthShort(month: string): string {
  const [year = '', part = '1'] = month.split('-');
  return `${(MONTHS[Number(part) - 1] ?? '').slice(0, 3)}/${year.slice(2)}`;
}

export function monthLong(month: string): string {
  const [year = '', part = '1'] = month.split('-');
  return `${MONTHS[Number(part) - 1] ?? ''} de ${year}`;
}

export function monthYear(month: string): string {
  const text = monthLong(month);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function monthName(month: string): string {
  const name = MONTHS[Number(month.split('-')[1] ?? '1') - 1] ?? '';
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'America/Sao_Paulo',
});

export function shortDay(value: string | null | undefined): string {
  if (!value) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-');
    return `${day}/${month}/${year}`;
  }
  return dateFormat.format(new Date(value));
}

export function relativeDays(value: string | null | undefined, now = Date.now()): string {
  if (!value) return 'nunca';
  const days = Math.round((new Date(value).getTime() - now) / 86_400_000);
  if (days === 0) return 'hoje';
  if (days === 1) return 'amanhã';
  if (days === -1) return 'ontem';
  return days > 0 ? `em ${days} dias` : `há ${Math.abs(days)} dias`;
}

export function fromFirstActivity<T>(
  rows: readonly T[],
  isEmpty: (row: T) => boolean,
  keep = 3,
): T[] {
  const first = rows.findIndex((row) => !isEmpty(row));
  const start = first === -1 ? rows.length - keep : Math.min(first, rows.length - keep);
  return rows.slice(Math.max(0, start));
}

export function StudentName({
  userId,
  name,
  linkable,
  className,
}: {
  userId: string | null;
  name: string | null;
  linkable: boolean;
  className?: string;
}) {
  const label = name?.trim() || 'Aluno sem nome';
  if (!userId || !linkable) {
    return <span className={cn('block truncate font-medium', className)}>{label}</span>;
  }
  return (
    <Link
      href={`/dashboard/alunos/${userId}`}
      className={cn(
        'block truncate font-medium hover:underline focus-visible:underline',
        className,
      )}
    >
      {label}
    </Link>
  );
}

export interface MonthPoint {
  month: string;
  value: number;
}

export function MonthlyBars({
  points,
  format,
  axisFormat,
  label,
  height = 240,
}: {
  points: readonly MonthPoint[];
  format: (value: number) => string;
  axisFormat?: (value: number) => string;
  label: string;
  height?: number;
}) {
  const config = useMemo(
    () => ({ value: { label, color: 'currentColor' } }) satisfies ChartConfig,
    [label],
  );
  if (!points.length || points.every((point) => point.value === 0)) {
    return (
      <p className="flex items-center justify-center py-16 text-center text-xs text-muted-foreground">
        Ainda não há movimento para mostrar neste gráfico.
      </p>
    );
  }
  const hasNegative = points.some((point) => point.value < 0);
  const last = points.length - 1;
  return (
    <div className="text-[#0a7d52] dark:text-verde-pulso">
      <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
        <BarChart
          data={points as MonthPoint[]}
          margin={{ left: 4, right: 8, top: 8 }}
          accessibilityLayer
        >
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis
            dataKey="month"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={8}
            tickFormatter={monthShort}
          />
          <YAxis
            width={64}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
            className="font-mono"
            tickFormatter={(value: number) => (axisFormat ?? format)(value)}
          />
          {hasNegative ? <ReferenceLine y={0} stroke="var(--border)" /> : null}
          <ChartTooltip
            cursor={{ fill: 'currentColor', fillOpacity: 0.06 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const raw = payload[0]?.payload as MonthPoint | undefined;
              if (!raw) return null;
              return (
                <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
                  <p className="text-muted-foreground">
                    {monthLong(raw.month)}
                    {raw === points[last] ? ' (até hoje)' : ''}
                  </p>
                  <p className="mt-0.5 font-mono font-semibold">{format(raw.value)}</p>
                </div>
              );
            }}
          />
          <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={40}>
            {points.map((point, index) => (
              <Cell
                key={point.month}
                fill={point.value < 0 ? 'var(--coral-vivo)' : 'currentColor'}
                fillOpacity={index === last ? 0.45 : 0.9}
              />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
      <p className="sr-only">
        {`${label} por mês: `}
        {points.map((point) => `${monthLong(point.month)}: ${format(point.value)}`).join('; ')}
      </p>
    </div>
  );
}

export function ValueRow({
  label,
  hint,
  value,
  tone = 'neutral',
  strong = false,
}: {
  label: string;
  hint?: string;
  value: string;
  tone?: 'neutral' | 'positive' | 'negative';
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-4 py-2.5',
        strong && 'border-t border-border pt-3',
      )}
    >
      <div className="min-w-0">
        <p className={cn('text-xs', strong ? 'font-semibold text-foreground' : 'text-foreground')}>
          {label}
        </p>
        {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
      </div>
      <p
        className={cn(
          'shrink-0 font-mono text-sm tabular-nums',
          strong && 'text-base font-bold',
          tone === 'positive' && 'text-emerald-700 dark:text-emerald-300',
          tone === 'negative' && 'text-[#b4441f] dark:text-coral',
        )}
      >
        {value}
      </p>
    </div>
  );
}

export interface Column<T> {
  key: string;
  label: string;
  width: string;
  align?: 'left' | 'center' | 'right';
  render: (row: T) => ReactNode;
}

const ALIGN = { left: 'text-left', center: 'text-center', right: 'text-right' } as const;

export function DataTable<T>({
  label,
  columns,
  rows,
  rowKey,
  empty,
  minWidth = 'min-w-[44rem]',
}: {
  label: string;
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  empty: string;
  minWidth?: string;
}) {
  if (!rows.length) {
    return <p className="py-8 text-center text-xs text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <FitTable label={`${label}, área rolável`}>
        <table className={cn('w-full table-fixed text-sm lg:min-w-0', minWidth)}>
          <caption className="sr-only">{label}</caption>
          <colgroup>
            {columns.map((column) => (
              <col key={column.key} style={{ width: column.width }} />
            ))}
          </colgroup>
          <thead className="bg-secondary/40">
            <tr className={THEAD_ROW}>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cn(
                    'px-3 py-2.5 text-xs font-medium text-muted-foreground',
                    ALIGN[column.align ?? 'left'],
                  )}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className={TBODY_ROW}>
                {columns.map((column, index) => {
                  const className = cn(
                    'px-3 py-2.5 align-middle',
                    ALIGN[column.align ?? 'left'],
                    column.align === 'right' && 'font-mono text-xs tabular-nums',
                  );
                  return index === 0 ? (
                    <th key={column.key} scope="row" className={cn(className, 'font-normal')}>
                      {column.render(row)}
                    </th>
                  ) : (
                    <td key={column.key} className={className}>
                      {column.render(row)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </FitTable>
    </div>
  );
}
