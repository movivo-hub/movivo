'use client';

import * as SelectPrimitive from '@radix-ui/react-select';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';

export const FOCUS_RING =
  'outline-none focus-visible:ring-[3px] focus-visible:ring-ring ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-background';

export const CONTROL_H = 'h-11 lg:h-10';

export const ICON_BUTTON = 'size-11 lg:size-10';

export const FIELD_BOX =
  'flex items-center gap-2 rounded-md border border-input bg-card px-3 ' +
  'focus-within:ring-[3px] focus-within:ring-ring focus-within:ring-offset-2 ' +
  'focus-within:ring-offset-background';

export const FIELD_SELECT = 'w-full min-w-0 rounded-md border border-input bg-card px-3 text-label';

export const FILTER_LABEL = 'text-xs font-medium text-muted-foreground';

export const TD = 'px-4 py-2.5 align-middle';

export const TD_NUM = 'px-4 py-2.5 align-middle text-right font-mono text-xs whitespace-nowrap';

export type StatusTone = 'positive' | 'neutral' | 'attention' | 'quiet';

const DOT: Record<StatusTone, string> = {
  positive: 'bg-verde-pulso',
  neutral: 'bg-muted-foreground',
  attention: 'bg-coral',
  quiet: 'bg-border',
};

const SOLID: Record<StatusTone, string> = {
  positive: 'bg-accent text-accent-foreground',
  neutral: 'bg-secondary text-secondary-foreground',
  attention: 'bg-destructive text-destructive-foreground',
  quiet: 'border border-border text-muted-foreground',
};

export function StatusBadge({
  tone,
  variant = 'dot',
  title,
  children,
}: {
  tone: StatusTone;
  variant?: 'dot' | 'solid';
  title?: string;
  children: ReactNode;
}) {
  if (variant === 'solid') {
    return (
      <span
        title={title}
        className={cn(
          'inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium',
          SOLID[tone],
        )}
      >
        {children}
      </span>
    );
  }
  return (
    <span title={title} className="inline-flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', DOT[tone])} />
      {children}
    </span>
  );
}

export interface FilterChip {
  key: string;
  label: string;
  removeLabel: string;
  onRemove: () => void;
}

