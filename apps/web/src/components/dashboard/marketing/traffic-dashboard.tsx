'use client';

import { Globe } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_MARKETING_PERIOD_DAYS,
  LANDING_CTA_EVENTS,
  type ControlCenterWebAnalyticsResponse,
  type MarketingPeriodDays,
  type WebAnalyticsRow,
} from '@movivo/shared';

import { getWebAnalytics } from '@/lib/control-center-api';
import { buildFaq } from '@/lib/landing/faq';

import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import {
  BarList,
  ControlsBar,
  CoverageNotes,
  Delta,
  formatCount,
  formatDecimal,
  formatDuration,
  formatPercent,
  KpiStrip,
  MarketingSkeleton,
  Notice,
  PanelGrid,
  Panel,
  PeriodTabs,
  ratio,
  TabbedPanel,
  TrendArea,
  type BarRow,
} from './marketing-ui';

type WebData = ControlCenterWebAnalyticsResponse['data'];

const DEVICE_LABELS: Record<string, string> = {
  Mobile: 'Celular',
  Desktop: 'Computador',
  Tablet: 'Tablet',
};

const START_CTA_KEYS = new Set(
  Object.entries(LANDING_CTA_EVENTS)
    .filter(([, cta]) => cta.startsTrial)
    .map(([key]) => key),
);

const FAQ_QUESTIONS = new Map(buildFaq().map((item) => [item.id, item.question]));

function referrerLabel(value: string): string {
  return value === '$direct' ? 'Acesso direto' : value.replace(/^www\./, '');
}

function rows(
  items: readonly WebAnalyticsRow[] | undefined,
  label: (value: string) => string = (value) => value,
): BarRow[] {
  return (items ?? []).map((item) => ({
    key: item.value,
    label: label(item.value),
    value: item.visitors,
    title: `${label(item.value)}: ${formatCount(item.visitors)} visitantes, ${formatCount(item.views)} visualizações`,
  }));
}

export function WebAnalyticsNotice({ data }: { data: WebData | null | undefined }) {
  if (!data || data.status === 'OK') return null;
  if (data.status === 'NOT_CONFIGURED') {
    return (
      <Notice tone="setup" title="PostHog ainda não está ligado ao painel">
        <p>{data.reason}</p>
        <p className="mt-1">
          Os blocos marcados como PostHog aparecem assim que a chave pessoal e o número do projeto
          do PostHog forem configurados no servidor. Os números do banco da MOVIVO continuam
          valendo.
        </p>
      </Notice>
    );
  }
  return (
    <Notice tone="warning" title="Não foi possível atualizar os dados do PostHog">
      {data.reason}
    </Notice>
  );
}

type Series = 'visitors' | 'pageviews';

