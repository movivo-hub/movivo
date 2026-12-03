'use client';

import { Landmark } from 'lucide-react';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import {
  cancelReasonLabel,
  paymentMethodLabel,
  paymentStatusLabel,
  planLabel,
  type RevenueDashboard as RevenueData,
} from '@movivo/shared';

import { getRevenueDashboard } from '@/lib/control-center-api';

import { StatusBadge, type StatusTone } from '../control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import {
  BarList,
  Delta,
  KpiStrip,
  MarketingSkeleton,
  Notice,
  Panel,
  PanelGrid,
  TabbedPanel,
} from '../marketing/marketing-ui';
import {
  count,
  DataTable,
  money,
  moneyCompact,
  moneyRound,
  monthName,
  MonthlyBars,
  pct,
  relativeDays,
  shortDay,
  signedMoney,
  StudentName,
  ValueRow,
  fromFirstActivity,
  monthYear,
  type Column,
} from './finance-ui';

type Series = 'mrr' | 'paying' | 'received' | 'canceled';
type Attention = RevenueData['attention'];

const PAYMENT_TONE: Record<string, StatusTone> = {
  SETTLED: 'positive',
  FAILED: 'attention',
  REFUNDED: 'quiet',
  CHARGEBACK: 'attention',
};

export function RevenueDashboard({ canOpenStudent = false }: { canOpenStudent?: boolean }) {
  const load = useCallback((signal?: AbortSignal) => getRevenueDashboard(signal), []);
  const state = useControlCenterResource(load);
  const [series, setSeries] = useState<Series>('mrr');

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

  return (
    <div>
      <SectorHeader
        title="Receita & Assinaturas"
        icon={Landmark}
        meta={meta}
        refreshing={state.loading}
        onRefresh={() => void state.refresh()}
      />
      {state.error ? (
        <Notice tone="warning" title="A última atualização falhou">
          {state.error}
        </Notice>
      ) : null}

      <Headline data={data} series={series} onSeries={setSeries} />
      <BaseHealth data={data} />

      <PanelGrid>
        <Movement data={data} />
        <Panel
          title="Assinantes por plano"
          description="Quantos pagam cada plano e quanto cada plano representa por mês."
        >
          <BarList
            valueLabel="Assinantes"
            emptyText="Nenhum assinante pagante ainda."
            rows={data.byPlan.map((item) => ({
              key: item.plan,
              label: planLabel(item.plan),
              value: item.subscribers,
              secondary: `${moneyRound(item.mrrCents)}/mês`,
            }))}
          />
        </Panel>
      </PanelGrid>

      <PanelGrid>
        <Panel title="Como pagam" description="Forma de pagamento escolhida pelos assinantes.">
          <BarList
            valueLabel="Assinantes"
            emptyText="Nenhum assinante pagante ainda."
            rows={data.byPaymentMethod.map((item) => ({
              key: item.method,
              label: paymentMethodLabel(item.method),
              value: item.subscribers,
              secondary: pct(
                data.totals.payingSubscribers
                  ? (item.subscribers / data.totals.payingSubscribers) * 100
                  : null,
              ),
            }))}
          />
        </Panel>
        <Panel
          title="Por que cancelam"
          description="Motivo informado por quem já pagou e cancelou, desde o início."
        >
          <BarList
            valueLabel="Cancelamentos"
            emptyText="Nenhum assinante cancelou até agora."
            rows={data.cancelReasons.map((item) => ({
              key: item.reason,
              label: cancelReasonLabel(item.reason),
              value: item.total,
              secondary: `${count(item.last90Days)} em 90 dias`,
            }))}
          />
        </Panel>
      </PanelGrid>

      <AttentionPanel attention={data.attention} canOpenStudent={canOpenStudent} />

      <PanelGrid>
        <Panel
          title="Renovações dos próximos 90 dias"
          description="Cobranças de renovação previstas por mês, pelo valor do plano contratado."
        >
          <BarList
            valueLabel="Valor previsto"
            emptyText="Nenhuma renovação prevista nos próximos 90 dias."
            format={(value) => money(value)}
            rows={data.renewals.map((item) => ({
              key: item.month,
              label: monthName(item.month),
              value: item.amountCents,
              secondary:
                item.subscriptions === 1 ? '1 assinatura' : `${item.subscriptions} assinaturas`,
            }))}
          />
        </Panel>
        <Cohorts cohorts={data.cohorts} />
      </PanelGrid>

      <Panel
        className="mt-4"
        title="Últimos pagamentos"
        description="Cada cobrança registrada pelo meio de pagamento, da mais recente para a mais antiga."
      >
        <RecentPayments rows={data.recentPayments} canOpenStudent={canOpenStudent} />
      </Panel>
    </div>
  );
}

