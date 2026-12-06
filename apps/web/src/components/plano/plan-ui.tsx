import type * as React from 'react';

import { cn } from '@/lib/utils';

export const MONO_LABEL =
  'font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-musgo';

export function SectionTitle({
  id,
  title,
  hint,
}: {
  id?: string;
  title: string;
  hint?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="h-5 w-1 shrink-0 rounded-full bg-verde-pulso" />
        <h2
          id={id}
          className="text-[1.25rem] font-semibold leading-tight tracking-[-0.015em] text-grafite sm:text-[1.375rem]"
        >
          {title}
        </h2>
      </div>
      {hint ? <p className="max-w-2xl text-label leading-relaxed text-musgo">{hint}</p> : null}
    </header>
  );
}

export function PlanSection({
  id,
  title,
  hint,
  children,
}: {
  id: string;
  title: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex scroll-mt-28 flex-col gap-5">
      <SectionTitle id={id} title={title} hint={hint} />
      {children}
    </section>
  );
}

export function tileLayout(count: number): { columns: string; spanLast: boolean } {
  const mobile = count % 2 === 0 ? 'grid-cols-2' : 'grid-cols-1';
  const desktop =
    count === 1
      ? 'sm:grid-cols-1'
      : count % 3 === 0
        ? 'sm:grid-cols-3'
        : count === 4
          ? 'sm:grid-cols-4'
          : 'sm:grid-cols-2';
  return {
    columns: `${mobile} ${desktop}`,
    spanLast: count > 1 && count % 2 === 1 && count % 3 !== 0,
  };
}

export const HAIRLINE_GRID =
  'grid gap-px overflow-hidden rounded-2xl border border-border bg-border';

export function Tiles<T>({
  items,
  keyOf,
  label,
  columns,
  as = 'ul',
  children,
}: {
  items: readonly T[];
  keyOf: (item: T) => string;
  label?: string;
  columns?: string;
  as?: 'ul' | 'ol';
  children: (item: T, index: number) => React.ReactNode;
}) {
  const layout = tileLayout(items.length);
  const List = as;
  return (
    <List aria-label={label} className={cn(HAIRLINE_GRID, columns ?? layout.columns)}>
      {items.map((item, index) => (
        <li
          key={keyOf(item)}
          className={cn(
            'flex min-w-0 flex-col gap-1.5 bg-white p-4 sm:p-5',
            !columns && layout.spanLast && index === items.length - 1 && 'sm:col-span-2',
          )}
        >
          {children(item, index)}
        </li>
      ))}
    </List>
  );
}

export interface InfoItem {
  label: string;
  value: string;
  mono?: boolean;
}

export const PDF_BAND = 'bg-[#E8EEE6]';
export const PDF_LINE = 'border-[#D5DED2]';

function InfoRow({ item }: { item: InfoItem | null }) {
  if (!item)
    return <div aria-hidden="true" className={cn('max-sm:hidden sm:border-b', PDF_LINE)} />;
  return (
    <div className={cn('flex items-center justify-between gap-4 border-b py-2.5', PDF_LINE)}>
      <dt className="shrink-0 text-label font-semibold text-grafite">{item.label}:</dt>
      <dd
        className={cn(
          'min-w-0 text-right text-label text-grafite',
          item.mono && 'font-mono text-[0.8125rem] tabular-nums',
        )}
      >
        {item.value}
      </dd>
    </div>
  );
}

export function InfoGrid({
  items,
  columns,
}: {
  items?: readonly InfoItem[];
  columns?: readonly [readonly InfoItem[], readonly InfoItem[]];
}) {
  const half = Math.ceil((items?.length ?? 0) / 2);
  const [left, right] = columns ?? [items?.slice(0, half) ?? [], items?.slice(half) ?? []];
  const rows = Math.max(left.length, right.length);
  const pad = (list: readonly InfoItem[]) => [
    ...list,
    ...Array.from({ length: rows - list.length }, () => null),
  ];
  return (
    <dl
      style={{ '--rows': rows } as React.CSSProperties}
      className="grid gap-x-10 sm:grid-flow-col sm:grid-cols-2 sm:[grid-template-rows:repeat(var(--rows),auto)]"
    >
      {[...pad(left), ...pad(right)].map((item, index) => (
        <InfoRow key={item?.label ?? `vazio-${index}`} item={item} />
      ))}
    </dl>
  );
}

export function Eyebrow({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        'font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-petroleo',
        className,
      )}
    >
      {children}
    </p>
  );
}

export function SummaryCard({
  label,
  body,
  steps,
}: {
  label: string;
  body: string;
  steps: readonly string[];
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-white">
      <div className="flex flex-col gap-2 border-l-4 border-verde-pulso px-5 py-5 sm:px-6 sm:py-6">
        <Eyebrow>{label}</Eyebrow>
        {body ? <p className="text-body leading-relaxed text-grafite">{body}</p> : null}
      </div>
      <ol
        className={cn(
          'grid gap-px border-t border-border bg-border',
          steps.length === 3 ? 'sm:grid-cols-3' : steps.length === 2 ? 'sm:grid-cols-2' : '',
        )}
      >
        {steps.map((step, index) => (
          <li key={step} className="flex flex-col gap-1.5 bg-nevoa/60 px-5 py-4 sm:px-6">
            <span className="font-mono text-[0.8125rem] font-semibold tabular-nums text-petroleo">
              {String(index + 1).padStart(2, '0')}
            </span>
            <span className="text-label leading-relaxed text-grafite">{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function PlanCard({
  title,
  meta,
  guidance,
  children,
  as: Tag = 'article',
}: {
  title: React.ReactNode;
  meta?: readonly string[];
  guidance?: React.ReactNode;
  children: React.ReactNode;
  as?: 'article' | 'section';
}) {
  return (
    <Tag className={cn('overflow-hidden rounded-2xl border bg-white', PDF_LINE)}>
      <header className="flex flex-col gap-1.5 bg-petroleo px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6">
        <h3 className="text-[1.0625rem] font-bold leading-snug text-white sm:text-lg">{title}</h3>
        {meta && meta.length > 0 ? (
          <p className="shrink-0 font-mono text-[0.75rem] tabular-nums text-verde-pulso">
            {meta.join('  ·  ')}
          </p>
        ) : null}
      </header>
      {guidance ? (
        <div
          className={cn(
            'border-b bg-nevoa px-5 py-3.5 text-label leading-relaxed text-grafite sm:px-6',
            PDF_LINE,
          )}
        >
          {guidance}
        </div>
      ) : null}
      {children}
    </Tag>
  );
}

export const TH = 'font-mono text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-petroleo';

export function Legend({ items }: { items: readonly { term: string; text: string }[] }) {
  return (
    <dl className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl border border-border">
      {items.map((item) => (
        <div
          key={item.term}
          className="grid gap-1 px-5 py-3.5 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-4 sm:px-6"
        >
          <dt className="text-label font-semibold text-grafite">{item.term}</dt>
          <dd className="text-label leading-relaxed text-musgo">{item.text}</dd>
        </div>
      ))}
    </dl>
  );
}