function TrafficSections({ data, periodDays }: { data: WebData; periodDays: MarketingPeriodDays }) {
  const [series, setSeries] = useState<Series>('visitors');
  const { kpis, breakdowns, landing } = data;
  if (!kpis) return null;

  const points = data.daily.map((point) => ({ date: point.date, value: point[series] }));
  const landingBase = landing?.landingVisitors ?? 0;

  return (
    <>
      <KpiStrip
        selected={series}
        onSelect={(id) => setSeries(id as Series)}
        items={[
          {
            id: 'visitors',
            label: 'Visitantes',
            value: formatCount(kpis.visitors.current),
            delta: <Delta {...kpis.visitors} periodDays={periodDays} />,
          },
          {
            id: 'pageviews',
            label: 'Visualizações de página',
            value: formatCount(kpis.pageviews.current),
            delta: <Delta {...kpis.pageviews} periodDays={periodDays} />,
          },
          {
            id: 'bounce',
            label: 'Taxa de rejeição',
            value: formatPercent(kpis.bounceRate.current),
            delta: (
              <Delta {...kpis.bounceRate} better="down" mode="points" periodDays={periodDays} />
            ),
            hint: 'Uma página só, menos de 10 s',
            selectable: false,
          },
          {
            id: 'duration',
            label: 'Duração média da sessão',
            value: formatDuration(kpis.avgSessionSeconds.current),
            delta: <Delta {...kpis.avgSessionSeconds} periodDays={periodDays} />,
            hint: `${formatCount(kpis.sessions.current)} sessões · ${formatDecimal(kpis.pagesPerSession.current)} páginas/sessão`,
            selectable: false,
          },
        ]}
      >
        <TrendArea points={points} unit={series === 'visitors' ? 'visitantes' : 'visualizações'} />
      </KpiStrip>

      <PanelGrid>
        <TabbedPanel
          title="Páginas"
          description="Onde as pessoas passam e por onde entram no site."
          source="posthog"
          tabs={[
            { id: 'pages', label: 'Mais vistas' },
            { id: 'entry', label: 'Entrada' },
          ]}
          render={(tab) => (
            <BarList
              valueLabel="Visitantes"
              rows={rows(tab === 'pages' ? breakdowns?.pages : breakdowns?.entryPages)}
            />
          )}
        />
        <TabbedPanel
          title="Origem do tráfego"
          description="Site de onde a visita veio ou, se veio por link de campanha, a fonte e o tipo de mídia."
          source="posthog"
          tabs={[
            { id: 'referrers', label: 'Sites' },
            { id: 'source', label: 'Fonte do link' },
            { id: 'medium', label: 'Tipo de mídia' },
          ]}
          render={(tab) => (
            <BarList
              valueLabel="Visitantes"
              emptyText={
                tab === 'referrers'
                  ? 'Sem visitas no período.'
                  : 'Nenhuma visita por link de campanha no período. Links criados no gerador de Campanhas aparecem aqui.'
              }
              rows={
                tab === 'referrers'
                  ? rows(breakdowns?.referrers, referrerLabel)
                  : rows(tab === 'source' ? breakdowns?.utmSources : breakdowns?.utmMediums)
              }
            />
          )}
        />
        <TabbedPanel
          title="Localização"
          description="Pelo IP da visita, no nível de país e estado, nunca cidade."
          source="posthog"
          tabs={[
            { id: 'regions', label: 'Estados' },
            { id: 'countries', label: 'Países' },
          ]}
          render={(tab) => (
            <BarList
              valueLabel="Visitantes"
              rows={rows(tab === 'regions' ? breakdowns?.regions : breakdowns?.countries)}
            />
          )}
        />
        <TabbedPanel
          title="Tecnologia"
          description="Aparelho, navegador e sistema de quem visita."
          source="posthog"
          tabs={[
            { id: 'devices', label: 'Dispositivo' },
            { id: 'browsers', label: 'Navegador' },
            { id: 'os', label: 'Sistema' },
          ]}
          render={(tab) => (
            <BarList
              valueLabel="Visitantes"
              rows={
                tab === 'devices'
                  ? rows(breakdowns?.devices, (value) => DEVICE_LABELS[value] ?? value)
                  : rows(tab === 'browsers' ? breakdowns?.browsers : breakdowns?.operatingSystems)
              }
            />
          )}
        />
      </PanelGrid>

      {landing ? (
        <>
          <h2 className="mt-10 text-h3 font-semibold">Engajamento da landing</h2>
          <p className="mt-1 text-label text-muted-foreground">
            O que acontece na página inicial: até onde a pessoa lê, onde clica e o que pergunta.
          </p>
          <KpiStrip
            label="Engajamento da landing"
            items={[
              {
                id: 'landing',
                label: 'Pessoas na landing',
                value: formatCount(landing.landingVisitors),
                hint: 'Viram a página inicial',
              },
              {
                id: 'cta',
                label: 'Clicaram em começar',
                value: formatCount(landing.ctaVisitors.current),
                delta: <Delta {...landing.ctaVisitors} periodDays={periodDays} />,
                hint: `${formatPercent(ratio(landing.ctaVisitors.current, landingBase))} de quem viu a landing`,
              },
              {
                id: 'form',
                label: 'Seguiram para o formulário',
                value: formatCount(landing.formStarted.current),
                delta: <Delta {...landing.formStarted} periodDays={periodDays} />,
                hint: 'Abriram o formulário de cadastro',
              },
              {
                id: 'instagram',
                label: 'Cliques no Instagram',
                value: formatCount(landing.instagramClicks),
                hint: 'Link do rodapé',
              },
            ]}
          />
          <PanelGrid>
            <Panel
              title="Até onde a pessoa lê"
              description="Pessoas que viram cada seção, na ordem da página. A queda mostra onde o interesse acaba."
              source="posthog"
            >
              <BarList
                valueLabel="Pessoas"
                limit={12}
                max={Math.max(landingBase, ...landing.sections.map((row) => row.visitors), 1)}
                rows={landing.sections.map((row) => ({
                  key: row.key,
                  label: row.label,
                  value: row.visitors,
                  secondary: formatPercent(ratio(row.visitors, landingBase)),
                }))}
              />
            </Panel>
            <Panel
              title="Cliques em começar, por posição"
              description="Qual botão da página leva mais gente ao cadastro."
              source="posthog"
            >
              <BarList
                valueLabel="Pessoas"
                rows={landing.ctaClicks
                  .filter((row) => START_CTA_KEYS.has(row.key))
                  .map((row) => ({
                    key: row.key,
                    label: row.label,
                    value: row.visitors,
                    secondary: `${formatCount(row.total)} cliques`,
                  }))}
              />
            </Panel>
            <Panel
              title="Plano clicado nos preços"
              description="Intenção na página. O plano contratado de fato está em Perfil de Clientes."
              source="posthog"
            >
              <BarList
                valueLabel="Pessoas"
                rows={landing.planSelections.map((row) => ({
                  key: row.key,
                  label: row.label,
                  value: row.visitors,
                  secondary: `${formatCount(row.total)} cliques`,
                }))}
              />
            </Panel>
            <Panel
              title="Dúvidas abertas no FAQ"
              description="As perguntas mais abertas são as objeções que a página ainda não resolve."
              source="posthog"
            >
              <BarList
                valueLabel="Aberturas"
                rows={landing.faqOpens.map((row) => ({
                  key: row.key,
                  label: FAQ_QUESTIONS.get(row.key) ?? row.label,
                  value: row.total,
                  secondary: `${formatCount(row.visitors)} pessoas`,
                }))}
              />
            </Panel>
          </PanelGrid>
        </>
      ) : null}
    </>
  );
}

