'use client';

import * as React from 'react';
import { Dumbbell, Salad } from 'lucide-react';

import { cn } from '@/lib/utils';

export type PlanTab = 'treino' | 'alimentacao';

const TABS: ReadonlyArray<{ id: PlanTab; label: string; icon: typeof Dumbbell }> = [
  { id: 'treino', label: 'Treino', icon: Dumbbell },
  { id: 'alimentacao', label: 'Alimentação', icon: Salad },
];

export function PlanTabs({ panels }: { panels: Partial<Record<PlanTab, React.ReactNode>> }) {
  const available = TABS.filter((tab) => panels[tab.id] !== undefined);
  const [active, setActive] = React.useState<PlanTab>(available[0]?.id ?? 'treino');
  const refs = React.useRef<Partial<Record<PlanTab, HTMLButtonElement | null>>>({});

  const ids = available.map((tab) => tab.id).join(',');

  React.useEffect(() => {
    const sync = () => {
      const hash = window.location.hash.replace('#', '');
      const match = ids.split(',').find((id) => id === hash);
      if (match) setActive(match as PlanTab);
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [ids]);

  function choose(tab: PlanTab, focus = false) {
    setActive(tab);
    window.history.replaceState(null, '', `#${tab}`);
    if (focus) refs.current[tab]?.focus();
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const index = available.findIndex((tab) => tab.id === active);
    const next =
      available[
        (index + (event.key === 'ArrowRight' ? 1 : -1) + available.length) % available.length
      ];
    if (next) choose(next.id, true);
  }

  const [only] = available;
  if (available.length === 1 && only) return <div>{panels[only.id]}</div>;

  return (
    <div className="flex flex-col gap-10">
      <div className="sticky top-0 z-20 -mx-5 border-b border-border bg-white/90 px-5 py-3 backdrop-blur-md sm:-mx-8 sm:px-8">
        <div
          role="tablist"
          aria-label="Partes do plano"
          onKeyDown={onKeyDown}
          className="grid grid-cols-2 gap-1 rounded-xl bg-nevoa p-1"
        >
          {available.map(({ id, label, icon: Icon }) => {
            const selected = id === active;
            return (
              <button
                key={id}
                ref={(element) => {
                  refs.current[id] = element;
                }}
                id={`aba-${id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`painel-${id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => choose(id)}
                className={cn(
                  'flex h-11 items-center justify-center gap-2 rounded-lg text-label font-semibold outline-none transition-colors',
                  'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-nevoa',
                  selected
                    ? 'bg-white text-petroleo shadow-[0_1px_3px_rgba(6,48,42,0.14)]'
                    : 'text-musgo hover:text-petroleo',
                )}
              >
                <Icon aria-hidden="true" className={cn('size-4', selected && 'text-verde-pulso')} />
                {label}
              </button>
            );
          })}
        </div>
      </div>
      {available.map(({ id }) => (
        <div
          key={id}
          id={`painel-${id}`}
          role="tabpanel"
          aria-labelledby={`aba-${id}`}
          hidden={id !== active}
        >
          {panels[id]}
        </div>
      ))}
    </div>
  );
}