export function FilterBar({
  label,
  onSubmit,
  actions,
  chips,
  children,
  layout = 'inline',
}: {
  label: string;
  onSubmit: (event: FormEvent) => void;
  actions: ReactNode;
  chips: readonly FilterChip[];
  children: ReactNode;
  layout?: 'inline' | 'grid';
}) {
  const grid = layout === 'grid';
  return (
    <form
      aria-label={label}
      onSubmit={onSubmit}
      className={cn('mt-6 rounded-xl border border-border bg-card', grid && '@container')}
    >
      {grid ? (
        <div className="grid grid-cols-1 gap-3 p-3 @md:grid-cols-2 @3xl:grid-cols-4 @5xl:grid-cols-5 @5xl:gap-x-4">
          {children}
          <div className="col-span-full flex items-center gap-2 @md:justify-end [&>*]:flex-1 @md:[&>*]:flex-none">
            {actions}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-3 lg:flex-row lg:flex-wrap lg:items-end lg:gap-1.5">
          {children}
          <div className="flex shrink-0 items-center gap-2 lg:ml-auto">{actions}</div>
        </div>
      )}
      {chips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2">
          {chips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-border bg-secondary pr-1 pl-2.5 text-xs text-secondary-foreground"
            >
              {chip.label}
              <button
                type="button"
                onClick={chip.onRemove}
                aria-label={chip.removeLabel}
                className={cn(
                  'inline-flex size-6 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-border',
                  FOCUS_RING,
                )}
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
    </form>
  );
}

export function FilterField({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span className={FILTER_LABEL}>{label}</span>
      {children}
    </label>
  );
}

export function FilterFieldset({
  legend,
  className,
  children,
}: {
  legend: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className={cn('m-0 min-w-0 border-0 p-0', className)}>
      <legend className={cn('p-0', FILTER_LABEL)}>{legend}</legend>
      <div className="mt-1.5">{children}</div>
    </fieldset>
  );
}

const NO_FILTER = '__all__';
const toItemValue = (value: string) => (value === '' ? NO_FILTER : value);
const fromItemValue = (value: string) => (value === NO_FILTER ? '' : value);

export function FilterSelect({
  value,
  onValueChange,
  className,
  children,
}: {
  value: string;
  onValueChange: (value: string) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <SelectPrimitive.Root
      value={toItemValue(value)}
      onValueChange={(next) => onValueChange(fromItemValue(next))}
    >
      <SelectPrimitive.Trigger
        className={cn(
          FIELD_SELECT,
          CONTROL_H,
          FOCUS_RING,
          'flex items-center justify-between gap-2',
          className,
        )}
      >
        <span className="min-w-0 truncate">
          <SelectPrimitive.Value />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className={cn(
            'z-50 max-h-[var(--radix-select-content-available-height)] w-[var(--radix-select-trigger-width)] min-w-[8rem]',
            'overflow-hidden rounded-md border border-border bg-card text-label shadow-lg',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0',
          )}
        >
          <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

export function FilterSelectOption({ value, children }: { value: string; children: ReactNode }) {
  return (
    <SelectPrimitive.Item
      value={toItemValue(value)}
      className={cn(
        'relative flex h-11 cursor-default items-center rounded-sm pr-8 pl-2 outline-none select-none lg:h-9',
        'data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground',
      )}
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-2 flex items-center justify-center">
        <Check aria-hidden="true" className="size-4" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

export function FieldDivider() {
  return <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border" />;
}

export interface FilterMultiSelectOption {
  value: string;
  label: string;
}

export function FilterMultiSelect({
  options,
  selected,
  onChange,
  emptyLabel = 'Todos',
  className,
}: {
  options: readonly FilterMultiSelectOption[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  emptyLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  function toggleOption(value: string) {
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  }

  const summary =
    selected.length === 0
      ? emptyLabel
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? selected[0])
        : `${selected.length} selecionados`;

  return (
    <details
      ref={ref}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={cn('group relative', className)}
    >
      <summary
        className={cn(
          FIELD_SELECT,
          CONTROL_H,
          FOCUS_RING,
          'flex cursor-pointer list-none items-center justify-between gap-2 marker:content-none',
        )}
      >
        <span className="min-w-0 truncate text-left">{summary}</span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="absolute z-50 mt-1 max-h-64 w-max min-w-full overflow-y-auto rounded-md border border-border bg-card p-1 text-label shadow-lg">
        {options.map((option) => {
          const checked = selected.includes(option.value);
          return (
            <label
              key={option.value}
              className="flex h-11 cursor-pointer items-center gap-2 rounded-sm px-2 whitespace-nowrap hover:bg-accent lg:h-9"
            >
              <Checkbox checked={checked} onChange={() => toggleOption(option.value)} />
              {option.label}
            </label>
          );
        })}
      </div>
    </details>
  );
}

export function TableCard({ children }: { children: ReactNode }) {
  return <div className="mt-4 rounded-xl border border-border bg-card">{children}</div>;
}

export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn('overflow-x-auto rounded-t-xl', FOCUS_RING)}
    >
      {children}
    </div>
  );
}

export type SortDirection = 'asc' | 'desc';

export const THEAD_ROW = 'divide-x divide-border border-b border-border';

export const TBODY_ROW =
  'divide-x divide-border border-b border-border transition-colors last:border-b-0 hover:bg-muted/60 focus-within:bg-muted/60';

export function SortableTh({
  label,
  title,
  active,
  direction,
  onSort,
  className,
}: {
  label: string;
  title?: string;
  active: boolean;
  direction: SortDirection;
  onSort: () => void;
  className?: string;
}) {
  const Icon = !active ? ArrowUpDown : direction === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn(
        'px-4 py-3 text-center text-xs font-medium whitespace-nowrap text-muted-foreground',
        className,
      )}
    >
      <button
        type="button"
        onClick={onSort}
        title={title}
        className={cn(
          'group -mx-2 -my-1.5 inline-flex items-center justify-center gap-1.5 rounded-sm px-2 py-1.5 transition-colors hover:text-foreground',
          active && 'text-foreground',
          FOCUS_RING,
        )}
      >
        {title ? (
          <>
            <span aria-hidden="true">{label}</span>
            <span className="sr-only">{title}</span>
          </>
        ) : (
          label
        )}
        <Icon
          aria-hidden="true"
          className={cn(
            'size-3.5 transition-opacity',
            active
              ? 'opacity-100'
              : 'opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60',
          )}
        />
      </button>
    </th>
  );
}

export function TableEmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-10 text-center text-label text-muted-foreground">
        {children}
      </td>
    </tr>
  );
}

export function TableFooter({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-t border-border px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      {children}
    </div>
  );
}

const COUNT_NUM = 'font-mono tabular-nums text-foreground';

export function ResultCount({
  from,
  to,
  total,
  noun,
}: {
  from: number;
  to: number;
  total: number;
  noun: string;
}) {
  return (
    <p aria-live="polite" className="text-xs text-muted-foreground">
      {total === 0 ? (
        <>
          Mostrando <span className={COUNT_NUM}>0</span> de <span className={COUNT_NUM}>0</span>{' '}
          {noun}
        </>
      ) : (
        <>
          Mostrando <span className={COUNT_NUM}>{from}</span>–
          <span className={COUNT_NUM}>{to}</span> de <span className={COUNT_NUM}>{total}</span>{' '}
          {noun}
        </>
      )}
    </p>
  );
}

export function TablePagination({
  label,
  page,
  totalPages,
  onPageChange,
}: {
  label: string;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  return (
    <nav aria-label={label} className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="Página anterior"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft aria-hidden="true" />
      </Button>
      <p className="font-mono text-xs text-muted-foreground tabular-nums">
        {page} / {totalPages}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="Próxima página"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
      >
        <ChevronRight aria-hidden="true" />
      </Button>
    </nav>
  );
}
