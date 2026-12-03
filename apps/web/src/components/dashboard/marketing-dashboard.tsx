'use client';

import { Megaphone } from 'lucide-react';
import { useCallback, useState } from 'react';
import {
  channelLabel,
  DEFAULT_MARKETING_PERIOD_DAYS,
  type ChannelEconomics,
  type ControlCenterMarketingResponse,
  type MarketingPeriodDays,
} from '@movivo/shared';

import { getMarketing, getMarketingInsights, getWebAnalytics } from '@/lib/control-center-api';
import { cn } from '@/lib/utils';

import { StatusBadge, TableScroll, TBODY_ROW, TD, TD_NUM, THEAD_ROW } from './control-center-table';
import type { StatusTone } from './control-center-table';
import {
  EmptyState,
  formatMetric,
  ResourceState,
  SectorHeader,
  useControlCenterResource,
} from './control-center-ui';
import {
  BarList,
  ControlsBar,
  Delta,
  formatCount,
  formatDecimal,
  formatDuration,
  formatPercent,
  FunnelSteps,
  KpiStrip,
  MarketingSkeleton,
  Panel,
  PanelGrid,
  PeriodTabs,
  TabbedPanel,
  TrendArea,
} from './marketing/marketing-ui';
import { WebAnalyticsNotice } from './marketing/traffic-dashboard';
import { ActivityHeatmap } from './overview-charts';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

const SIGNAL: Record<ChannelEconomics['signal'], { label: string; tone: StatusTone }> = {
  GREEN: { label: 'Dentro da meta', tone: 'positive' },
  ATTENTION: { label: 'Atenção', tone: 'neutral' },
  CRITICAL: { label: 'Fora da meta', tone: 'attention' },
  UNKNOWN: { label: 'Sem base', tone: 'quiet' },
};

const NO_INVESTMENT_LABEL = 'sem investimento direto';

type Series = 'started' | 'submitted';
type MarketingData = ControlCenterMarketingResponse['data'];

function AnamnesisDropoff({ funnel }: { funnel: MarketingData['anamnesisFunnel'] }) {
  if (!funnel.steps.length) {
    return (
      <EmptyState title="Funil suprimido por privacidade" description={funnel.exitPoint.reason} />
    );
  }
  return (
    <>
      <BarList
        valueLabel="Abandono"
        limit={9}
        max={1}
        format={(value) => formatPercent(value)}
        rows={funnel.steps.map((step) => ({
          key: `${step.step}-${step.toStep ?? step.step}`,
          label: step.step === funnel.worstStep ? `${step.label} · maior queda` : step.label,
          value: step.abandonRate,
          secondary: `${formatCount(step.abandoned)} de ${formatCount(step.reached)}`,
        }))}
      />
      <p className="mt-4 rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
        {funnel.exitPoint.status === 'AVAILABLE' && funnel.exitPoint.checkpoint
          ? `Ponto de parada mais frequente: ${funnel.exitPoint.checkpoint} (${formatCount(funnel.exitPoint.count)} sessões).`
          : funnel.exitPoint.reason}
      </p>
    </>
  );
}

