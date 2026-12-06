'use client';

import { useId, useState } from 'react';
import { MEAL_SLOT_LABELS, normalizeFoodName, type PlannedMeal } from '@movivo/shared';

import { brl, OPTION_LETTERS, quantityLabel } from '@/lib/meal-menu';
import { kcal, text } from '@/lib/plan-format';
import { cn } from '@/lib/utils';

import { PDF_BAND, PDF_LINE, PlanCard } from './plan-ui';

function meanKcal(meal: PlannedMeal): number | null {
  const options = meal.options ?? [];
  if (options.length === 0) return null;
  return Math.round(options.reduce((sum, o) => sum + o.totals.energyKcal, 0) / options.length);
}

export function MealMenu({ meal }: { meal: PlannedMeal }) {
  const options = meal.options ?? [];
  const [selected, setSelected] = useState(0);
  const baseId = useId();
  const option = options[selected];
  const average = meanKcal(meal);

  return (
    <PlanCard
      title={MEAL_SLOT_LABELS[meal.slot]}
      meta={[
        `~${Math.round(meal.energyShare * 100)}%`,
        average ? `~${kcal(average)} kcal` : null,
        `${meal.proteinG} g prot.`,
      ].filter((item): item is string => Boolean(item))}
      guidance={text(meal.guidance)}
    >
      {!option ? (
        <ul className="flex flex-col gap-2 px-5 py-4 text-body text-grafite sm:px-6">
          {meal.examples.map((example) => (
            <li key={example} className="flex gap-2">
              <span aria-hidden="true" className="text-verde-pulso">
                •
              </span>
              {text(example)}
            </li>
          ))}
        </ul>
      ) : (
        <>
          {options.length > 1 ? (
            <div
              role="tablist"
              aria-label={`Opções de ${MEAL_SLOT_LABELS[meal.slot].toLowerCase()}`}
              className={cn('border-b bg-white px-5 py-2.5 sm:px-6', PDF_LINE)}
            >
              <div
                className="grid gap-2 sm:flex"
                style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
              >
                {options.map((candidate, index) => {
                  const active = index === selected;
                  return (
                    <button
                      key={candidate.title}
                      type="button"
                      role="tab"
                      id={`${baseId}-tab-${index}`}
                      aria-selected={active}
                      aria-controls={`${baseId}-panel`}
                      onClick={() => setSelected(index)}
                      className={cn(
                        'h-9 rounded-full px-4 font-mono text-[0.75rem] font-bold uppercase tracking-[0.08em] outline-none transition-colors',
                        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                        active
                          ? 'bg-petroleo text-verde-pulso'
                          : 'bg-nevoa text-petroleo hover:bg-[#E8EEE6]',
                      )}
                    >
                      Opção {OPTION_LETTERS[index] ?? index + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <div
            id={`${baseId}-panel`}
            role={options.length > 1 ? 'tabpanel' : undefined}
            aria-labelledby={options.length > 1 ? `${baseId}-tab-${selected}` : undefined}
          >
            <div
              className={cn(
                'flex flex-col gap-1 border-b px-5 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4 sm:px-6',
                PDF_BAND,
                PDF_LINE,
              )}
            >
              <p className="text-label font-bold text-petroleo">
                <span className="font-mono uppercase tracking-[0.06em]">
                  Opção {OPTION_LETTERS[selected] ?? selected + 1}
                </span>
                {'  ·  '}
                {text(option.title)}
              </p>
              <p className="shrink-0 font-mono text-[0.75rem] tabular-nums text-musgo">
                {option.totals.energyKcal} kcal · {Math.round(option.totals.proteinG)} g prot. · ~
                {brl(option.estimatedCostBrl)}
              </p>
            </div>
            <ul>
              {option.items.map((item) => (
                <li
                  key={item.foodId}
                  className={cn(
                    'grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-b px-5 py-3.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_9rem_5.5rem] sm:items-baseline sm:px-6',
                    PDF_LINE,
                  )}
                >
                  <p className="min-w-0 text-body font-semibold text-grafite">
                    {text(normalizeFoodName(item.name))}
                  </p>
                  <p className="text-right text-body font-bold text-petroleo sm:text-left">
                    {quantityLabel(item)}
                  </p>
                  <p className="order-last col-span-2 font-mono text-[0.8125rem] tabular-nums text-musgo sm:order-none sm:col-span-1 sm:text-right">
                    {item.energyKcal} kcal
                  </p>
                  {item.swaps.length > 0 ? (
                    <p className="col-span-2 text-label leading-relaxed text-musgo sm:col-span-1 sm:col-start-1">
                      Troque por:{' '}
                      {item.swaps
                        .map((s) => `${quantityLabel(s)} de ${text(normalizeFoodName(s.name))}`)
                        .join(' · ')}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </PlanCard>
  );
}
