'use client';

import type {
  ControlCenterPillarState,
  ControlCenterPillarSummary,
  OverviewCategory,
  OverviewTile,
} from '@movivo/shared';
import { ArrowRight, ArrowUpRight, ShieldAlert, ShieldCheck, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useId, useState, type KeyboardEvent } from 'react';

import { cn } from '@/lib/utils';

import { formatMetric } from '../control-center-ui';
import { SegmentBar, TONE_DOT } from './overview-ui';

const FOCUS = 'focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none';

export const STATE_TEXT: Record<ControlCenterPillarState, string> = {
  OK: 'Tudo certo',
  ATTENTION: 'Atenção',
  CRITICAL: 'Crítico',
};

const STATE_PILL: Record<ControlCenterPillarState, string> = {
  OK: 'border-border text-muted-foreground',
  ATTENTION: 'border-amber-500/40 bg-amber-500/10 text-foreground',
  CRITICAL: 'border-coral/50 bg-coral/10 text-foreground',
};

const STATE_DOT: Record<ControlCenterPillarState, string> = {
  OK: 'bg-emerald-500',
  ATTENTION: 'bg-amber-500',
  CRITICAL: 'bg-coral',
};

export function StatePill({
  state,
  reason,
}: {
  state: ControlCenterPillarState;
  reason?: string | null;
}) {
  return (
    <span
      title={reason ?? undefined}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium whitespace-nowrap',
        STATE_PILL[state],
      )}
    >
      <span aria-hidden="true" className={cn('size-1.5 rounded-full', STATE_DOT[state])} />
      {STATE_TEXT[state]}
    </span>
  );
}

function CardShell({
  title,
  icon: Icon,
  href,
  aside,
  children,
}: {
  title: string;
  icon: LucideIcon;
  href?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-5"
    >
      <header className="flex items-center justify-between gap-3">
        <h2 id={headingId} className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-muted/50 text-foreground">
            <Icon aria-hidden="true" className="size-4" />
          </span>
          {href ? (
            <Link
              href={href}
              className={cn(
                'truncate text-sm font-semibold text-foreground hover:underline',
                FOCUS,
              )}
            >
              {title}
            </Link>
          ) : (
            <span className="truncate text-sm font-semibold text-foreground">{title}</span>
          )}
        </h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

function Tile({ tile }: { tile: OverviewTile }) {
  const value = tile.text ?? formatMetric(tile.metric);
  return (
    <Link
      href={tile.href}
      title={tile.text ? `${tile.text}. ${tile.metric.definition}` : tile.metric.definition}
      className={cn(
        'group flex min-w-0 flex-col rounded-xl border border-border p-3.5 transition-colors hover:border-foreground/25 hover:bg-muted/40',
        FOCUS,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'h-1 w-6 rounded-full',
          tile.tone === 'NEUTRAL' ? 'bg-muted-foreground/30' : TONE_DOT[tile.tone],
        )}
      />
      <span className="mt-2.5 truncate text-xs text-muted-foreground">{tile.label}</span>
      <span
        className={cn(
          'mt-1 truncate font-semibold tracking-tight text-foreground',
          tile.text ? 'text-base leading-7' : 'font-mono text-xl',
        )}
      >
        {value}
      </span>
      {tile.tone !== 'NEUTRAL' && tile.tone !== 'OK' ? (
        <span className="sr-only">{tile.tone === 'CRITICAL' ? ', crítico' : ', pede atenção'}</span>
      ) : null}
    </Link>
  );
}

export function CategoryCard({
  pillar,
  category,
  icon,
}: {
  pillar: ControlCenterPillarSummary;
  category: OverviewCategory;
  icon: LucideIcon;
}) {
  const [active, setActive] = useState(0);
  const baseId = useId();
  const tab = category.tabs[active] ?? category.tabs[0];
  if (!tab) return null;

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = (active + step + category.tabs.length) % category.tabs.length;
    setActive(next);
    document.getElementById(`${baseId}-tab-${next}`)?.focus();
  }

  return (
    <CardShell
      title={pillar.label}
      icon={icon}
      href={pillar.href}
      aside={<StatePill state={pillar.state} reason={pillar.reason} />}
    >
      <div
        role="tablist"
        aria-label={`Telas de ${pillar.label}`}
        className="mt-5 grid border-b border-border"
        style={{ gridTemplateColumns: `repeat(${category.tabs.length}, minmax(0, 1fr))` }}
      >
        {category.tabs.map((item, index) => {
          const selected = index === active;
          return (
            <button
              key={item.key}
              id={`${baseId}-tab-${index}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${baseId}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(index)}
              onKeyDown={onKeyDown}
              className={cn(
                'relative -mb-px truncate px-1 pb-2.5 text-xs font-medium transition-colors',
                selected ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                FOCUS,
              )}
            >
              {item.label}
              <span
                aria-hidden="true"
                className={cn(
                  'absolute inset-x-1 bottom-0 h-0.5 rounded-full',
                  selected ? 'bg-foreground' : 'bg-transparent',
                )}
              />
            </button>
          );
        })}
      </div>

      <div
        id={`${baseId}-panel`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${active}`}
        className="flex flex-1 flex-col pt-4"
      >
        <SegmentBar caption={tab.caption} segments={tab.segments} unit={tab.segmentUnit} />
        <div className="mt-3 grid grid-cols-2 gap-3">
          {tab.tiles.map((tile) => (
            <Tile key={tile.label} tile={tile} />
          ))}
        </div>
        <Link
          href={tab.href}
          className={cn(
            'mt-4 inline-flex items-center gap-1.5 self-start rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground',
            FOCUS,
          )}
        >
          Abrir {tab.label.toLowerCase()}
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      </div>
    </CardShell>
  );
}

const STATE_ORDER: Record<ControlCenterPillarState, number> = { CRITICAL: 0, ATTENTION: 1, OK: 2 };

export function AttentionCard({
  pillars,
  icons,
}: {
  pillars: readonly ControlCenterPillarSummary[];
  icons: Record<ControlCenterPillarSummary['pillar'], LucideIcon>;
}) {
  const sorted = [...pillars].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
  const pending = sorted.filter((pillar) => pillar.state !== 'OK').length;
  return (
    <CardShell
      title="Atenção agora"
      icon={pending ? ShieldAlert : ShieldCheck}
      aside={
        <span className="text-[0.6875rem] font-medium text-muted-foreground">
          {pending === 0
            ? 'Nada pendente'
            : pending === 1
              ? '1 categoria pede ação'
              : `${pending} categorias pedem ação`}
        </span>
      }
    >
      <ul className="mt-5 flex flex-1 flex-col divide-y divide-border border-t border-border">
        {sorted.map((pillar) => {
          const Icon = icons[pillar.pillar];
          return (
            <li key={pillar.pillar} className="flex-1">
              <Link
                href={pillar.href}
                className={cn(
                  'group flex h-full items-center gap-3 py-3 transition-colors hover:bg-muted/40',
                  FOCUS,
                )}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                    {pillar.label}
                    <span
                      aria-hidden="true"
                      className={cn('size-1.5 rounded-full', STATE_DOT[pillar.state])}
                    />
                    <span className="sr-only">: {STATE_TEXT[pillar.state]}</span>
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                    {pillar.reason ?? 'Nenhum sinal pedindo ação.'}
                  </span>
                </span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </CardShell>
  );
}
