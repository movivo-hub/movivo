'use client';

import { Checkbox } from '@/components/ui/checkbox';

export interface CatalogCheckboxOption<T extends string = string> {
  value: T;
  label: string;
}

export function CatalogCheckboxCombo<T extends string>({
  legend,
  placeholder,
  options,
  selected,
  onChange,
}: {
  legend: string;
  placeholder: string;
  options: readonly CatalogCheckboxOption<T>[];
  selected: readonly T[];
  onChange: (next: T[]) => void;
}) {
  const summary =
    selected.length > 0
      ? selected
          .map((value) => options.find((option) => option.value === value)?.label ?? value)
          .join(', ')
      : placeholder;

  return (
    <fieldset className="text-label font-semibold">
      <legend>{legend}</legend>
      <details className="group mt-1 rounded-lg border border-border bg-card">
        <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-body font-normal marker:content-none">
          <span className="truncate text-muted-foreground group-open:text-foreground">
            {summary}
          </span>
          <span aria-hidden="true" className="ml-2 text-muted-foreground">
            ▾
          </span>
        </summary>
        <div className="grid gap-1 border-t border-border p-2">
          {options.map((option) => {
            const checked = selected.includes(option.value);
            return (
              <label
                key={option.value}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-label hover:bg-secondary"
              >
                <Checkbox
                  checked={checked}
                  onChange={() =>
                    onChange(
                      checked
                        ? selected.filter((value) => value !== option.value)
                        : [...selected, option.value],
                    )
                  }
                />
                {option.label}
              </label>
            );
          })}
        </div>
      </details>
    </fieldset>
  );
}
