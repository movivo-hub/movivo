'use client';

import type { ControlCenterStudentSummary } from '@movivo/shared';
import { Search, UsersRound } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { getStudents } from '@/lib/control-center-api';
import { cn } from '@/lib/utils';

import {
  CONTROL_H,
  FIELD_BOX,
  FOCUS_RING,
  FieldDivider,
  FilterBar,
  FilterField,
  FilterFieldset,
  FilterSelect,
  FilterSelectOption,
  ResultCount,
  SortableTh,
  StatusBadge,
  TBODY_ROW,
  TD,
  TD_NUM,
  THEAD_ROW,
  TableCard,
  TableEmptyRow,
  TableFooter,
  TablePagination,
  TableScroll,
} from './control-center-table';
import type { FilterChip, SortDirection } from './control-center-table';
import {
  EmptyState,
  ResourceState,
  SectorHeader,
  useControlCenterResource,
} from './control-center-ui';
import { formatPhone } from '@/lib/phone-mask';

const PAGE_SIZE = 50;

function visibleName(name: string | null): string {
  return name?.trim() || 'Nome não informado';
}

function visibleValue(value: string | null): string {
  return value?.trim() || 'Não informado';
}

const PLAN_LABELS: Record<string, string> = {
  MONTHLY: 'Mensal',
  QUARTERLY: 'Trimestral',
  SEMIANNUAL: 'Semestral',
  ANNUAL: 'Anual',
};
const PLAN_FILTER_OPTIONS = ['Teste', 'Mensal', 'Trimestral', 'Semestral', 'Anual'] as const;

interface StudentFilters {
  query: string;
  status: '' | 'Ativo' | 'Desativado';
  plan: '' | (typeof PLAN_FILTER_OPTIONS)[number];
  enrolledFrom: string;
  enrolledTo: string;
}

const EMPTY_FILTERS: StudentFilters = {
  query: '',
  status: '',
  plan: '',
  enrolledFrom: '',
  enrolledTo: '',
};

function planLabel(student: ControlCenterStudentSummary): string {
  if (student.subscriptionStatus === 'TRIALING') return 'Teste';
  if (student.subscriptionPlan)
    return PLAN_LABELS[student.subscriptionPlan] ?? student.subscriptionPlan;
  return 'Não informado';
}

function isSubscriptionActive(student: ControlCenterStudentSummary): boolean {
  return student.subscriptionStatus === 'ACTIVE' || student.subscriptionStatus === 'TRIALING';
}

function statusLabel(student: ControlCenterStudentSummary): 'Ativo' | 'Desativado' {
  return isSubscriptionActive(student) ? 'Ativo' : 'Desativado';
}

function formatEnrolledAt(value: string | null): string {
  if (!value) return 'Não informado';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Não informado'
    : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(date);
}

