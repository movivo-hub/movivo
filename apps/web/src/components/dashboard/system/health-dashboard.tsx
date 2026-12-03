'use client';

import { ServerCog } from 'lucide-react';
import { useCallback } from 'react';
import {
  COMPONENT_GROUP_LABELS,
  COMPONENT_GROUPS,
  COMPONENT_STATE_LABELS,
  type ControlCenterPercentiles,
  type ControlCenterSlo,
  type ControlCenterSystemResponse,
  type SystemOps,
} from '@movivo/shared';

import { getSystemSummary } from '@/lib/control-center-api';
import { getSystemOps } from '@/lib/system-api';
import { cn } from '@/lib/utils';

import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import { DataTable, type Column } from '../finance/finance-ui';
import {
  KpiStrip,
  MarketingSkeleton,
  Notice,
  Panel,
  PanelGrid,
  TrendArea,
} from '../marketing/marketing-ui';
import { ms, num, relativeTime, StateDot, uptime } from './system-ui';

const pct = (value: number | null, digits = 2) =>
  value === null
    ? '—'
    : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits }).format(value)}%`;

export function HealthDashboard() {
  const loadOps = useCallback((signal?: AbortSignal) => getSystemOps(signal), []);
  const loadSummary = useCallback((signal?: AbortSignal) => getSystemSummary(signal), []);
  const ops = useControlCenterResource(loadOps);
  const summary = useControlCenterResource(loadSummary);

  if (!ops.data) {
    return ops.loading && !ops.error ? (
      <MarketingSkeleton />
    ) : (
      <ResourceState
        loading={ops.loading}
        error={ops.error}
        forbidden={ops.forbidden}
        onRetry={() => void ops.refresh()}
      />
    );
  }
  const data = ops.data.data;
  const system = summary.data?.data ?? null;
  const refresh = () => {
    void ops.refresh();
    void summary.refresh();
  };

  return (
    <div>
      <SectorHeader
        title="Saúde & Disponibilidade"
        icon={ServerCog}
        meta={ops.data.meta}
        refreshing={ops.loading || summary.loading}
        onRefresh={refresh}
      />
      {ops.error ? (
        <Notice tone="warning" title="A última atualização falhou">
          {ops.error}
        </Notice>
      ) : null}

      <Summary data={data} />

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {COMPONENT_GROUPS.map((group) => (
          <Panel key={group} title={COMPONENT_GROUP_LABELS[group]} bodyClassName="pt-2">
            <ul className="divide-y divide-border">
              {data.components
                .filter((component) => component.group === group)
                .map((component) => (
                  <li key={component.key} className="flex items-start gap-3 py-3">
                    <span className="mt-1.5">
                      <StateDot state={component.state} pulse />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-label font-medium">{component.name}</span>
                        {component.latencyMs !== null ? (
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            {ms(component.latencyMs)}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        <span className="font-medium">
                          {COMPONENT_STATE_LABELS[component.state]}
                        </span>
                        {' · '}
                        {component.detail}
                      </p>
                    </div>
                  </li>
                ))}
            </ul>
          </Panel>
        ))}
      </div>

      <PanelGrid>
        <Slos slos={system?.slos ?? []} loading={!system && summary.loading} />
        <Runtime data={data} />
      </PanelGrid>

      <PanelGrid>
        <Latency
          title="Tempo de resposta no WhatsApp"
          description="Da mensagem do aluno até a resposta chegar: fila, IA e envio."
          percentiles={system?.whatsappLatency ?? null}
          daily={system?.whatsappLatencyP95Daily ?? []}
        />
        <Latency
          title="Tempo da IA"
          description="Só a chamada ao modelo, sem fila nem WhatsApp."
          percentiles={system?.aiLatency ?? null}
          daily={system?.aiLatencyP95Daily ?? []}
        />
      </PanelGrid>

      <AiErrors data={data} />

      {system?.pendingCapabilities.length ? (
        <Notice tone="info" title="Ainda não medimos">
          {system.pendingCapabilities.map((item) => item.title).join(' · ')}
        </Notice>
      ) : null}
    </div>
  );
}

function Summary({ data }: { data: SystemOps }) {
  const counted = data.components.filter(
    (component) => component.state !== 'IDLE' && component.state !== 'NOT_CONFIGURED',
  );
  const problems = data.components.filter(
    (component) => component.state === 'DOWN' || component.state === 'DEGRADED',
  );
  const failed = data.queues.reduce((sum, queue) => sum + queue.failed, 0);
  return (
    <KpiStrip
      label="Resumo do sistema"
      items={[
        {
          id: 'overall',
          label: 'Situação geral',
          value: COMPONENT_STATE_LABELS[data.overall],
          hint: `${num(counted.length - problems.length)} de ${num(counted.length)} peças em uso funcionando`,
        },
        {
          id: 'problems',
          label: 'Peças com problema',
          value: num(problems.length),
          hint: problems.length
            ? problems.map((component) => component.name.split(' (')[0]).join(', ')
            : 'Nenhuma',
        },
        {
          id: 'failed',
          label: 'Jobs com falha',
          value: num(failed),
          hint: failed ? 'Reprocesse em Filas & Jobs' : 'Nenhuma falha guardada',
        },
        {
          id: 'version',
          label: 'Versão no ar',
          value: data.runtime.revision.slice(0, 7),
          hint: `Ambiente ${data.runtime.environment} · no ar há ${uptime(data.runtime.uptimeSeconds)}`,
        },
      ]}
    />
  );
}

const SLO_STATE = {
  GREEN: 'OK',
  YELLOW: 'DEGRADED',
  RED: 'DOWN',
  UNKNOWN: 'IDLE',
} as const;

function Slos({ slos, loading }: { slos: readonly ControlCenterSlo[]; loading: boolean }) {
  return (
    <Panel
      title="Objetivos de serviço"
      description="Cada objetivo tem uma meta e uma margem de erro no período. Margem acabando: priorize estabilidade."
    >
      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-muted" />
      ) : slos.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">Sem objetivos definidos.</p>
      ) : (
        <ul className="divide-y divide-border">
          {slos.map((slo) => {
            const consumed = slo.errorBudgetConsumedPercent;
            const state = SLO_STATE[slo.status];
            return (
              <li key={slo.key} className="grid gap-1.5 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2 text-label font-medium">
                    <StateDot state={state} />
                    <span className="truncate">{slo.title}</span>
                  </span>
                  <span className="shrink-0 font-mono text-xs">
                    {pct(slo.currentPercent)}
                    <span className="text-muted-foreground"> / meta {pct(slo.targetPercent)}</span>
                  </span>
                </div>
                <div
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                  role="img"
                  aria-label={`Margem de erro usada: ${pct(consumed, 0)}`}
                >
                  <div
                    className={cn(
                      'h-full rounded-full',
                      state === 'DOWN'
                        ? 'bg-coral'
                        : state === 'DEGRADED'
                          ? 'bg-amber-500'
                          : 'bg-[#0a7d52] dark:bg-verde-pulso',
                    )}
                    style={{ width: `${Math.min(consumed ?? 0, 100)}%` }}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Margem de erro usada: {pct(consumed, 0)} · {num(slo.samples)} registros em 30 dias
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Runtime({ data }: { data: SystemOps }) {
  const runtime = data.runtime;
  const rows: Array<[string, string]> = [
    ['Commit', runtime.revision === 'local' ? 'local (sem commit)' : runtime.revision.slice(0, 12)],
    ['Ambiente', runtime.environment],
    ['Node.js', runtime.nodeVersion],
    [
      'No ar desde',
      new Date(runtime.startedAt).toLocaleString('pt-BR', { timeZone: runtime.timezone }),
    ],
    ['Memória (RSS)', `${runtime.memoryRssMb} MB`],
    ['Heap usado', `${runtime.heapUsedMb} de ${runtime.heapTotalMb} MB`],
    ['Carga (1, 5, 15 min)', runtime.loadAverage.join(' · ')],
    ['CPUs', num(runtime.cpuCount)],
    [
      'Outbox pendente',
      `${num(data.outbox.pending)}${data.outbox.oldestPendingAt ? ` (mais antigo ${relativeTime(data.outbox.oldestPendingAt)})` : ''}`,
    ],
    ['Entregas travadas', num(data.outbox.stuckDeliveries)],
  ];
  return (
    <Panel title="Servidor da API" description="Processo que está respondendo agora.">
      <dl className="grid grid-cols-2 gap-x-6">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex items-baseline justify-between gap-3 border-b border-border py-2.5"
          >
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="truncate font-mono text-xs" title={value}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function Latency({
  title,
  description,
  percentiles,
  daily,
}: {
  title: string;
  description: string;
  percentiles: ControlCenterPercentiles | null;
  daily: ControlCenterSystemResponse['data']['whatsappLatencyP95Daily'];
}) {
  const items: Array<[string, number | null]> = [
    ['Comum (p50)', percentiles?.p50.value ?? null],
    ['Ruim (p95)', percentiles?.p95.value ?? null],
    ['Pior (p99)', percentiles?.p99.value ?? null],
  ];
  return (
    <Panel title={title} description={description}>
      <dl className="grid grid-cols-3 gap-2">
        {items.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-secondary/50 p-3">
            <dt className="text-[11px] text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-mono text-lg font-bold">{ms(value)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 mb-1 text-xs text-muted-foreground">
        p95 por dia ({num(percentiles?.samples ?? 0)} amostras em 30 dias)
      </p>
      {daily.length && (percentiles?.samples ?? 0) > 0 ? (
        <TrendArea points={daily} unit="ms" height={160} />
      ) : (
        <p className="py-10 text-center text-xs text-muted-foreground">Sem amostras no período.</p>
      )}
    </Panel>
  );
}

function AiErrors({ data }: { data: SystemOps }) {
  const columns: Column<SystemOps['ai']['errors'][number]>[] = [
    {
      key: 'vendor',
      label: 'Provedor',
      width: '18%',
      render: (row) => (row.vendor === 'TODAS_AS_ROTAS' ? 'Todas as rotas' : row.vendor),
    },
    {
      key: 'model',
      label: 'Modelo',
      width: '28%',
      render: (row) => <span className="font-mono text-xs">{row.model}</span>,
    },
    {
      key: 'code',
      label: 'Erro',
      width: '24%',
      render: (row) => <span className="font-mono text-xs">{row.errorCode}</span>,
    },
    { key: 'count', label: 'Vezes', width: '12%', align: 'right', render: (row) => num(row.count) },
    {
      key: 'last',
      label: 'Última',
      width: '18%',
      render: (row) => <span className="text-xs">{relativeTime(row.lastAt)}</span>,
    },
  ];
  return (
    <Panel
      className="mt-4"
      title="Erros de IA nas últimas 24 horas"
      description={`${num(data.ai.failed24h)} de ${num(data.ai.calls24h)} chamadas falharam. VENDOR_AUTH = chave recusada; RATE_LIMIT = limite do provedor; TIMEOUT = demorou demais.`}
    >
      <DataTable
        label="Erros de IA"
        columns={columns}
        rows={data.ai.errors}
        rowKey={(row) => `${row.vendor}-${row.model}-${row.errorCode}`}
        empty="Nenhuma chamada de IA falhou nas últimas 24 horas."
        minWidth="min-w-[40rem]"
      />
    </Panel>
  );
}
