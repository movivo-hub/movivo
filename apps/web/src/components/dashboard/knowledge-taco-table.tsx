'use client';

import { ChevronDown, Columns3, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import type { TacoCatalogFood, TacoFoodsResponse } from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { deleteTacoFood, getTacoFoods } from '@/lib/control-center-api';
import { cn } from '@/lib/utils';

import {
  CONTROL_H,
  FOCUS_RING,
  ResultCount,
  SortableTh,
  TD,
  TD_NUM,
  THEAD_ROW,
  TableEmptyRow,
  TablePagination,
  TableScroll,
  type SortDirection,
} from './control-center-table';
import { ConfirmAction } from './confirm-action';
import { ResourceState, useControlCenterResource } from './control-center-ui';
import { TacoFoodFormDialog } from './knowledge-taco-food-form';

const PAGE_SIZE = 25;
const NO_VALUE = '—';

const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

interface Column {
  key: string;
  label: string;
  title: string;
  short: string;
  value: (food: TacoCatalogFood) => number | null;
}

const MACROS: readonly Column[] = [
  {
    key: 'energyKcal',
    label: 'kcal',
    title: 'Energia (kcal)',
    short: 'kcal',
    value: (f) => f.per100g.energyKcal,
  },
  {
    key: 'proteinG',
    label: 'Prot. (g)',
    title: 'Proteína (g)',
    short: 'Prot.',
    value: (f) => f.per100g.proteinG,
  },
  {
    key: 'fatG',
    label: 'Lip. (g)',
    title: 'Lipídeos (g)',
    short: 'Lip.',
    value: (f) => f.per100g.fatG,
  },
  {
    key: 'carbsG',
    label: 'Carb. (g)',
    title: 'Carboidrato (g)',
    short: 'Carb.',
    value: (f) => f.per100g.carbsG,
  },
  {
    key: 'fiberG',
    label: 'Fibra (g)',
    title: 'Fibra (g)',
    short: 'Fibra',
    value: (f) => f.per100g.fiberG,
  },
];

const micro = (key: string, label: string, title: string): Column => ({
  key,
  label,
  title,
  short: label,
  value: (food) => food.per100g.micros[key] ?? null,
});

const MICROS: readonly Column[] = [
  micro('calcium_mg', 'Cálcio', 'Cálcio (mg)'),
  micro('magnesium_mg', 'Magnésio', 'Magnésio (mg)'),
  micro('iron_mg', 'Ferro', 'Ferro (mg)'),
  micro('sodium_mg', 'Sódio', 'Sódio (mg)'),
  micro('potassium_mg', 'Potássio', 'Potássio (mg)'),
  micro('zinc_mg', 'Zinco', 'Zinco (mg)'),
  micro('vitamin_c_mg', 'Vit. C', 'Vitamina C (mg)'),
  micro('cholesterol_mg', 'Colest.', 'Colesterol (mg)'),
];

const NUM = cn(TD_NUM, 'px-2.5');
const SELECT = cn(
  'w-full cursor-pointer appearance-none rounded-md border border-input bg-background pr-10 pl-3 text-label',
  CONTROL_H,
  FOCUS_RING,
);

function SelectArrow() {
  return (
    <ChevronDown
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
    />
  );
}

function plain(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');
}

function format(value: number | null): string {
  return value === null ? NO_VALUE : number.format(value);
}

interface Sort {
  key: string;
  direction: SortDirection;
}

function sortFoods(foods: readonly TacoCatalogFood[], sort: Sort, columns: readonly Column[]) {
  const sign = sort.direction === 'asc' ? 1 : -1;
  const column = columns.find((candidate) => candidate.key === sort.key);
  return [...foods].sort((a, b) => {
    if (sort.key === 'code') return sign * a.code.localeCompare(b.code, 'pt-BR', { numeric: true });
    if (!column) {
      const key = sort.key === 'category' ? 'category' : 'name';
      return sign * a[key].localeCompare(b[key], 'pt-BR');
    }
    const x = column.value(a);
    const y = column.value(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return sign * (x - y);
  });
}

const STICKY = 'sticky left-0 z-10 bg-card';

const shownCode = (food: TacoCatalogFood) => (/^\d+$/.test(food.code) ? food.code : NO_VALUE);

function OriginBadge({ origin }: { origin: string }) {
  return (
    <span
      title={`Complemento: valores de ${origin}, não da TACO`}
      className="ml-2 inline-flex h-5 items-center rounded-full border border-border bg-secondary px-2 align-middle text-[11px] font-medium whitespace-nowrap text-secondary-foreground"
    >
      {origin}
    </span>
  );
}

const SORT_OPTIONS: ReadonlyArray<{ key: string; label: string; direction: SortDirection }> = [
  { key: 'code', label: 'Ordem da tabela', direction: 'asc' },
  { key: 'name', label: 'Nome (A–Z)', direction: 'asc' },
  { key: 'energyKcal', label: 'Mais calóricos', direction: 'desc' },
  { key: 'proteinG', label: 'Mais proteína', direction: 'desc' },
  { key: 'fatG', label: 'Mais lipídeos', direction: 'desc' },
  { key: 'carbsG', label: 'Mais carboidrato', direction: 'desc' },
];

export function TacoFoodsTable({
  canEdit = false,
  onChanged,
}: {
  canEdit?: boolean;
  onChanged?: () => void;
} = {}) {
  const load = useCallback((signal?: AbortSignal) => getTacoFoods(signal), []);
  const { data, error, forbidden, loading, refresh, setData } = useControlCenterResource(load);
  const [editing, setEditing] = useState<TacoCatalogFood | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [micros, setMicros] = useState(false);
  const [sort, setSort] = useState<Sort>({ key: 'code', direction: 'asc' });
  const [page, setPage] = useState(1);

  const foods = useMemo(() => data?.data.foods ?? [], [data]);
  const columns = useMemo(() => (micros ? [...MACROS, ...MICROS] : MACROS), [micros]);
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const food of foods) counts.set(food.category, (counts.get(food.category) ?? 0) + 1);
    return [...counts].sort(([a], [b]) => a.localeCompare(b, 'pt-BR'));
  }, [foods]);

  const rows = useMemo(() => {
    const needle = plain(query.trim());
    const filtered = foods.filter(
      (food) =>
        (!category || food.category === category) &&
        (!needle || plain(`${food.name} ${food.code}`).includes(needle)),
    );
    return sortFoods(filtered, sort, [...MACROS, ...MICROS]);
  }, [foods, query, category, sort]);

  const saved = (response: TacoFoodsResponse, message: string) => {
    setData(response);
    setEditing(undefined);
    setNotice(message);
    onChanged?.();
  };

  if (!data) {
    return (
      <ResourceState
        loading={loading}
        error={error}
        forbidden={forbidden}
        onRetry={() => void refresh()}
      />
    );
  }

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const first = (current - 1) * PAGE_SIZE;
  const visible = rows.slice(first, first + PAGE_SIZE);
  const filtered = Boolean(query.trim() || category);

  function sortBy(key: string, numeric: boolean) {
    setPage(1);
    setSort((previous) =>
      previous.key === key
        ? { key, direction: previous.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: numeric ? 'desc' : 'asc' },
    );
  }

  const header = (
    key: string,
    label: string,
    numeric: boolean,
    className?: string,
    title?: string,
  ) => (
    <SortableTh
      key={key}
      label={label}
      title={title}
      active={sort.key === key}
      direction={sort.direction}
      onSort={() => sortBy(key, numeric)}
      className={className}
    />
  );

  return (
    <section aria-labelledby="taco-foods-title" className="@container">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="taco-foods-title" className="text-label font-semibold">
          Alimentos da base
        </h3>
        <p className="text-xs text-muted-foreground">
          Composição por 100 g de parte comestível (micronutrientes em mg). “—” é não analisado.
          {foods.some((food) => food.origin)
            ? ' Itens com selo são complementos de outra fonte, não da TACO.'
            : ''}
        </p>
      </div>

      <div className="mt-3 rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <label className="relative block min-w-52 grow basis-full @xl:basis-0">
            <span className="sr-only">Buscar alimento</span>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Buscar por nome ou número"
              className={cn(
                'w-full rounded-md border border-input bg-background pr-3 pl-9 text-label',
                CONTROL_H,
                FOCUS_RING,
              )}
            />
          </label>
          <label className="relative block min-w-0 grow @xl:grow-0">
            <span className="sr-only">Filtrar por categoria</span>
            <select
              value={category}
              onChange={(event) => {
                setCategory(event.target.value);
                setPage(1);
              }}
              className={cn(SELECT, '@xl:max-w-64')}
            >
              <option value="">Todas as categorias</option>
              {categories.map(([name, count]) => (
                <option key={name} value={name}>
                  {name} ({count})
                </option>
              ))}
            </select>
            <SelectArrow />
          </label>
          <label className="relative block min-w-0 grow @2xl:hidden">
            <span className="sr-only">Ordenar por</span>
            <select
              value={sort.key}
              onChange={(event) => {
                const key = event.target.value;
                setPage(1);
                setSort({
                  key,
                  direction: SORT_OPTIONS.find((o) => o.key === key)?.direction ?? 'asc',
                });
              }}
              className={SELECT}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
              {!SORT_OPTIONS.some((option) => option.key === sort.key) ? (
                <option value={sort.key}>Outra coluna</option>
              ) : null}
            </select>
            <SelectArrow />
          </label>
          <Button
            type="button"
            variant={micros ? 'secondary' : 'outline'}
            aria-pressed={micros}
            className={CONTROL_H}
            onClick={() => setMicros((previous) => !previous)}
          >
            <Columns3 aria-hidden="true" />
            Micronutrientes
          </Button>
          {canEdit ? (
            <Button type="button" className={CONTROL_H} onClick={() => setEditing(null)}>
              <Plus aria-hidden="true" />
              Novo alimento
            </Button>
          ) : null}
        </div>
        {notice ? (
          <p
            role="status"
            className="border-b border-border px-4 py-2 text-xs text-muted-foreground"
          >
            {notice}
          </p>
        ) : null}

        <div className="hidden @2xl:block">
          <TableScroll label="Tabela de alimentos da TACO">
            <table className="w-full text-label">
              <caption className="sr-only">Alimentos da TACO importados, por 100 g</caption>
              <thead>
                <tr className={THEAD_ROW}>
                  {header('code', 'Nº', false)}
                  {header('name', 'Alimento', false, cn(STICKY, 'text-left'))}
                  {header('category', 'Categoria', false)}
                  {columns.map((column) =>
                    header(column.key, column.label, true, undefined, column.title),
                  )}
                  {canEdit ? (
                    <th scope="col" className="px-2 py-2.5 text-center text-xs font-medium">
                      <span className="sr-only">Ações</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {visible.length === 0 ? (
                  <TableEmptyRow colSpan={3 + columns.length + (canEdit ? 1 : 0)}>
                    Nenhum alimento encontrado com esses filtros.
                  </TableEmptyRow>
                ) : (
                  visible.map((food) => (
                    <tr
                      key={food.id}
                      className="group divide-x divide-border border-b border-border last:border-b-0"
                    >
                      <td
                        className={cn(
                          NUM,
                          'text-muted-foreground transition-colors group-hover:bg-muted',
                        )}
                      >
                        <span title={food.code}>{shownCode(food)}</span>
                      </td>
                      <td
                        className={cn(
                          TD,
                          STICKY,
                          'min-w-52 font-medium transition-colors group-hover:bg-muted',
                        )}
                      >
                        {food.name}
                        {food.origin ? <OriginBadge origin={food.origin} /> : null}
                      </td>
                      <td
                        className={cn(
                          TD,
                          'max-w-44 min-w-32 text-xs text-muted-foreground transition-colors group-hover:bg-muted',
                        )}
                      >
                        {food.category}
                      </td>
                      {columns.map((column) => (
                        <td
                          key={column.key}
                          className={cn(NUM, 'transition-colors group-hover:bg-muted')}
                        >
                          {format(column.value(food))}
                        </td>
                      ))}
                      {canEdit ? (
                        <td className="px-1.5 py-1 align-middle transition-colors group-hover:bg-muted">
                          <FoodActions
                            food={food}
                            onEdit={() => setEditing(food)}
                            onDeleted={(response) =>
                              saved(response, `${food.name} foi excluído da base.`)
                            }
                          />
                        </td>
                      ) : null}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </TableScroll>
        </div>

        <div className="@2xl:hidden">
          {visible.length === 0 ? (
            <p className="px-4 py-10 text-center text-label text-muted-foreground">
              Nenhum alimento encontrado com esses filtros.
            </p>
          ) : (
            <ul aria-label="Alimentos da TACO" className="divide-y divide-border">
              {visible.map((food) => (
                <li key={food.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 text-label font-medium break-words">
                      {food.name}
                      {food.origin ? <OriginBadge origin={food.origin} /> : null}
                    </p>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">
                      Nº {shownCode(food)}
                    </span>
                    {canEdit ? (
                      <FoodActions
                        food={food}
                        onEdit={() => setEditing(food)}
                        onDeleted={(response) =>
                          saved(response, `${food.name} foi excluído da base.`)
                        }
                      />
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">{food.category}</p>
                  <dl className="mt-2 grid grid-cols-5 gap-2">
                    {MACROS.map((column) => (
                      <div key={column.key} className="min-w-0">
                        <dt className="text-xs text-muted-foreground">{column.short}</dt>
                        <dd className="font-mono text-label tabular-nums">
                          {format(column.value(food))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {micros ? (
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border pt-2">
                      {MICROS.map((column) => (
                        <div key={column.key} className="flex items-baseline justify-between gap-2">
                          <dt className="text-xs text-muted-foreground">{column.short}</dt>
                          <dd className="font-mono text-xs tabular-nums">
                            {format(column.value(food))}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border px-4 py-2.5">
          <ResultCount
            from={rows.length === 0 ? 0 : first + 1}
            to={first + visible.length}
            total={rows.length}
            noun={filtered ? `alimento(s) filtrado(s)` : 'alimento(s)'}
          />
          {totalPages > 1 ? (
            <TablePagination
              label="Páginas da tabela da TACO"
              page={current}
              totalPages={totalPages}
              onPageChange={setPage}
            />
          ) : null}
        </div>
      </div>
      {editing !== undefined ? (
        <TacoFoodFormDialog
          key={editing?.id ?? 'novo'}
          open
          food={editing}
          categories={categories.map(([name]) => name)}
          onOpenChange={(open) => {
            if (!open) setEditing(undefined);
          }}
          onSaved={(response) =>
            saved(response, editing ? 'Alimento atualizado.' : 'Alimento adicionado à base.')
          }
        />
      ) : null}
    </section>
  );
}

function FoodActions({
  food,
  onEdit,
  onDeleted,
}: {
  food: TacoCatalogFood;
  onEdit: () => void;
  onDeleted: (response: TacoFoodsResponse) => void;
}) {
  return (
    <div className="flex shrink-0 items-center justify-center gap-0.5">
      <button
        type="button"
        aria-label={`Editar ${food.name}`}
        title="Editar alimento"
        onClick={onEdit}
        className={cn(
          FOCUS_RING,
          'grid size-9 place-items-center rounded-md text-muted-foreground transition-[color,background-color,transform] duration-150 hover:bg-secondary hover:text-foreground active:scale-[0.97]',
        )}
      >
        <Pencil aria-hidden="true" className="size-4" />
      </button>
      <ConfirmAction
        triggerLabel={`Excluir ${food.name}`}
        triggerIcon={Trash2}
        triggerVariant="ghost"
        triggerSize="icon"
        title="Excluir este alimento?"
        description={`${food.name} sai da base que os agentes usam para montar refeições e registrar o que o aluno comeu. Planos e registros já feitos não mudam.`}
        confirmLabel="Excluir"
        onConfirm={async () => onDeleted(await deleteTacoFood(food.id))}
      />
    </div>
  );
}
