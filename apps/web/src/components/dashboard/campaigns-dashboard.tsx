'use client';

import { FlaskConical } from 'lucide-react';
import { useCallback, useState } from 'react';
import {
  channelLabel,
  DEFAULT_MARKETING_PERIOD_DAYS,
  type CampaignEconomics,
  type MarketingPeriodDays,
  type WebExperiment,
} from '@movivo/shared';

import { getCampaigns, getWebAnalytics } from '@/lib/control-center-api';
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
  CoverageNotes,
  formatCount,
  formatPercent,
  KpiStrip,
  MarketingSkeleton,
  Panel,
  PanelGrid,
  PERIOD_LABEL,
  PeriodTabs,
} from './marketing/marketing-ui';
import { AdSpendManager, CampaignGuide, CampaignLinkBuilder } from './marketing/campaign-tools';
import { WebAnalyticsNotice } from './marketing/traffic-dashboard';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const monthFormat = new Intl.DateTimeFormat('pt-BR', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' });

const SIGNAL: Record<CampaignEconomics['signal'], { label: string; tone: StatusTone }> = {
  GREEN: { label: 'Dentro da meta', tone: 'positive' },
  ATTENTION: { label: 'Atenção', tone: 'neutral' },
  CRITICAL: { label: 'Fora da meta', tone: 'attention' },
  UNKNOWN: { label: 'Sem base', tone: 'quiet' },
};

const EXPERIMENT_STATUS: Record<WebExperiment['status'], { label: string; tone: StatusTone }> = {
  RUNNING: { label: 'Rodando', tone: 'positive' },
  DRAFT: { label: 'Rascunho', tone: 'quiet' },
  COMPLETE: { label: 'Encerrado', tone: 'neutral' },
};

interface CampaignRow {
  key: string;
  campaign: string;
  channel: string | null;
  visitors: number | null;
  economics: CampaignEconomics | null;
}

function Th({ children, className }: { children: string; className?: string }) {
  return (
    <th
      scope="col"
      className={cn('px-4 py-2.5 text-center text-xs font-medium text-muted-foreground', className)}
    >
      {children}
    </th>
  );
}

export function CampaignsDashboard({ canWrite = false }: { canWrite?: boolean }) {
  const [periodDays, setPeriodDays] = useState<MarketingPeriodDays>(DEFAULT_MARKETING_PERIOD_DAYS);
  const campaigns = useControlCenterResource(
    useCallback((signal?: AbortSignal) => getCampaigns(signal), []),
  );
  const web = useControlCenterResource(
    useCallback((signal?: AbortSignal) => getWebAnalytics(periodDays, { signal }), [periodDays]),
  );

  if (!campaigns.data) {
    return campaigns.loading && !campaigns.error ? (
      <MarketingSkeleton />
    ) : (
      <ResourceState
        loading={campaigns.loading}
        error={campaigns.error}
        forbidden={campaigns.forbidden}
        onRetry={() => void campaigns.refresh()}
      />
    );
  }
  const { data, meta } = campaigns.data;
  const webData = web.data?.data;
  const webCampaigns = webData?.breakdowns?.utmCampaigns ?? [];
  const hasWeb = webData?.breakdowns != null;

  const visitorsByCampaign = new Map(
    webCampaigns.map((row) => [row.value.trim().toLowerCase(), row.visitors]),
  );
  const rows: CampaignRow[] = data.campaigns.map((economics) => ({
    key: `${economics.channel}:${economics.campaign}`,
    campaign: economics.campaign,
    channel: economics.channel,
    visitors: hasWeb
      ? (visitorsByCampaign.get(economics.campaign.trim().toLowerCase()) ?? 0)
      : null,
    economics,
  }));
  const known = new Set(data.campaigns.map((row) => row.campaign.trim().toLowerCase()));
  for (const row of webCampaigns) {
    if (known.has(row.value.trim().toLowerCase())) continue;
    rows.push({
      key: `web:${row.value}`,
      campaign: row.value,
      channel: null,
      visitors: row.visitors,
      economics: null,
    });
  }
  rows.sort(
    (a, b) =>
      (b.economics?.students ?? 0) - (a.economics?.students ?? 0) ||
      (b.visitors ?? 0) - (a.visitors ?? 0),
  );

  const attributed = data.campaigns.reduce((sum, row) => sum + row.students, 0);
  const converted = data.campaigns.reduce((sum, row) => sum + row.converted, 0);
  const campaignVisitors = webCampaigns.reduce((sum, row) => sum + row.visitors, 0);

  const spendByMonth = new Map<string, number>();
  for (const row of data.monthlySpend) {
    spendByMonth.set(row.month, (spendByMonth.get(row.month) ?? 0) + row.amountBrl);
  }
  const experiments = webData?.experiments;

  return (
    <div>
      <SectorHeader
        title="Campanhas & Experimentos"
        icon={FlaskConical}
        meta={meta}
        refreshing={campaigns.loading || web.loading}
        onRefresh={() => {
          void campaigns.refresh();
          void web.refresh();
        }}
      />
      <ControlsBar
        aside={`Visitas dos últimos ${PERIOD_LABEL[periodDays]}; custo e retorno desde o início`}
      >
        <PeriodTabs value={periodDays} onChange={setPeriodDays} />
      </ControlsBar>
      <WebAnalyticsNotice data={webData} />
      <CampaignGuide />

      <KpiStrip
        label="Resumo das campanhas"
        items={[
          {
            id: 'spend',
            label: 'Investimento em mídia',
            value: brl.format(data.mediaInvestmentBrl),
            hint: 'Total lançado, já descontados os estornos',
            source: 'movivo',
          },
          {
            id: 'campaigns',
            label: 'Campanhas com leitura',
            value: formatCount(data.campaigns.length),
            hint: `${formatCount(data.suppressedCampaigns)} campanha(s) com menos de ${data.minimumSegmentSize} cadastros ficam ocultas`,
            source: 'movivo',
          },
          {
            id: 'attributed',
            label: 'Cadastros de campanha',
            value: formatCount(attributed),
            hint: `${formatCount(converted)} convertidos em até ${data.attributionWindowDays} dias`,
            source: 'movivo',
          },
          {
            id: 'visitors',
            label: 'Visitantes de campanha',
            value: hasWeb ? formatCount(campaignVisitors) : '—',
            hint: hasWeb
              ? `Chegaram por link de campanha, ${PERIOD_LABEL[periodDays]}`
              : 'Sem dado do PostHog',
            source: 'posthog',
          },
        ]}
      />

      <Panel
        className="mt-4"
        title="Campanhas"
        description={
          rows.length > 0 && data.matureCohorts < 3
            ? `Baixa confiança no LTV: ${data.matureCohorts} coorte(s) madura(s). É uma estimativa, ainda não uma medida consolidada.`
            : 'Custo por cliente, retorno sobre o investimento e valor do cliente, campanha a campanha.'
        }
      >
        {rows.length === 0 ? (
          <EmptyState
            title="Sem campanhas publicáveis"
            description={`Nenhuma campanha alcançou ${data.minimumSegmentSize} cadastros nem trouxe visitas no período. Crie o link da campanha no gerador abaixo para começar a medir.`}
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-border">
            <TableScroll label="Campanhas, área rolável">
              <table className="w-full min-w-[66rem] text-sm">
                <thead className="bg-secondary/40">
                  <tr className={THEAD_ROW}>
                    <Th>Campanha</Th>
                    <Th>Visitantes</Th>
                    <Th>Cadastros</Th>
                    <Th>Convertidos</Th>
                    <Th>Investimento</Th>
                    <Th>CAC</Th>
                    <Th>Receita recebida</Th>
                    <Th>ROAS</Th>
                    <Th>LTV/CAC</Th>
                    <Th>Payback</Th>
                    <Th>Sinal</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const economics = row.economics;
                    const signal = SIGNAL[economics?.signal ?? 'UNKNOWN'];
                    return (
                      <tr key={row.key} className={TBODY_ROW}>
                        <th scope="row" className={cn(TD, 'text-left')}>
                          <span className="block font-semibold">{row.campaign}</span>
                          <span className="block text-xs font-normal text-muted-foreground">
                            {row.channel
                              ? channelLabel(row.channel)
                              : 'só visitas, sem cadastro ainda'}
                          </span>
                        </th>
                        <td className={TD_NUM}>{formatCount(row.visitors)}</td>
                        {economics ? (
                          <>
                            <td className={TD_NUM}>{formatCount(economics.students)}</td>
                            <td className={TD_NUM}>
                              {formatCount(economics.converted)}{' '}
                              <span className="text-muted-foreground">
                                (
                                {formatPercent(
                                  economics.students
                                    ? economics.converted / economics.students
                                    : null,
                                )}
                                )
                              </span>
                            </td>
                            <td className={TD_NUM}>
                              {economics.investmentBrl === null
                                ? 'sem investimento direto'
                                : brl.format(economics.investmentBrl)}
                            </td>
                            <td className={TD_NUM} title={economics.cac.definition}>
                              {formatMetric(economics.cac)}
                            </td>
                            <td className={TD_NUM}>{formatMetric(economics.receivedRevenue)}</td>
                            <td className={TD_NUM}>{formatMetric(economics.roas)}</td>
                            <td className={TD_NUM}>{formatMetric(economics.ltvToCac)}</td>
                            <td className={TD_NUM}>{formatMetric(economics.paybackMonths)}</td>
                            <td className={cn(TD, 'whitespace-nowrap')}>
                              <StatusBadge tone={signal.tone}>{signal.label}</StatusBadge>
                            </td>
                          </>
                        ) : (
                          <td
                            colSpan={9}
                            className={cn(TD, 'text-center text-xs text-muted-foreground')}
                          >
                            Menos de {data.minimumSegmentSize} cadastros atribuídos: economia oculta
                            por privacidade.
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          </div>
        )}
      </Panel>

      <PanelGrid>
        <CampaignLinkBuilder />
        <AdSpendManager canWrite={canWrite} onChanged={() => void campaigns.refresh()} />
      </PanelGrid>

      <PanelGrid>
        <Panel
          title="Criativos"
          description={`Cada variação de anúncio marcada no link (campo “variação” do gerador): cadastros e conversão em até ${data.attributionWindowDays} dias.`}
          source="movivo"
        >
          <BarList
            valueLabel="Cadastros"
            emptyText={`Nenhum criativo com ${data.minimumSegmentSize} cadastros ou mais.`}
            rows={data.creatives.map((row) => ({
              key: `${row.campaign ?? ''}:${row.content}`,
              label: row.campaign ? `${row.content} · ${row.campaign}` : row.content,
              value: row.students,
              secondary: `${formatPercent(row.students ? row.converted / row.students : null)} conv.`,
            }))}
          />
          {data.suppressedCreatives ? (
            <p className="mt-3 text-xs text-muted-foreground">
              {formatCount(data.suppressedCreatives)} criativo(s) com menos de{' '}
              {data.minimumSegmentSize} cadastros ocultos.
            </p>
          ) : null}
        </Panel>
        <Panel
          title="Investimento por mês"
          description="Últimos 12 meses, todos os canais."
          source="movivo"
        >
          <BarList
            valueLabel="Investido"
            limit={12}
            emptyText="Nenhum investimento lançado nos últimos 12 meses."
            format={(value) => (value === null ? '—' : brl.format(value))}
            rows={[...spendByMonth.entries()].reverse().map(([month, amount]) => ({
              key: month,
              label: monthFormat.format(new Date(`${month}-01T12:00:00Z`)),
              value: amount,
            }))}
          />
        </Panel>
      </PanelGrid>

      <Panel
        className="mt-4"
        title="Experimentos"
        description="Testes A/B criados no PostHog: duas versões de uma página ou oferta, para ver qual converte mais."
        source="posthog"
      >
        {experiments == null ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            {webData?.status === 'NOT_CONFIGURED'
              ? 'PostHog não configurado.'
              : 'A chave do PostHog não tem permissão para ler experimentos.'}
          </p>
        ) : experiments.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            Nenhum experimento criado no PostHog.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border">
            <TableScroll label="Experimentos, área rolável">
              <table className="w-full min-w-[40rem] text-sm">
                <thead className="bg-secondary/40">
                  <tr className={THEAD_ROW}>
                    <Th>Experimento</Th>
                    <Th>Identificador do teste</Th>
                    <Th>Status</Th>
                    <Th>Início</Th>
                    <Th>Fim</Th>
                  </tr>
                </thead>
                <tbody>
                  {experiments.map((experiment) => {
                    const status = EXPERIMENT_STATUS[experiment.status];
                    return (
                      <tr key={experiment.id} className={TBODY_ROW}>
                        <th scope="row" className={cn(TD, 'text-left font-semibold')}>
                          {experiment.name}
                        </th>
                        <td className={cn(TD, 'font-mono text-xs')}>
                          {experiment.featureFlagKey ?? '—'}
                        </td>
                        <td className={cn(TD, 'whitespace-nowrap')}>
                          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                        </td>
                        <td className={TD_NUM}>
                          {experiment.startDate
                            ? dateFormat.format(new Date(experiment.startDate))
                            : '—'}
                        </td>
                        <td className={TD_NUM}>
                          {experiment.endDate
                            ? dateFormat.format(new Date(experiment.endDate))
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          </div>
        )}
      </Panel>

      <CoverageNotes notes={[...meta.dataQuality, ...(web.data?.meta.dataQuality ?? [])]} />
    </div>
  );
}
