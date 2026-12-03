'use client';

import type { OverviewSegment, OverviewTone } from '@movivo/shared';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';

import { cn } from '@/lib/utils';

const percentFormat = new Intl.NumberFormat('pt-BR', {
  style: 'percent',
  maximumFractionDigits: 1,
});
const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
});

export const TONE_DOT: Record<OverviewTone, string> = {
  NEUTRAL: 'bg-muted-foreground/50',
  OK: 'bg-emerald-500',
  ATTENTION: 'bg-amber-500',
  CRITICAL: 'bg-coral',
};

export function changeOf(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}

export function ChangeBadge({
  current,
  previous,
  better,
  comparedTo,
  withLabel = false,
}: {
  current: number | null;
  previous: number | null;
  better: 'UP' | 'DOWN';
  comparedTo: string;
  withLabel?: boolean;
}) {
  const change = changeOf(current, previous);
  const against = `vs. ${comparedTo}`;
  if (change === null) {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
        title={`Sem base de comparação ${against}.`}
      >
        <span className="grid size-4 place-items-center rounded-full bg-muted">
          <Minus aria-hidden="true" className="size-2.5" />
        </span>
        sem base
      </span>
    );
  }
  const flat = Math.abs(change) < 0.0005;
  const up = change > 0;
  const good = flat ? null : better === 'UP' ? up : !up;
  const Icon = flat ? Minus : up ? ArrowUp : ArrowDown;
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs"
      title={`${flat ? 'Estável' : up ? 'Subiu' : 'Caiu'} ${percentFormat.format(Math.abs(change))} ${against}.`}
    >
      <span
        className={cn(
          'grid size-4 place-items-center rounded-full',
          good === null && 'bg-muted text-muted-foreground',
          good === true && 'bg-emerald-500 text-white dark:text-petroleo',
          good === false && 'bg-coral text-white dark:text-petroleo',
        )}
      >
        <Icon aria-hidden="true" className="size-2.5" strokeWidth={3} />
      </span>
      <span
        className={cn(
          'font-mono font-semibold tabular-nums',
          good === null && 'text-muted-foreground',
          good === true && 'text-emerald-700 dark:text-emerald-400',
          good === false && 'text-[#b4441f] dark:text-coral',
        )}
      >
        {flat ? '0%' : percentFormat.format(Math.abs(change))}
      </span>
      {withLabel ? <span className="text-muted-foreground">{against}</span> : null}
      <span className="sr-only">{flat ? ' estável' : up ? ' de alta' : ' de queda'}</span>
    </span>
  );
}

const NEUTRAL_RAMP = [
  'bg-foreground/85',
  'bg-foreground/55',
  'bg-foreground/35',
  'bg-foreground/20',
  'bg-foreground/12',
];

const SEGMENT_TONE: Record<Exclude<OverviewTone, 'NEUTRAL'>, string> = {
  OK: 'bg-emerald-500',
  ATTENTION: 'bg-amber-500',
  CRITICAL: 'bg-coral',
};

function segmentClass(segment: OverviewSegment, neutralIndex: number): string {
  return segment.tone === 'NEUTRAL'
    ? (NEUTRAL_RAMP[neutralIndex % NEUTRAL_RAMP.length] ?? 'bg-foreground/50')
    : SEGMENT_TONE[segment.tone];
}

export function formatSegmentValue(value: number, unit: 'COUNT' | 'BRL'): string {
  return unit === 'BRL' ? brl.format(value) : integer.format(value);
}

export function SegmentBar({
  caption,
  segments,
  unit,
}: {
  caption: string;
  segments: readonly OverviewSegment[];
  unit: 'COUNT' | 'BRL';
}) {
  const visible = segments.filter((segment) => segment.value > 0);
  const total = visible.reduce((sum, segment) => sum + segment.value, 0);
  let neutral = 0;
  const colored = segments.map((segment) => {
    const className = segmentClass(segment, neutral);
    if (segment.tone === 'NEUTRAL') neutral += 1;
    return { ...segment, className };
  });
  const description = segments
    .map((segment) => `${segment.label}: ${formatSegmentValue(segment.value, unit)}`)
    .join('; ');

  return (
    <figure className="m-0">
      <figcaption className="text-xs text-muted-foreground">{caption}</figcaption>
      <div
        role="img"
        aria-label={total === 0 ? `${caption}: sem registros.` : `${caption}. ${description}.`}
        className="mt-2 flex h-2 w-full gap-1"
      >
        {total === 0 ? (
          <span className="h-full w-full rounded-full bg-muted" />
        ) : (
          colored
            .filter((segment) => segment.value > 0)
            .map((segment) => (
              <span
                key={segment.label}
                title={`${segment.label}: ${formatSegmentValue(segment.value, unit)}`}
                className={cn('h-full min-w-1.5 rounded-full', segment.className)}
                style={{ flexGrow: segment.value, flexBasis: 0 }}
              />
            ))
        )}
      </div>
      <ul
        aria-hidden="true"
        className="mt-2.5 flex h-9 flex-wrap content-start gap-x-3 gap-y-1 overflow-hidden text-[0.6875rem] leading-4 text-muted-foreground"
      >
        {total === 0 ? (
          <li>Sem registros no período.</li>
        ) : (
          colored.map((segment) => (
            <li key={segment.label} className="flex items-center gap-1.5 whitespace-nowrap">
              <span className={cn('size-2 rounded-[3px]', segment.className)} />
              {segment.label}
              <span className="font-mono font-semibold text-foreground tabular-nums">
                {formatSegmentValue(segment.value, unit)}
              </span>
            </li>
          ))
        )}
      </ul>
    </figure>
  );
}
