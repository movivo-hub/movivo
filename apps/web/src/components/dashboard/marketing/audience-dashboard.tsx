'use client';

import { Target } from 'lucide-react';
import { useCallback, useState } from 'react';
import {
  DEFAULT_MARKETING_PERIOD_DAYS,
  type ControlCenterMarketingResponse,
  type MarketingPeriodDays,
  type MarketingSegmentDimension,
} from '@movivo/shared';

import { getMarketing, getMarketingInsights, getWebAnalytics } from '@/lib/control-center-api';

import {
  ResourceState,
  SectorHeader,
  formatMetric,
  useControlCenterResource,
} from '../control-center-ui';
import { CancellationsPanel } from './cancellations-panel';
import {
  BarList,
  CoverageNotes,
  formatCount,
  formatPercent,
  KpiStrip,
  MarketingSkeleton,
  Panel,
  PanelGrid,
  PERIOD_LABEL,
  PeriodTabs,
  SourceTag,
} from './marketing-ui';

type Segment = ControlCenterMarketingResponse['data']['segments'][number];

const DIMENSIONS: ReadonlyArray<{
  id: MarketingSegmentDimension;
  title: string;
  description: string;
}> = [
  { id: 'PRIMARY_GOAL', title: 'Objetivo principal', description: 'O que a pessoa quer alcançar.' },
  { id: 'MODALITY', title: 'Modalidade', description: 'Uma pessoa pode treinar mais de uma.' },
  {
    id: 'TRAINING_LOCATION',
    title: 'Local de treino',
    description: 'Local da modalidade principal.',
  },
  {
    id: 'PREFERRED_PERIOD',
    title: 'Período preferido',
    description: 'Horário mais frequente na rotina declarada.',
  },
  { id: 'AGE_BAND', title: 'Faixa etária', description: 'Só a faixa sai do banco, nunca a data.' },
  { id: 'BIOLOGICAL_SEX', title: 'Sexo biológico', description: 'Como declarado no cadastro.' },
];

const AGE_ORDER = ['18-24', '25-34', '35-44', '45-54', '55+'];

function byDimension(segments: readonly Segment[], dimension: MarketingSegmentDimension) {
  const rows = segments.filter((segment) => segment.dimension === dimension);
  return dimension === 'AGE_BAND'
    ? [...rows].sort((a, b) => AGE_ORDER.indexOf(a.value) - AGE_ORDER.indexOf(b.value))
    : rows;
}

function topOf(segments: readonly Segment[], dimension: MarketingSegmentDimension) {
  const rows = segments.filter((segment) => segment.dimension === dimension);
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const top = rows.reduce<Segment | null>(
    (best, row) => (!best || row.count > best.count ? row : best),
    null,
  );
  return { top, share: top && total ? top.count / total : null };
}

export function AudienceDashboard({ canOpenStudent = false }: { canOpenStudent?: boolean }) {
  const [periodDays, setPeriodDays] = useState<MarketingPeriodDays>(DEFAULT_MARKETING_PERIOD_DAYS);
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
  const kpi = (dimension: MarketingSegmentDimension, label: string) => {
    const { top, share } = topOf(data.segments, dimension);
    return {
      id: dimension,
      label,
      value: top?.label ?? '—',
      hint: top ? `${formatPercent(share)} da base` : 'Suprimido (grupo com menos de 10)',
      source: 'movivo' as const,
    };
  };
  const planMix = insights.data?.data.planMix ?? [];
  const clicked = web.data?.data.landing?.planSelections ?? [];

  return (
    <div>
      <SectorHeader
        title="Perfil de Clientes"
        icon={Target}
        meta={meta}
        refreshing={marketing.loading}
        onRefresh={() => {
          void marketing.refresh();
          void insights.refresh();
          void web.refresh();
        }}
      />
      <p className="mt-4 max-w-3xl text-label text-muted-foreground">
        Base: cadastros novos concluídos, desde o início. Grupos com menos de{' '}
        {data.minimumSegmentSize} pessoas são ocultados (a dimensão inteira sai, para não ser
        recomposta por subtração). Hoje há {formatCount(data.suppressedSegments)} segmentos ocultos.
      </p>

      <KpiStrip
        label="Perfil predominante"
        items={[
          {
            id: 'base',
            label: 'Cadastros concluídos',
            value: formatMetric(data.funnel.formSubmitted),
            hint: 'Desde o início',
            source: 'movivo',
          },
          kpi('PRIMARY_GOAL', 'Objetivo mais comum'),
          kpi('MODALITY', 'Modalidade mais comum'),
          kpi('AGE_BAND', 'Faixa etária mais comum'),
        ]}
      />

      <PanelGrid>
        {DIMENSIONS.map((dimension) => {
          const rows = byDimension(data.segments, dimension.id);
          const total = rows.reduce((sum, row) => sum + row.count, 0);
          return (
            <Panel
              key={dimension.id}
              title={dimension.title}
              description={dimension.description}
              source="movivo"
            >
              <BarList
                valueLabel="Pessoas"
                emptyText="Oculto: algum grupo teria menos de 10 pessoas."
                rows={rows.map((row) => ({
                  key: row.value,
                  label: row.label,
                  value: row.count,
                  secondary:
                    dimension.id === 'MODALITY'
                      ? undefined
                      : formatPercent(total ? row.count / total : null),
                }))}
              />
            </Panel>
          );
        })}
      </PanelGrid>

      <Panel
        className="mt-4"
        title="Plano: da intenção à contratação"
        description={`Clique na página de preços e plano escolhido ao abrir o cadastro nos últimos ${PERIOD_LABEL[periodDays]}; contratado = assinaturas em trial ou ativas hoje.`}
        actions={<PeriodTabs value={periodDays} onChange={setPeriodDays} />}
      >
        <div className="grid gap-6 md:grid-cols-3">
          {[
            {
              id: 'clicked',
              title: 'Clicado nos preços',
              source: 'posthog' as const,
              rows: clicked.map((row) => ({ key: row.key, label: row.label, value: row.visitors })),
              empty:
                web.data?.data.status === 'NOT_CONFIGURED'
                  ? 'PostHog não configurado.'
                  : 'Sem cliques no período.',
            },
            {
              id: 'selected',
              title: 'Escolhido no cadastro',
              source: 'movivo' as const,
              rows: planMix
                .filter((row) => row.selected !== 0)
                .map((row) => ({ key: row.plan, label: row.label, value: row.selected })),
              empty: 'Sem cadastros no período.',
            },
            {
              id: 'contracted',
              title: 'Contratado hoje',
              source: 'movivo' as const,
              rows: planMix
                .filter((row) => row.contracted !== 0)
                .map((row) => ({ key: row.plan, label: row.label, value: row.contracted })),
              empty: 'Sem assinaturas em trial ou ativas.',
            },
          ].map((column) => {
            const suppressed = column.rows.some((row) => row.value === null);
            return (
              <div key={column.id} className="min-w-0">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-foreground">{column.title}</h3>
                  <SourceTag source={column.source} />
                </div>
                {suppressed ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Oculto: algum plano teria menos de 10 pessoas.
                  </p>
                ) : (
                  <BarList valueLabel="Pessoas" rows={column.rows} emptyText={column.empty} />
                )}
              </div>
            );
          })}
        </div>
      </Panel>

      <CancellationsPanel canOpenStudent={canOpenStudent} />

      <CoverageNotes notes={meta.dataQuality} />
    </div>
  );
}