function Headline({
  data,
  series,
  onSeries,
}: {
  data: RevenueData;
  series: Series;
  onSeries: (series: Series) => void;
}) {
  const { totals, monthly } = data;
  const previous = monthly.at(-2);
  const month = monthName(data.currentMonth);
  const points = useMemo(
    () =>
      fromFirstActivity(
        monthly,
        (item) =>
          !item.mrrCents && !item.payingSubscribers && !item.receivedCents && !item.canceled,
      ).map((item) => ({
        month: item.month,
        value:
          series === 'mrr'
            ? item.mrrCents
            : series === 'paying'
              ? item.payingSubscribers
              : series === 'received'
                ? item.receivedCents
                : item.canceled,
      })),
    [monthly, series],
  );
  const isMoney = series === 'mrr' || series === 'received';
  const labels: Record<Series, string> = {
    mrr: 'Receita recorrente mensal',
    paying: 'Assinantes pagantes',
    received: 'Recebido',
    canceled: 'Cancelamentos',
  };

  return (
    <KpiStrip
      label="Receita do mês"
      selected={series}
      onSelect={(id) => onSeries(id as Series)}
      items={[
        {
          id: 'mrr',
          label: 'Receita recorrente mensal',
          value: moneyRound(totals.mrrCents),
          delta: (
            <Delta
              current={totals.mrrCents}
              previous={previous?.mrrCents}
              comparedTo="fim do mês passado"
            />
          ),
          hint: `Quanto entra por mês com os assinantes de hoje (${moneyRound(totals.mrrCents * 12)} por ano)`,
        },
        {
          id: 'paying',
          label: 'Assinantes pagantes',
          value: count(totals.payingSubscribers),
          delta: (
            <Delta
              current={totals.payingSubscribers}
              previous={previous?.payingSubscribers}
              comparedTo="fim do mês passado"
            />
          ),
          hint: totals.pastDueSubscribers
            ? `${count(totals.pastDueSubscribers)} com pagamento atrasado`
            : 'Todos com pagamento em dia',
        },
        {
          id: 'received',
          label: `Recebido em ${month.toLowerCase()}`,
          value: moneyRound(totals.receivedThisMonthCents),
          hint: `${money(totals.receivedNetThisMonthCents)} depois das taxas · mês passado ${moneyRound(totals.receivedLastMonthCents)}`,
        },
        {
          id: 'canceled',
          label: `Cancelamentos em ${month.toLowerCase()}`,
          value: count(totals.canceledThisMonth),
          delta: (
            <Delta
              current={totals.canceledThisMonth}
              previous={previous?.canceled}
              better="down"
              comparedTo="mês passado"
            />
          ),
          hint:
            totals.churnRatePercent === null
              ? 'Sem pagantes no início do mês para comparar'
              : `${pct(totals.churnRatePercent)} dos pagantes do início do mês`,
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
        format={isMoney ? (value) => money(value) : (value) => count(value)}
        axisFormat={isMoney ? moneyCompact : (value) => count(value)}
      />
    </KpiStrip>
  );
}

function BaseHealth({ data }: { data: RevenueData }) {
  const { totals } = data;
  const average = totals.payingSubscribers
    ? Math.round(totals.mrrCents / totals.payingSubscribers)
    : null;
  const churn = totals.averageChurnPercent;
  const lifetimeMonths = churn && churn > 0 ? 100 / churn : null;
  const lifetimeValue = average !== null && lifetimeMonths ? average * lifetimeMonths : null;
  const conversion = totals.trialsEndedLast90d
    ? (totals.trialsConvertedLast90d / totals.trialsEndedLast90d) * 100
    : null;
  return (
    <KpiStrip
      label="Saúde da base"
      items={[
        {
          id: 'average',
          label: 'Valor médio por assinante',
          value: money(average),
          hint: 'Por mês, já com descontos de plano e cupom',
        },
        {
          id: 'trialing',
          label: 'Em teste grátis agora',
          value: count(totals.trialing),
          hint: 'Pessoas nos 7 dias grátis, ainda sem pagar',
        },
        {
          id: 'conversion',
          label: 'Teste grátis que vira assinatura',
          value: pct(conversion),
          hint: totals.trialsEndedLast90d
            ? `${count(totals.trialsConvertedLast90d)} de ${count(totals.trialsEndedLast90d)} testes encerrados em 90 dias`
            : 'Nenhum teste grátis terminou nos últimos 90 dias',
        },
        {
          id: 'ltv',
          label: 'Valor estimado por cliente',
          value: moneyRound(lifetimeValue),
          hint: lifetimeMonths
            ? `Fica em média ${Math.round(lifetimeMonths)} meses (cancelamento de ${pct(churn)} ao mês)`
            : 'Precisa de alguns meses com cancelamentos para estimar',
        },
      ]}
    />
  );
}

function Movement({ data }: { data: RevenueData }) {
  const { movement } = data;
  const month = monthName(data.currentMonth).toLowerCase();
  const plural = (value: number, none: string, one: string, many: string) =>
    value === 0 ? none : `${count(value)} ${value === 1 ? one : many}`;
  return (
    <Panel
      title="O que mudou na receita do mês"
      description={`Como a receita recorrente saiu do início de ${month} para o valor de hoje.`}
    >
      <div className="divide-y divide-border">
        <ValueRow label={`Início de ${month}`} value={money(movement.startMrrCents)} />
        <ValueRow
          label="Novos assinantes"
          hint={plural(
            movement.newCount,
            'Ninguém pagou pela primeira vez ainda',
            'pessoa pagou pela primeira vez',
            'pessoas pagaram pela primeira vez',
          )}
          value={signedMoney(movement.newMrrCents)}
          tone={movement.newMrrCents > 0 ? 'positive' : 'neutral'}
        />
        <ValueRow
          label="Cancelamentos"
          hint={plural(
            movement.churnedCount,
            'Nenhum assinante saiu',
            'assinante saiu',
            'assinantes saíram',
          )}
          value={signedMoney(-movement.churnedMrrCents)}
          tone={movement.churnedMrrCents > 0 ? 'negative' : 'neutral'}
        />
        {movement.adjustmentsCents !== 0 ? (
          <ValueRow
            label="Ajustes"
            hint="Troca de plano, desconto de cupom que terminou ou reajuste"
            value={signedMoney(movement.adjustmentsCents)}
            tone={movement.adjustmentsCents > 0 ? 'positive' : 'negative'}
          />
        ) : null}
        <ValueRow label="Hoje" value={money(movement.endMrrCents)} strong />
      </div>
    </Panel>
  );
}

type AttentionTab = 'pastDue' | 'trials' | 'silent' | 'orphan';

function AttentionPanel({
  attention,
  canOpenStudent,
}: {
  attention: Attention;
  canOpenStudent: boolean;
}) {
  const tabs: Array<{ id: AttentionTab; label: string }> = [
    { id: 'pastDue', label: `Pagamento atrasado (${attention.pastDue.length})` },
    { id: 'trials', label: `Teste grátis acabando (${attention.trialsEnding.length})` },
    { id: 'silent', label: `Renovação sem resposta (${attention.silentRenewals.length})` },
  ];
  if (attention.orphanPayments.length) {
    tabs.push({
      id: 'orphan',
      label: `Pagamento sem assinatura (${attention.orphanPayments.length})`,
    });
  }
  const student = (row: { userId: string | null; name: string | null }) => (
    <StudentName userId={row.userId} name={row.name} linkable={canOpenStudent} />
  );

  const pastDue: Column<Attention['pastDue'][number]>[] = [
    { key: 'name', label: 'Aluno', width: '26%', render: student },
    { key: 'plan', label: 'Plano', width: '13%', render: (row) => planLabel(row.plan) },
    {
      key: 'value',
      label: 'Valor',
      width: '14%',
      align: 'right',
      render: (row) => money(row.amountCents),
    },
    {
      key: 'due',
      label: 'Venceu',
      width: '17%',
      render: (row) => (
        <span className="text-xs">
          {shortDay(row.dueAt)}
          <span className="block text-muted-foreground">{relativeDays(row.dueAt)}</span>
        </span>
      ),
    },
    {
      key: 'attempts',
      label: 'Tentativas',
      width: '12%',
      align: 'center',
      render: (row) => count(row.attempts),
    },
    {
      key: 'method',
      label: 'Forma',
      width: '18%',
      render: (row) => <span className="text-xs">{paymentMethodLabel(row.method)}</span>,
    },
  ];
  const trials: Column<Attention['trialsEnding'][number]>[] = [
    { key: 'name', label: 'Aluno', width: '34%', render: student },
    { key: 'plan', label: 'Plano escolhido', width: '20%', render: (row) => planLabel(row.plan) },
    {
      key: 'ends',
      label: 'Teste termina',
      width: '23%',
      render: (row) => (
        <span className="text-xs">
          {shortDay(row.endsAt)}
          <span className="block text-muted-foreground">{relativeDays(row.endsAt)}</span>
        </span>
      ),
    },
    {
      key: 'last',
      label: 'Última mensagem do aluno',
      width: '23%',
      render: (row) => <span className="text-xs">{relativeDays(row.lastMessageAt)}</span>,
    },
  ];
  const silent: Column<Attention['silentRenewals'][number]>[] = [
    { key: 'name', label: 'Aluno', width: '28%', render: student },
    { key: 'plan', label: 'Plano', width: '14%', render: (row) => planLabel(row.plan) },
    {
      key: 'value',
      label: 'Valor',
      width: '16%',
      align: 'right',
      render: (row) => money(row.amountCents),
    },
    {
      key: 'renews',
      label: 'Renova',
      width: '20%',
      render: (row) => (
        <span className="text-xs">
          {shortDay(row.renewsAt)}
          <span className="block text-muted-foreground">{relativeDays(row.renewsAt)}</span>
        </span>
      ),
    },
    {
      key: 'last',
      label: 'Última mensagem do aluno',
      width: '22%',
      render: (row) => <span className="text-xs">{relativeDays(row.lastMessageAt)}</span>,
    },
  ];
  const orphan: Column<Attention['orphanPayments'][number]>[] = [
    { key: 'date', label: 'Data', width: '30%', render: (row) => shortDay(row.occurredAt) },
    {
      key: 'status',
      label: 'Situação',
      width: '35%',
      render: (row) => (
        <StatusBadge tone={PAYMENT_TONE[row.status] ?? 'quiet'}>
          {paymentStatusLabel(row.status)}
        </StatusBadge>
      ),
    },
    {
      key: 'value',
      label: 'Valor',
      width: '35%',
      align: 'right',
      render: (row) => money(row.amountCents),
    },
  ];

  return (
    <TabbedPanel<AttentionTab>
      className="mt-4"
      title="Precisa de atenção"
      description="Quem vale a pena procurar agora: cobrar, ajudar a decidir ou reengajar antes da renovação."
      tabs={tabs}
      render={(tab) => {
        if (tab === 'pastDue') {
          return (
            <TabIntro text="A cobrança não entrou. O sistema tenta de novo sozinho; uma mensagem pessoal costuma resolver mais rápido.">
              <DataTable
                label="Pagamentos atrasados"
                columns={pastDue}
                rows={attention.pastDue}
                rowKey={(row) => row.subscriptionId}
                empty="Nenhum pagamento atrasado. Todos em dia."
              />
            </TabIntro>
          );
        }
        if (tab === 'trials') {
          return (
            <TabIntro text="Testes grátis que terminam nos próximos 7 dias. Quem não conversa há dias tende a não assinar.">
              <DataTable
                label="Testes grátis acabando"
                columns={trials}
                rows={attention.trialsEnding}
                rowKey={(row) => row.subscriptionId}
                empty="Nenhum teste grátis termina nos próximos 7 dias."
              />
            </TabIntro>
          );
        }
        if (tab === 'silent') {
          return (
            <TabIntro text="Assinantes que renovam nos próximos 30 dias e não mandam mensagem há mais de 14 dias: risco de cancelar.">
              <DataTable
                label="Renovações sem resposta"
                columns={silent}
                rows={attention.silentRenewals}
                rowKey={(row) => row.subscriptionId}
                empty="Todos os assinantes que renovam em 30 dias conversaram recentemente."
              />
            </TabIntro>
          );
        }
        return (
          <TabIntro text="Dinheiro que entrou no meio de pagamento sem uma assinatura correspondente. Confira no Asaas a quem pertence.">
            <DataTable
              label="Pagamentos sem assinatura"
              columns={orphan}
              rows={attention.orphanPayments}
              rowKey={(row) => row.paymentId}
              empty="Nenhum pagamento sem assinatura."
              minWidth="min-w-[28rem]"
            />
          </TabIntro>
        );
      }}
    />
  );
}

function TabIntro({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-3 text-xs text-muted-foreground">{text}</p>
      {children}
    </div>
  );
}

function Cohorts({ cohorts }: { cohorts: RevenueData['cohorts'] }) {
  const columns: Column<RevenueData['cohorts'][number]>[] = [
    { key: 'month', label: 'Mês de entrada', width: '31%', render: (row) => monthYear(row.month) },
    {
      key: 'entered',
      label: 'Começaram',
      width: '20%',
      align: 'right',
      render: (row) => count(row.entered),
    },
    {
      key: 'converted',
      label: 'Assinaram',
      width: '24%',
      align: 'right',
      render: (row) => (
        <>
          {count(row.converted)}
          <span className="ml-1 text-muted-foreground">
            ({pct(row.entered ? (row.converted / row.entered) * 100 : null)})
          </span>
        </>
      ),
    },
    {
      key: 'active',
      label: 'Pagam hoje',
      width: '25%',
      align: 'right',
      render: (row) => (
        <>
          {count(row.activeNow)}
          <span className="ml-1 text-muted-foreground">
            ({pct(row.entered ? (row.activeNow / row.entered) * 100 : null)})
          </span>
        </>
      ),
    },
  ];
  return (
    <Panel
      title="Teste grátis por mês de entrada"
      description="De quem começou o teste em cada mês, quantos assinaram e quantos seguem pagando hoje."
    >
      <DataTable
        label="Teste grátis por mês de entrada"
        columns={columns}
        rows={cohorts}
        rowKey={(row) => row.month}
        empty="Ninguém começou o teste grátis nos últimos 6 meses."
        minWidth="min-w-[30rem]"
      />
    </Panel>
  );
}

function RecentPayments({
  rows,
  canOpenStudent,
}: {
  rows: RevenueData['recentPayments'];
  canOpenStudent: boolean;
}) {
  const columns: Column<RevenueData['recentPayments'][number]>[] = [
    { key: 'date', label: 'Data', width: '12%', render: (row) => shortDay(row.occurredAt) },
    {
      key: 'name',
      label: 'Aluno',
      width: '22%',
      render: (row) =>
        row.userId ? (
          <StudentName userId={row.userId} name={row.name} linkable={canOpenStudent} />
        ) : (
          <span className="text-muted-foreground">Sem assinatura</span>
        ),
    },
    {
      key: 'plan',
      label: 'Plano',
      width: '11%',
      render: (row) => (row.plan ? planLabel(row.plan) : '—'),
    },
    {
      key: 'method',
      label: 'Forma',
      width: '15%',
      render: (row) => <span className="text-xs">{paymentMethodLabel(row.method)}</span>,
    },
    {
      key: 'value',
      label: 'Valor',
      width: '12%',
      align: 'right',
      render: (row) => money(row.amountCents),
    },
    {
      key: 'fee',
      label: 'Taxa',
      width: '11%',
      align: 'right',
      render: (row) => (row.feeCents ? money(row.feeCents) : '—'),
    },
    {
      key: 'status',
      label: 'Situação',
      width: '17%',
      align: 'center',
      render: (row) => (
        <StatusBadge tone={PAYMENT_TONE[row.status] ?? 'quiet'}>
          {paymentStatusLabel(row.status)}
        </StatusBadge>
      ),
    },
  ];
  return (
    <DataTable
      label="Últimos pagamentos"
      columns={columns}
      rows={rows}
      rowKey={(row) => row.id}
      empty="Nenhum pagamento registrado ainda. Eles aparecem aqui assim que o meio de pagamento confirmar a primeira cobrança."
      minWidth="min-w-[52rem]"
    />
  );
}
