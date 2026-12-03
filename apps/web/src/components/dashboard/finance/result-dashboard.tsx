'use client';

import { Calculator, Plus, Search, Undo2 } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import {
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_RECURRENCE_LABELS,
  type ExpenseCategory,
  type ExpenseItem,
  type ExpenseRecurrencePeriod,
  type ResultDashboard as ResultData,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { getResultDashboard } from '@/lib/control-center-api';
import { cn } from '@/lib/utils';

import { StatusBadge } from '../control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import { INPUT_CLASS, SelectInput } from '../marketing/form-ui';
import {
  BarList,
  KpiStrip,
  MarketingSkeleton,
  Notice,
  Panel,
  PanelGrid,
  TabbedPanel,
} from '../marketing/marketing-ui';
import { ExpenseFormDialog, ReverseExpenseDialog } from './expense-forms';
import {
  count,
  DataTable,
  money,
  moneyCompact,
  moneyRound,
  monthName,
  MonthlyBars,
  pct,
  shortDay,
  signedMoney,
  ValueRow,
  fromFirstActivity,
  monthYear,
  type Column,
} from './finance-ui';

type Series = 'revenue' | 'cost' | 'result' | 'margin';

const categoryLabel = (category: string) =>
  EXPENSE_CATEGORY_LABELS[category as ExpenseCategory] ?? 'Outros';

const isEmptyMonth = (item: ResultData['monthly'][number]) => !item.revenueCents && !item.costCents;

const margin = (revenue: number, result: number) => (revenue > 0 ? (result / revenue) * 100 : null);

export function ResultDashboard({ canWrite = false }: { canWrite?: boolean }) {
  const load = useCallback((signal?: AbortSignal) => getResultDashboard(signal), []);
  const state = useControlCenterResource(load);
  const [series, setSeries] = useState<Series>('result');
  const [creating, setCreating] = useState(false);
  const [reversing, setReversing] = useState<ExpenseItem | null>(null);

  if (!state.data) {
    return state.loading && !state.error ? (
      <MarketingSkeleton />
    ) : (
      <ResourceState
        loading={state.loading}
        error={state.error}
        forbidden={state.forbidden}
        onRetry={() => void state.refresh()}
      />
    );
  }
  const { data, meta } = state.data;
  const refresh = () => void state.refresh();

  return (
    <div>
      <SectorHeader
        title="Resultado & Projeção"
        icon={Calculator}
        meta={meta}
        refreshing={state.loading}
        onRefresh={refresh}
      />
      {state.error ? (
        <Notice tone="warning" title="A última atualização falhou">
          {state.error}
        </Notice>
      ) : null}

      <Headline data={data} series={series} onSeries={setSeries} />

      <PanelGrid>
        <TabbedPanel<'month' | 'year'>
          title="Para onde vai o dinheiro"
          description="Custos por categoria. Anúncios e taxas de pagamento entram sozinhos."
          tabs={[
            { id: 'month', label: `${monthName(data.currentMonth)}` },
            { id: 'year', label: 'Últimos 12 meses' },
          ]}
          render={(tab) => (
            <Categories
              rows={tab === 'month' ? data.costByCategoryMonth : data.costByCategoryYear}
            />
          )}
        />
        <PerSubscriber data={data} />
      </PanelGrid>

      <Panel
        className="mt-4"
        title="Mês a mês"
        description="Quanto entrou, quanto saiu e quanto sobrou em cada mês. O mês atual ainda não terminou."
      >
        <MonthTable rows={data.monthly} />
      </Panel>

      <Projection projection={data.projection} />

      <Expenses
        expenses={data.expenses}
        canWrite={canWrite}
        onCreate={() => setCreating(true)}
        onReverse={setReversing}
      />

      <ExpenseFormDialog open={creating} onOpenChange={setCreating} onSaved={refresh} />
      <ReverseExpenseDialog
        expense={reversing}
        onOpenChange={(open) => (open ? null : setReversing(null))}
        onSaved={refresh}
      />
    </div>
  );
}

function Headline({
  data,
  series,
  onSeries,
}: {
  data: ResultData;
  series: Series;
  onSeries: (series: Series) => void;
}) {
  const current = data.monthly.at(-1);
  const previous = data.monthly.at(-2);
  const month = monthName(data.currentMonth).toLowerCase();
  const result = current?.resultCents ?? 0;
  const currentMargin = margin(current?.revenueCents ?? 0, result);
  const points = useMemo(
    () =>
      fromFirstActivity(data.monthly, isEmptyMonth).map((item) => ({
        month: item.month,
        value:
          series === 'revenue'
            ? item.revenueCents
            : series === 'cost'
              ? item.costCents
              : series === 'result'
                ? item.resultCents
                : (margin(item.revenueCents, item.resultCents) ?? 0),
      })),
    [data.monthly, series],
  );
  const labels: Record<Series, string> = {
    revenue: 'Recebido',
    cost: 'Custos',
    result: 'Resultado',
    margin: 'Margem',
  };
  const isMoney = series !== 'margin';

  return (
    <KpiStrip
      label="Resultado do mês"
      selected={series}
      onSelect={(id) => onSeries(id as Series)}
      items={[
        {
          id: 'revenue',
          label: `Recebido em ${month}`,
          value: moneyRound(current?.revenueCents),
          hint: `Pagamentos que entraram · mês passado ${moneyRound(previous?.revenueCents)}`,
        },
        {
          id: 'cost',
          label: `Custos em ${month}`,
          value: moneyRound(current?.costCents),
          hint: `Despesas, anúncios e taxas · mês passado ${moneyRound(previous?.costCents)}`,
        },
        {
          id: 'result',
          label: `Resultado em ${month}`,
          value: result < 0 ? `−${moneyRound(-result)}` : moneyRound(result),
          hint:
            result > 0
              ? 'Sobrou dinheiro no mês (lucro)'
              : result < 0
                ? 'Saiu mais do que entrou (prejuízo)'
                : 'Entrou o mesmo que saiu',
        },
        {
          id: 'margin',
          label: 'Margem',
          value: pct(currentMargin),
          hint:
            currentMargin === null
              ? 'Sem recebimentos no mês para calcular'
              : `De cada R$ 100 recebidos, ${currentMargin >= 0 ? 'sobram' : 'faltam'} ${money(Math.abs(Math.round(currentMargin * 100)))}`,
        },
      ]}
    >
      <p className="mb-2 px-2 text-xs text-muted-foreground">
        {labels[series]} mês a mês, desde o primeiro movimento (até 12 meses). O mês atual aparece
        mais claro porque ainda não terminou.
      </p>
      <MonthlyBars
        label={labels[series]}
        points={points}
        format={isMoney ? (value) => money(value) : (value) => pct(value)}
        axisFormat={isMoney ? moneyCompact : (value) => pct(value)}
      />
    </KpiStrip>
  );
}

function Categories({ rows }: { rows: ResultData['costByCategoryMonth'] }) {
  const total = rows.reduce((sum, row) => sum + row.amountCents, 0);
  return (
    <BarList
      valueLabel="Valor"
      emptyText="Nenhum custo registrado neste período."
      format={(value) => money(value)}
      rows={rows.map((row) => ({
        key: row.category,
        label: categoryLabel(row.category),
        value: row.amountCents,
        secondary: pct(total > 0 ? (row.amountCents / total) * 100 : null),
      }))}
    />
  );
}

function PerSubscriber({ data }: { data: ResultData }) {
  const { perSubscriber, ai } = data;
  const left =
    perSubscriber.revenueCents !== null && perSubscriber.costCents !== null
      ? perSubscriber.revenueCents - perSubscriber.costCents
      : null;
  return (
    <Panel
      title="Por assinante, por mês"
      description={`Média sobre os ${count(perSubscriber.payingSubscribers)} assinantes pagantes de hoje.`}
    >
      {perSubscriber.payingSubscribers === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">
          Sem assinantes pagantes ainda: a conta por assinante aparece com o primeiro pagamento.
        </p>
      ) : (
        <div className="divide-y divide-border">
          <ValueRow
            label="Paga em média"
            hint="Valor mensal da assinatura, já com descontos"
            value={money(perSubscriber.revenueCents)}
          />
          <ValueRow
            label="Custa em média"
            hint="Custos do mês divididos pelos assinantes"
            value={money(perSubscriber.costCents)}
          />
          <ValueRow
            label="Inteligência artificial"
            hint={`Estimativa dos últimos ${ai.windowDays} dias, por assinante`}
            value={money(perSubscriber.aiCostCents)}
          />
          <ValueRow
            label="Sobra por assinante"
            value={left === null ? '—' : signedMoney(left)}
            tone={left === null ? 'neutral' : left >= 0 ? 'positive' : 'negative'}
            strong
          />
        </div>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        A IA é calculada a cada conversa pelo preço do provedor
        {ai.costCents !== null ? ` (${money(ai.costCents)} em ${ai.windowDays} dias)` : ''}. A
        fatura real deve ser lançada como despesa em “Inteligência artificial”.
        {ai.unpricedJobs > 0
          ? ` ${count(ai.unpricedJobs)} chamadas ficaram sem preço cadastrado e não entram na conta.`
          : ''}
      </p>
    </Panel>
  );
}

function MonthTable({ rows }: { rows: ResultData['monthly'] }) {
  const ordered = fromFirstActivity(rows, isEmptyMonth, 1).reverse();
  const columns: Column<ResultData['monthly'][number]>[] = [
    { key: 'month', label: 'Mês', width: '13%', render: (row) => monthYear(row.month) },
    {
      key: 'revenue',
      label: 'Recebido',
      width: '13%',
      align: 'right',
      render: (row) => money(row.revenueCents),
    },
    {
      key: 'expenses',
      label: 'Despesas',
      width: '13%',
      align: 'right',
      render: (row) => money(row.expensesCents),
    },
    {
      key: 'ads',
      label: 'Anúncios',
      width: '12%',
      align: 'right',
      render: (row) => money(row.adSpendCents),
    },
    {
      key: 'fees',
      label: 'Taxas',
      width: '11%',
      align: 'right',
      render: (row) => money(row.paymentFeesCents),
    },
    {
      key: 'cost',
      label: 'Custos',
      width: '13%',
      align: 'right',
      render: (row) => money(row.costCents),
    },
    {
      key: 'result',
      label: 'Resultado',
      width: '14%',
      align: 'right',
      render: (row) => (
        <span
          className={cn(
            'font-semibold',
            row.resultCents > 0 && 'text-emerald-700 dark:text-emerald-300',
            row.resultCents < 0 && 'text-[#b4441f] dark:text-coral',
          )}
        >
          {signedMoney(row.resultCents)}
        </span>
      ),
    },
    {
      key: 'margin',
      label: 'Margem',
      width: '11%',
      align: 'right',
      render: (row) => pct(margin(row.revenueCents, row.resultCents)),
    },
  ];
  return (
    <DataTable
      label="Resultado mês a mês"
      columns={columns}
      rows={ordered}
      rowKey={(row) => row.month}
      empty="Sem meses para mostrar."
      minWidth="min-w-[52rem]"
    />
  );
}

const SCENARIO_COPY: Record<string, { title: string; hint: string }> = {
  CONSERVATIVE: { title: 'Se piorar', hint: 'Recebendo 10% menos e gastando 10% mais' },
  BASE: { title: 'Se seguir igual', hint: 'Mesma média dos últimos meses' },
  OPTIMISTIC: { title: 'Se melhorar', hint: 'Recebendo 10% mais e gastando 5% menos' },
};

function Projection({ projection }: { projection: ResultData['projection'] }) {
  return (
    <Panel
      className="mt-4"
      title="Próximos 3 meses"
      description={
        projection.status === 'AVAILABLE'
          ? `Estimativa a partir da média de ${projection.basisMonths.map((month) => monthName(month).toLowerCase()).join(', ')}. Não é garantia: serve para planejar.`
          : 'Estimativa do resultado dos próximos meses, em três cenários.'
      }
    >
      {projection.status === 'UNAVAILABLE' ? (
        <p className="py-6 text-center text-xs text-muted-foreground">
          A projeção aparece depois do primeiro mês fechado com recebimentos e custos lançados.
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {projection.scenarios.map((scenario) => {
            const copy = SCENARIO_COPY[scenario.scenario] ?? { title: 'Cenário', hint: '' };
            const positive = scenario.totalResultBrl >= 0;
            return (
              <article
                key={scenario.scenario}
                className={cn(
                  'flex flex-col rounded-xl border border-border p-4',
                  scenario.scenario === 'BASE' && 'bg-secondary/40',
                )}
              >
                <h3 className="text-label font-semibold">{copy.title}</h3>
                <p className="text-xs text-muted-foreground">{copy.hint}</p>
                <p
                  className={cn(
                    'mt-3 font-mono text-2xl font-bold tracking-tight',
                    positive ? 'text-foreground' : 'text-[#b4441f] dark:text-coral',
                  )}
                >
                  {signedMoney(Math.round(scenario.totalResultBrl * 100))}
                </p>
                <p className="text-xs text-muted-foreground">resultado somado nos 3 meses</p>
                <div className="mt-3 divide-y divide-border border-t border-border">
                  {scenario.months.map((item) => (
                    <div
                      key={item.month}
                      className="flex items-baseline justify-between gap-3 py-2 text-xs"
                    >
                      <span>{monthName(item.month)}</span>
                      <span className="font-mono tabular-nums">
                        {signedMoney(Math.round(item.projectedResultBrl * 100))}
                      </span>
                    </div>
                  ))}
                </div>
                <dl className="mt-auto grid grid-cols-2 gap-3 pt-3 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Recebido</dt>
                    <dd className="font-mono">
                      {moneyRound(Math.round(scenario.totalRevenueBrl * 100))}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Custos</dt>
                    <dd className="font-mono">
                      {moneyRound(Math.round(scenario.totalCostBrl * 100))}
                    </dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

type CategoryFilter = 'ALL' | ExpenseCategory;

function Expenses({
  expenses,
  canWrite,
  onCreate,
  onReverse,
}: {
  expenses: readonly ExpenseItem[];
  canWrite: boolean;
  onCreate: () => void;
  onReverse: (expense: ExpenseItem) => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('ALL');
  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    return expenses.filter(
      (item) =>
        (category === 'ALL' || item.category === category) &&
        (!text ||
          item.supplier.toLowerCase().includes(text) ||
          item.description.toLowerCase().includes(text)),
    );
  }, [expenses, query, category]);

  const columns: Column<ExpenseItem>[] = [
    { key: 'date', label: 'Data', width: '11%', render: (row) => shortDay(row.occurredOn) },
    {
      key: 'supplier',
      label: 'Pago a',
      width: '30%',
      render: (row) => (
        <>
          <span className="block truncate font-medium">{row.supplier}</span>
          <span className="block truncate text-xs text-muted-foreground" title={row.description}>
            {row.description}
          </span>
        </>
      ),
    },
    {
      key: 'category',
      label: 'Categoria',
      width: '18%',
      render: (row) => <span className="text-xs">{categoryLabel(row.category)}</span>,
    },
    {
      key: 'repeat',
      label: 'Repete',
      width: '13%',
      render: (row) => (
        <span className="text-xs">
          {row.isRecurring && row.recurrencePeriod
            ? EXPENSE_RECURRENCE_LABELS[row.recurrencePeriod as ExpenseRecurrencePeriod]
            : row.generated
              ? 'Lançada sozinha'
              : 'Não'}
        </span>
      ),
    },
    {
      key: 'value',
      label: 'Valor',
      width: '13%',
      align: 'right',
      render: (row) => (
        <span className={cn(row.amountCents < 0 && 'text-[#b4441f] dark:text-coral')}>
          {money(row.amountCents)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Situação',
      width: '15%',
      align: 'center',
      render: (row) =>
        row.reversesExpenseId ? (
          <StatusBadge tone="quiet">Estorno</StatusBadge>
        ) : row.reversed ? (
          <StatusBadge tone="quiet">Estornada</StatusBadge>
        ) : canWrite ? (
          <Button
            type="button"
            variant="ghost"
            className="h-8 px-2 text-xs"
            aria-label={`Estornar despesa ${row.supplier} de ${money(row.amountCents)}`}
            onClick={() => onReverse(row)}
          >
            <Undo2 aria-hidden="true" /> Estornar
          </Button>
        ) : (
          <StatusBadge tone="positive">Lançada</StatusBadge>
        ),
    },
  ];

  return (
    <Panel
      className="mt-4"
      title="Despesas lançadas"
      description="Lance aqui tudo o que a empresa paga: servidor, contador, ferramentas, salários, impostos. Errou? Estorne e lance de novo."
      actions={
        canWrite ? (
          <Button type="button" className="h-9" onClick={onCreate}>
            <Plus aria-hidden="true" /> Nova despesa
          </Button>
        ) : undefined
      }
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_16rem]">
        <label className="relative">
          <span className="sr-only">Buscar despesa</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            className={cn(INPUT_CLASS, 'pl-9')}
            placeholder="Buscar por fornecedor ou descrição"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <SelectInput<CategoryFilter>
          id="filtro-categoria"
          ariaLabel="Categoria da despesa"
          value={category}
          onChange={setCategory}
          options={[
            { value: 'ALL', label: 'Todas as categorias' },
            ...(Object.entries(EXPENSE_CATEGORY_LABELS) as Array<[ExpenseCategory, string]>).map(
              ([value, label]) => ({ value, label }),
            ),
          ]}
        />
      </div>
      <DataTable
        label="Despesas lançadas"
        columns={columns}
        rows={filtered}
        rowKey={(row) => row.id}
        empty={
          expenses.length
            ? 'Nenhuma despesa com esse filtro.'
            : 'Nenhuma despesa lançada ainda. Comece pelos gastos fixos do mês, como servidor e contador.'
        }
        minWidth="min-w-[52rem]"
      />
    </Panel>
  );
}