export function TrafficDashboard() {
  const [periodDays, setPeriodDays] = useState<MarketingPeriodDays>(DEFAULT_MARKETING_PERIOD_DAYS);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const refreshRequested = useRef(false);
  const load = useCallback(
    (signal?: AbortSignal) => {
      const refresh = refreshRequested.current;
      refreshRequested.current = false;
      return getWebAnalytics(periodDays, { refresh, signal });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [periodDays, refreshNonce],
  );
  const state = useControlCenterResource(load);
  const data = state.data?.data;
  const fetchedAt = useMemo(
    () =>
      data?.fetchedAt
        ? new Intl.DateTimeFormat('pt-BR', {
            timeStyle: 'short',
            timeZone: 'America/Sao_Paulo',
          }).format(new Date(data.fetchedAt))
        : null,
    [data?.fetchedAt],
  );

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
  const response = state.data;
  return (
    <div>
      <SectorHeader
        title="Tráfego do site"
        icon={Globe}
        meta={response.meta}
        refreshing={state.loading}
        onRefresh={() => {
          refreshRequested.current = true;
          setRefreshNonce((value) => value + 1);
        }}
      />
      <ControlsBar
        aside={fetchedAt ? `PostHog consultado às ${fetchedAt} · cache de 15 min` : undefined}
      >
        <PeriodTabs value={periodDays} onChange={setPeriodDays} />
      </ControlsBar>
      <WebAnalyticsNotice data={response.data} />
      <TrafficSections data={response.data} periodDays={response.data.periodDays} />
      <CoverageNotes notes={response.meta.dataQuality} />
    </div>
  );
}