function formatDay(value: string): string {
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

type SortKey = 'name' | 'status' | 'plan' | 'phone' | 'email' | 'enrolledAt';

const SORT_COLUMNS: ReadonlyArray<{ key: SortKey; label: string }> = [
  { key: 'name', label: 'Nome' },
  { key: 'status', label: 'Status' },
  { key: 'plan', label: 'Plano' },
  { key: 'phone', label: 'WhatsApp' },
  { key: 'email', label: 'E-mail' },
  { key: 'enrolledAt', label: 'Data de inscrição' },
];

function sortValue(student: ControlCenterStudentSummary, key: SortKey): string {
  switch (key) {
    case 'status':
      return statusLabel(student);
    case 'plan':
      return planLabel(student);
    case 'name':
      return visibleName(student.name);
    case 'phone':
      return student.phoneNumber;
    case 'email':
      return visibleValue(student.email);
    case 'enrolledAt':
      return student.enrolledAt ?? '';
  }
}

export function StudentsDashboard() {
  const load = useCallback((signal?: AbortSignal) => getStudents(signal), []);
  const { data, error, forbidden, loading, refresh, updatedAt } = useControlCenterResource(load);
  const [form, setForm] = useState<StudentFilters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<StudentFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({
    key: 'enrolledAt',
    direction: 'desc',
  });
  const [page, setPage] = useState(1);

  function toggleSort(key: SortKey) {
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: 'asc' },
    );
  }

  function searchStudents(event: FormEvent) {
    event.preventDefault();
    setApplied(form);
  }

  function clearFilters() {
    setForm(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
  }

  function removeFilter(patch: Partial<StudentFilters>) {
    setForm((current) => ({ ...current, ...patch }));
    setApplied((current) => ({ ...current, ...patch }));
  }

  const allStudents = data?.data.students ?? [];
  const students = useMemo(() => {
    const normalized = applied.query.trim().toLocaleLowerCase('pt-BR');
    const filtered = (data?.data.students ?? []).filter((student) => {
      if (applied.status && statusLabel(student) !== applied.status) return false;
      if (applied.plan && planLabel(student) !== applied.plan) return false;
      if (applied.enrolledFrom || applied.enrolledTo) {
        if (!student.enrolledAt) return false;
        const enrolledDay = student.enrolledAt.slice(0, 10);
        if (applied.enrolledFrom && applied.enrolledTo) {
          if (enrolledDay < applied.enrolledFrom || enrolledDay > applied.enrolledTo) return false;
        } else if (applied.enrolledFrom) {
          if (enrolledDay !== applied.enrolledFrom) return false;
        } else if (applied.enrolledTo) {
          if (enrolledDay !== applied.enrolledTo) return false;
        }
      }
      if (!normalized) return true;
      return [student.name, student.email, student.phoneNumber]
        .filter(Boolean)
        .some((value) => value?.toLocaleLowerCase('pt-BR').includes(normalized));
    });
    const direction = sort.direction === 'asc' ? 1 : -1;
    return [...filtered].sort(
      (a, b) => sortValue(a, sort.key).localeCompare(sortValue(b, sort.key), 'pt-BR') * direction,
    );
  }, [data, applied, sort]);

  const chips: FilterChip[] = (() => {
    const active: FilterChip[] = [];
    const query = applied.query.trim();
    if (query) {
      active.push({
        key: 'query',
        label: `Busca: "${query}"`,
        removeLabel: 'Remover filtro Busca',
        onRemove: () => removeFilter({ query: '' }),
      });
    }
    if (applied.status) {
      active.push({
        key: 'status',
        label: `Status: ${applied.status}`,
        removeLabel: 'Remover filtro Status',
        onRemove: () => removeFilter({ status: '' }),
      });
    }
    if (applied.plan) {
      active.push({
        key: 'plan',
        label: `Plano: ${applied.plan}`,
        removeLabel: 'Remover filtro Plano',
        onRemove: () => removeFilter({ plan: '' }),
      });
    }
    if (applied.enrolledFrom || applied.enrolledTo) {
      const period =
        applied.enrolledFrom && applied.enrolledTo
          ? `${formatDay(applied.enrolledFrom)} – ${formatDay(applied.enrolledTo)}`
          : formatDay(applied.enrolledFrom || applied.enrolledTo);
      active.push({
        key: 'period',
        label: `Período: ${period}`,
        removeLabel: 'Remover filtro Período de inscrição',
        onRemove: () => removeFilter({ enrolledFrom: '', enrolledTo: '' }),
      });
    }
    return active;
  })();

  useEffect(() => {
    setPage(1);
  }, [applied, sort]);

  const totalPages = Math.max(1, Math.ceil(students.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStudents = students.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const rangeStart = students.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(currentPage * PAGE_SIZE, students.length);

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

  return (
    <div>
      <SectorHeader
        title="Base de Alunos"
        icon={UsersRound}
        updatedAt={updatedAt}
        refreshing={loading}
        onRefresh={() => void refresh()}
      />

      {error ? (
        <p role="alert" className="mt-4 rounded-lg border border-coral bg-card p-3 text-label">
          {error} Os dados abaixo são da última atualização concluída.
        </p>
      ) : null}

      {allStudents.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            title="Nenhum aluno neste escopo"
            description="A lista será preenchida quando houver alunos atribuídos a este acesso."
          />
        </div>
      ) : (
        <>
          <FilterBar
            label="Filtros da base de alunos"
            onSubmit={searchStudents}
            chips={chips}
            actions={
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={CONTROL_H}
                  onClick={clearFilters}
                >
                  Limpar filtro
                </Button>
                <Button type="submit" size="sm" className={CONTROL_H}>
                  <Search aria-hidden="true" />
                  Buscar
                </Button>
              </>
            }
          >
            <FilterField label="Buscar" className="lg:w-full">
              <span className={cn(FIELD_BOX, CONTROL_H)}>
                <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <input
                  type="search"
                  value={form.query}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, query: event.target.value }))
                  }
                  className="min-w-0 flex-1 bg-transparent text-label outline-none"
                  placeholder="Nome, WhatsApp, e-mail"
                />
              </span>
            </FilterField>

            <FilterField label="Status da assinatura" className="lg:w-32">
              <FilterSelect
                value={form.status}
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    status: value as StudentFilters['status'],
                  }))
                }
              >
                <FilterSelectOption value="">Todos</FilterSelectOption>
                <FilterSelectOption value="Ativo">Ativo</FilterSelectOption>
                <FilterSelectOption value="Desativado">Desativado</FilterSelectOption>
              </FilterSelect>
            </FilterField>

            <FilterField label="Plano" className="lg:w-30">
              <FilterSelect
                value={form.plan}
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    plan: value as StudentFilters['plan'],
                  }))
                }
              >
                <FilterSelectOption value="">Todos</FilterSelectOption>
                {PLAN_FILTER_OPTIONS.map((option) => (
                  <FilterSelectOption key={option} value={option}>
                    {option}
                  </FilterSelectOption>
                ))}
              </FilterSelect>
            </FilterField>

            <FilterFieldset legend="Período de inscrição" className="lg:w-100">
              <span className={cn(FIELD_BOX, CONTROL_H)}>
                <input
                  type="date"
                  aria-label="Período de inscrição, de"
                  value={form.enrolledFrom}
                  max={form.enrolledTo || undefined}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, enrolledFrom: event.target.value }))
                  }
                  className="min-w-0 flex-1 bg-transparent font-mono text-xs outline-none [color-scheme:light] dark:[color-scheme:dark]"
                />
                <FieldDivider />
                <input
                  type="date"
                  aria-label="Período de inscrição, até"
                  value={form.enrolledTo}
                  min={form.enrolledFrom || undefined}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, enrolledTo: event.target.value }))
                  }
                  className="min-w-0 flex-1 bg-transparent font-mono text-xs outline-none [color-scheme:light] dark:[color-scheme:dark]"
                />
              </span>
            </FilterFieldset>
          </FilterBar>

          <TableCard>
            <TableScroll label="Tabela da base de alunos">
              <table className="w-full min-w-[820px] text-label">
                <thead>
                  <tr className={THEAD_ROW}>
                    {SORT_COLUMNS.map((column) => (
                      <SortableTh
                        key={column.key}
                        label={column.label}
                        active={sort.key === column.key}
                        direction={sort.direction}
                        onSort={() => toggleSort(column.key)}
                      />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageStudents.map((student) => (
                    <tr key={student.id} className={TBODY_ROW}>
                      <td className={TD}>
                        <Link
                          href={`/dashboard/alunos/${student.id}`}
                          className={cn(
                            'font-medium underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground',
                            FOCUS_RING,
                          )}
                        >
                          {visibleName(student.name)}
                        </Link>
                      </td>
                      <td className={TD}>
                        <StatusBadge
                          tone={isSubscriptionActive(student) ? 'positive' : 'attention'}
                        >
                          {statusLabel(student)}
                        </StatusBadge>
                      </td>
                      <td className={TD}>{planLabel(student)}</td>
                      <td className={cn(TD, 'font-mono text-xs whitespace-nowrap')}>
                        {formatPhone(student.phoneNumber)}
                      </td>
                      <td className={TD}>{visibleValue(student.email)}</td>
                      <td className={cn(TD_NUM, 'text-left')}>
                        {formatEnrolledAt(student.enrolledAt)}
                      </td>
                    </tr>
                  ))}
                  {students.length === 0 ? (
                    <TableEmptyRow colSpan={SORT_COLUMNS.length}>
                      Nenhum aluno encontrado para os filtros aplicados.
                    </TableEmptyRow>
                  ) : null}
                </tbody>
              </table>
            </TableScroll>

            <TableFooter>
              <ResultCount
                from={rangeStart}
                to={rangeEnd}
                total={students.length}
                noun="aluno(s)"
              />
              {totalPages > 1 ? (
                <TablePagination
                  label="Paginação da base de alunos"
                  page={currentPage}
                  totalPages={totalPages}
                  onPageChange={setPage}
                />
              ) : null}
            </TableFooter>
          </TableCard>
        </>
      )}
    </div>
  );
}