function ChannelTable({ data }: { data: MarketingData }) {
  if (!data.channelEconomics.length) {
    return (
      <EmptyState
        title="Sem canais publicáveis"
        description={`Nenhum canal alcançou ${data.minimumSegmentSize} cadastros. Publicar abaixo disso permitiria identificar pessoas.`}
      />
    );
  }
  const columns = [
    'Canal',
    'Cadastros',
    'Convertidos',
    'Conversão',
    'Investimento',
    'CAC',
    'Receita recebida',
    'ROAS',
    'LTV/CAC',
    'Payback',
    'Sinal',
  ];
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <TableScroll label="Desempenho por canal, área rolável">
        <table className="w-full min-w-[60rem] text-sm">
          <thead className="bg-secondary/40">
            <tr className={THEAD_ROW}>
              {columns.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className="px-4 py-2.5 text-center text-xs font-medium text-muted-foreground"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.channelEconomics.map((channel) => {
              const signal = SIGNAL[channel.signal];
              return (
                <tr key={channel.channel} className={TBODY_ROW}>
                  <th scope="row" className={cn(TD, 'text-left font-semibold')}>
                    {channelLabel(channel.channel)}
                  </th>
                  <td className={TD_NUM}>{formatCount(channel.students)}</td>
                  <td className={TD_NUM}>{formatCount(channel.converted)}</td>
                  <td className={TD_NUM}>
                    {formatPercent(channel.students ? channel.converted / channel.students : null)}
                  </td>
                  <td className={TD_NUM}>
                    {channel.investmentBrl === null
                      ? NO_INVESTMENT_LABEL
                      : brl.format(channel.investmentBrl)}
                  </td>
                  <td className={TD_NUM} title={channel.cac.definition}>
                    {formatMetric(channel.cac)}
                  </td>
                  <td className={TD_NUM} title={channel.receivedRevenue.definition}>
                    {formatMetric(channel.receivedRevenue)}
                  </td>
                  <td className={TD_NUM} title={channel.roas.definition}>
                    {formatMetric(channel.roas)}
                  </td>
                  <td className={TD_NUM} title={channel.ltvToCac.definition}>
                    {formatMetric(channel.ltvToCac)}
                  </td>
                  <td className={TD_NUM} title={channel.paybackMonths.definition}>
                    {formatMetric(channel.paybackMonths)}
                  </td>
                  <td className={cn(TD, 'whitespace-nowrap')}>
                    <StatusBadge tone={signal.tone}>{signal.label}</StatusBadge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </div>
  );
}

export function MarketingDashboard() {
  const [periodDays, setPeriodDays] = useState<MarketingPeriodDays>(DEFAULT_MARKETING_PERIOD_DAYS);
  const [series, setSeries] = useState<Series>('started');

  const marketing = useControlCenterResource(
    useCallback((signal?: AbortSignal) => getMarketing(signal), []),
  );
  const insights = useControlCenterResource(
    useCallback((signal?: AbortSignal) => getMarketingInsights(periodDays, signal), [periodDays]),
  );
  const web = useControlCenterResource(
    useCallback((signal?: AbortSignal) => getWebAnalytics(periodDays, { signal }), [periodDays]),
  );

  if (!marketing.data) {
    return marketing.loading && !marketing.error ? (
      <MarketingSkeleton />
    ) : (
      <ResourceState
        loading={marketing.loading}
        error={marketing.error}
        forbidden={marketing.forbidden}
        onRetry={() => void marketing.refresh()}
      />
    );
  }

  const { data, meta } = marketing.data;
  const period = insights.data?.data;
  const webData = web.data?.data;
  const webOk = webData?.status === 'OK' || (webData?.status === 'ERROR' && webData.kpis !== null);
  const webVisitors = webOk ? webData?.kpis?.visitors : undefined;
  const webMissing =
    webData?.status === 'NOT_CONFIGURED' ? 'PostHog não configurado' : 'sem dado do PostHog';
  const refreshing = marketing.loading || insights.loading || web.loading;
  const trial = data.trialConversion;

  return (
    <div>
      <SectorHeader
        title="Aquisição & Canais"
        icon={Megaphone}
        meta={meta}
        refreshing={refreshing}
        onRefresh={() => {
          void marketing.refresh();
          void insights.refresh();
          void web.refresh();
        }}
      />
      <ControlsBar>
        <PeriodTabs value={periodDays} onChange={setPeriodDays} />
      </ControlsBar>
      <WebAnalyticsNotice data={webData} />

      {period ? (
        <KpiStrip
          selected={series}
          onSelect={(id) => setSeries(id as Series)}
          items={[
            {
              id: 'visitors',
              label: 'Visitantes no site',
              value: webOk ? formatCount(webData?.kpis?.visitors.current) : '—',
              delta: webVisitors ? <Delta {...webVisitors} periodDays={periodDays} /> : undefined,
              hint: webOk ? undefined : webMissing,
              source: 'posthog',
              selectable: false,
            },
            {
              id: 'started',
              label: 'Cadastros iniciados',
              value: formatMetric(period.funnel.started.current),
              delta: (
                <Delta
                  current={period.funnel.started.current.value}
                  previous={period.funnel.started.previous.value}
                  periodDays={periodDays}
                />
              ),
              source: 'movivo',
            },
            {
              id: 'submitted',
              label: 'Cadastros concluídos',
              value: formatMetric(period.funnel.submitted.current),
              delta: (
                <Delta
                  current={period.funnel.submitted.current.value}
                  previous={period.funnel.submitted.previous.value}
                  periodDays={periodDays}
                />
              ),
              source: 'movivo',
            },
            {
              id: 'paid',
              label: 'Assinaturas pagas',
              value: formatMetric(period.funnel.paid.current),
              delta: (
                <Delta
                  current={period.funnel.paid.current.value}
                  previous={period.funnel.paid.previous.value}
                  periodDays={periodDays}
                />
              ),
              hint: 'Primeiro pagamento liquidado da coorte',
              source: 'movivo',
              selectable: false,
            },
          ]}
        >
          <TrendArea
            points={period.pace.map((point) => ({ date: point.date, value: point[series] }))}
            unit={series === 'started' ? 'cadastros iniciados' : 'cadastros concluídos'}
          />
        </KpiStrip>
      ) : (
        <div className="mt-4 h-72 animate-pulse rounded-2xl bg-muted" aria-hidden="true" />
      )}

      <Panel
        className="mt-4"
        title="Funil completo do período"
        description="Cada coluna diz de onde vem o número. Visitas são pessoas no navegador; da terceira etapa em diante, cadastros reais da coorte do período."
      >
        <FunnelSteps
          steps={[
            {
              key: 'visitors',
              label: 'Visitaram o site',
              value: webOk ? (webData?.kpis?.visitors.current ?? null) : null,
              source: 'posthog',
              missing: webMissing,
            },
            {
              key: 'cta',
              label: 'Clicaram em começar',
              value: webOk ? (webData?.landing?.ctaVisitors.current ?? null) : null,
              source: 'posthog',
              missing: webMissing,
            },
            {
              key: 'started',
              label: 'Iniciaram o cadastro',
              value: period?.funnel.started.current.value ?? null,
              source: 'movivo',
              missing: period ? 'menos de 10' : 'carregando',
            },
            {
              key: 'submitted',
              label: 'Concluíram o cadastro',
              value: period?.funnel.submitted.current.value ?? null,
              source: 'movivo',
              missing: period ? 'menos de 10' : 'carregando',
            },
            {
              key: 'trial',
              label: 'Entraram em trial',
              value: period?.funnel.trialStarted.current.value ?? null,
              source: 'movivo',
              missing: period ? 'menos de 10' : 'carregando',
            },
            {
              key: 'paid',
              label: 'Pagaram a assinatura',
              value: period?.funnel.paid.current.value ?? null,
              source: 'movivo',
              missing: period ? 'menos de 10' : 'carregando',
            },
          ]}
        />
      </Panel>

      <KpiStrip
        label="Tempo e conversão"
        items={[
          {
            id: 'minutes',
            label: 'Tempo para concluir o cadastro',
            value:
              period?.medianMinutesToSubmit.value == null
                ? '—'
                : formatDuration(period.medianMinutesToSubmit.value * 60),
            hint: 'Mediana da coorte do período',
            source: 'movivo',
          },
          {
            id: 'days',
            label: 'Do cadastro ao 1º pagamento',
            value:
              period?.medianDaysToPaid.value == null
                ? '—'
                : `${formatDecimal(period.medianDaysToPaid.value)} dias`,
            hint: 'Mediana, inclui os 7 dias de trial',
            source: 'movivo',
          },
          {
            id: 'trial',
            label: 'Conversão trial → pago',
            value:
              trial.conversionRatePercent === null
                ? '—'
                : `${formatDecimal(trial.conversionRatePercent)}%`,
            hint:
              trial.status === 'UNAVAILABLE'
                ? (trial.reason ?? 'Amostra insuficiente')
                : trial.medianDaysToConversion === null
                  ? 'Desde o início'
                  : `Desde o início · mediana de ${formatDecimal(trial.medianDaysToConversion)} dias`,
            source: 'movivo',
          },
        ]}
      />

      <PanelGrid>
        <Panel
          title="Onde o cadastro se perde"
          description={`Abandono por etapa do formulário, desde o início, sobre ${formatCount(data.anamnesisFunnel.settledSessions)} cadastros com desfecho. Etapas com queda pequena aparecem agrupadas.`}
          source="movivo"
        >
          <AnamnesisDropoff funnel={data.anamnesisFunnel} />
        </Panel>
        <TabbedPanel
          title="Origem dos cadastros"
          description="Canal de primeiro toque (desde o início) e site de onde a pessoa veio (período)."
          source="movivo"
          tabs={[
            { id: 'channels', label: 'Canais' },
            { id: 'sites', label: 'Sites' },
          ]}
          render={(tab) =>
            tab === 'channels' ? (
              <>
                <BarList
                  valueLabel="Cadastros"
                  emptyText={`Nenhum canal com ${data.minimumSegmentSize} cadastros ou mais.`}
                  rows={data.acquisitionChannels.map((channel) => ({
                    key: `${channel.channel}:${channel.raw}`,
                    label: channel.mapped
                      ? channelLabel(channel.channel)
                      : `${channelLabel(channel.channel)} (${channel.raw})`,
                    value: channel.count,
                    secondary: formatPercent(
                      data.acquisition.value ? channel.count / data.acquisition.value : null,
                    ),
                  }))}
                />
                <p className="mt-3 text-xs text-muted-foreground">
                  {formatCount(data.suppressedChannels)} canais com menos de{' '}
                  {data.minimumSegmentSize} cadastros ocultos ·{' '}
                  {formatCount(data.attributionNotCaptured)} cadastros anteriores à captura de
                  origem (nunca contados como orgânicos).
                </p>
              </>
            ) : (
              <>
                <BarList
                  valueLabel="Cadastros"
                  emptyText="Nenhum site trouxe 10 cadastros ou mais no período."
                  rows={(period?.referrers ?? []).map((row) => ({
                    key: row.host,
                    label: row.host.replace(/^www\./, ''),
                    value: row.count,
                  }))}
                />
                {period?.suppressedReferrers ? (
                  <p className="mt-3 text-xs text-muted-foreground">
                    {formatCount(period.suppressedReferrers)} sites com menos de 10 cadastros
                    ocultos.
                  </p>
                ) : null}
              </>
            )
          }
        />
      </PanelGrid>

      <Panel
        className="mt-4"
        title="Desempenho por canal"
        description={
          <>
            CAC, ROAS e LTV/CAC por origem, desde o início. Janela de atribuição: convertidos em até{' '}
            {data.attributionWindowDays} dias após o cadastro, no canal de primeiro toque. ROAS usa
            receita <strong>recebida</strong>, nunca contratada. Investimento lançado:{' '}
            {brl.format(data.mediaInvestmentBrl)}
            {data.matureCohorts < 3
              ? ` · LTV com ${data.matureCohorts} coorte(s) madura(s): estimativa de baixa confiança.`
              : '.'}
          </>
        }
        source="movivo"
      >
        <ChannelTable data={data} />
        <p className="mt-3 text-xs text-muted-foreground">
          {formatCount(data.suppressedChannels)} canal(is) com menos de {data.minimumSegmentSize}{' '}
          cadastros ficam ocultos por privacidade.
        </p>
      </Panel>

      <section aria-label="Sazonalidade de cadastro" className="mt-4 [&>section]:rounded-2xl">
        <ActivityHeatmap
          cells={data.signupSeasonality}
          title="Quando as pessoas começam o cadastro"
          description="Cadastros iniciados por dia da semana e hora, nos últimos 30 dias (São Paulo). Base para horário de anúncio e plantão de atendimento."
          unitLabel="cadastros"
        />
      </section>
    </div>
  );
}
