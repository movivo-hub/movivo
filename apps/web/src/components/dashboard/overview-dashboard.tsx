'use client';

import type { ControlCenterPillar, OverviewDigest, OverviewKpi } from '@movivo/shared';
import {
  Bot,
  CircleGauge,
  Landmark,
  Megaphone,
  ServerCog,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';

import { getOverviewDigest } from '@/lib/control-center-api';
import { cn } from '@/lib/utils';

import {
  formatMetric,
  ResourceState,
  SectorHeader,
  useControlCenterResource,
} from './control-center-ui';
import { AttentionCard, CategoryCard } from './overview/category-card';
import { ChangeBadge } from './overview/overview-ui';
import { RevenueChart } from './overview/revenue-chart';

const REFRESH_INTERVAL_MS = 60_000;

const PILLAR_ICON: Record<ControlCenterPillar, LucideIcon> = {
  STUDENTS: UsersRound,
  FINANCE: Landmark,
  MARKETING: Megaphone,
  AI: Bot,
  SYSTEM: ServerCog,
};

const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const signedBrl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
  signDisplay: 'always',
});

function difference(kpi: OverviewKpi): { text: string; good: boolean | null } | null {
  const current = kpi.metric.value;
  if (current === null || kpi.previous === null || kpi.metric.status === 'UNAVAILABLE') {
    return null;
  }
  const diff = current - kpi.previous;
  const text =
    kpi.metric.unit === 'BRL'
      ? signedBrl.format(diff)
      : `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${integer.format(Math.abs(diff))}`;
  const good = diff === 0 ? null : kpi.better === 'UP' ? diff > 0 : diff < 0;
  return { text, good };
}

function KpiCard({ kpi }: { kpi: OverviewKpi }) {
  const diff = difference(kpi);
  return (
    <Link
      href={kpi.href}
      title={kpi.metric.definition}
      className="group flex min-w-0 flex-col rounded-2xl border border-border bg-card p-5 transition-colors hover:border-foreground/25 focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="text-sm font-medium text-muted-foreground">{kpi.label}</span>
        <ChangeBadge
          current={kpi.metric.value}
          previous={kpi.previous}
          better={kpi.better}
          comparedTo={kpi.comparedTo}
        />
      </span>
      <span className="mt-5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="font-mono text-3xl font-semibold tracking-tight text-foreground">
          {formatMetric(kpi.metric)}
        </span>
        <span className="text-xs text-muted-foreground">
          {diff ? (
            <span
              className={cn(
                'font-mono font-semibold',
                diff.good === true && 'text-emerald-700 dark:text-emerald-400',
                diff.good === false && 'text-[#b4441f] dark:text-coral',
              )}
            >
              {diff.text}
            </span>
          ) : null}{' '}
          vs. {kpi.comparedTo}
        </span>
      </span>
    </Link>
  );
}

function OverviewSections({ data }: { data: OverviewDigest }) {
  const pillarOf = (key: ControlCenterPillar) => data.pillars.find((item) => item.pillar === key);
  return (
    <div className="mt-6 space-y-4">
      {data.kpis.length > 0 ? (
        <section
          aria-label="Indicadores principais"
          className={cn(
            'grid gap-4 sm:grid-cols-2',
            data.kpis.length >= 4 ? 'xl:grid-cols-4' : data.kpis.length === 3 && 'xl:grid-cols-3',
          )}
        >
          {data.kpis.map((kpi) => (
            <KpiCard key={kpi.key} kpi={kpi} />
          ))}
        </section>
      ) : null}

      {data.revenue.length > 0 ? <RevenueChart months={data.revenue} /> : null}

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <AttentionCard pillars={data.pillars} icons={PILLAR_ICON} />
        {data.categories.map((category) => {
          const pillar = pillarOf(category.pillar);
          return pillar ? (
            <CategoryCard
              key={category.pillar}
              pillar={pillar}
              category={category}
              icon={PILLAR_ICON[category.pillar]}
            />
          ) : null;
        })}
      </div>
    </div>
  );
}

export function OverviewDashboard() {
  const state = useControlCenterResource(getOverviewDigest);
  const { refresh } = state;

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  if (!state.data) {
    return (
      <ResourceState
        loading={state.loading}
        error={state.error}
        forbidden={state.forbidden}
        onRetry={() => void state.refresh()}
      />
    );
  }
  return (
    <div>
      <SectorHeader
        title="Visão Geral"
        icon={CircleGauge}
        meta={state.data.meta}
        refreshing={state.loading}
        onRefresh={() => void state.refresh()}
      />
      {state.error ? (
        <p
          role="alert"
          className="mt-4 rounded-lg bg-destructive p-3 text-label text-destructive-foreground"
        >
          A última atualização falhou: {state.error}
        </p>
      ) : null}
      <OverviewSections data={state.data.data} />
    </div>
  );
}
