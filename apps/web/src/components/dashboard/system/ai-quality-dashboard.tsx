'use client';

import { Gauge } from 'lucide-react';
import { useCallback, useState } from 'react';
import {
  agentTaskLabel,
  FIXED_CHAT_REPLY_LABELS,
  messageFlowName,
  type AiQualityResponse,
  type AiQualityScore,
  type AiQualityTask,
  type AiQualityWeek,
  type MarketingPeriodDays,
} from '@movivo/shared';

import { getAiQuality } from '@/lib/system-api';

import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import { DataTable, money, shortDay, type Column } from '../finance/finance-ui';
import { SelectInput } from '../marketing/form-ui';
import {
  BarList,
  ControlsBar,
  formatPercent,
  KpiStrip,
  MarketingSkeleton,
  Panel,
  PeriodTabs,
  ratio,
} from '../marketing/marketing-ui';
import { ms, num } from './system-ui';

type Data = AiQualityResponse['data'];

const ALL_FLOWS = 'ALL';

const scoreFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
});
const grade = (value: number | null) => (value === null ? 'sem nota' : scoreFormat.format(value));
const reais = (value: number | null) => money(value === null ? null : value * 100);
const share = (part: number, total: number) => formatPercent(ratio(part, total));

const flowLabel = (flow: string) => {
  const name = messageFlowName(flow);
  return name.charAt(0).toUpperCase() + name.slice(1);
};

const GRADE_COLUMNS: readonly Column<AiQualityScore>[] = [
  {
    key: 'accuracy',
    label: 'Precisão',
    width: '14%',
    align: 'right',
    render: (row) => grade(row.accuracy),
  },
  {
    key: 'depth',
    label: 'Profundidade',
    width: '14%',
    align: 'right',
    render: (row) => grade(row.depth),
  },
  {
    key: 'clarity',
    label: 'Clareza',
    width: '14%',
    align: 'right',
    render: (row) => grade(row.clarity),
  },
  {
    key: 'judged',
    label: 'Com nota',
    width: '13%',
    align: 'right',
    render: (row) => num(row.judged),
  },
  {
    key: 'needsReview',
    label: 'Com ressalva',
    width: '15%',
    align: 'right',
    render: (row) => share(row.needsReview, row.reviewed),
  },
];

const FLOW_COLUMNS: readonly Column<AiQualityScore>[] = [
  {
    key: 'flow',
    label: 'Tipo de mensagem',
    width: '30%',
    render: (row) => flowLabel(String(row.flow)),
  },
  ...GRADE_COLUMNS,
];

const SCORE_WEEK_COLUMNS: readonly Column<AiQualityScore>[] = [
  { key: 'week', label: 'Semana de', width: '30%', render: (row) => shortDay(row.week) },
  ...GRADE_COLUMNS,
];

const WEEK_COLUMNS: readonly Column<AiQualityWeek>[] = [
  { key: 'week', label: 'Semana de', width: '20%', render: (row) => shortDay(row.week) },
  {
    key: 'replies',
    label: 'Respostas do chat',
    width: '16%',
    align: 'right',
    render: (row) => num(row.replies),
  },
  {
    key: 'fixed',
    label: 'Texto fixo',
    width: '14%',
    align: 'right',
    render: (row) => share(row.fixedReplies, row.replies),
  },
  {
    key: 'calls',
    label: 'Chamadas',
    width: '14%',
    align: 'right',
    render: (row) => num(row.calls),
  },
  {
    key: 'corrections',
    label: 'Correções',
    width: '16%',
    align: 'right',
    render: (row) => share(row.corrections, row.calls),
  },
  {
    key: 'cost',
    label: 'Custo por aluno',
    width: '20%',
    align: 'right',
    render: (row) => reais(ratio(row.costBrl, row.students)),
  },
];

const TASK_COLUMNS: readonly Column<AiQualityTask>[] = [
  { key: 'task', label: 'Tarefa', width: '34%', render: (row) => agentTaskLabel(row.taskId) },
  {
    key: 'calls',
    label: 'Chamadas',
    width: '11%',
    align: 'right',
    render: (row) => num(row.calls),
  },
  {
    key: 'failed',
    label: 'Falhas',
    width: '10%',
    align: 'right',
    render: (row) => num(row.failed),
  },
  {
    key: 'corrections',
    label: 'Correções',
    width: '11%',
    align: 'right',
    render: (row) => num(row.corrections),
  },
  {
    key: 'p50',
    label: 'Tempo típico',
    width: '12%',
    align: 'right',
    render: (row) => ms(row.p50Ms),
  },
  {
    key: 'p95',
    label: 'Tempo nos piores 5%',
    width: '12%',
    align: 'right',
    render: (row) => ms(row.p95Ms),
  },
  {
    key: 'cost',
    label: 'Custo',
    width: '10%',
    align: 'right',
    render: (row) => reais(row.costBrl),
  },
];

export function AiQualityDashboard() {
  const [days, setDays] = useState<MarketingPeriodDays>(30);
  const load = useCallback((signal?: AbortSignal) => getAiQuality(days, signal), [days]);
  const state = useControlCenterResource(load);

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
        title="Qualidade da IA"
        icon={Gauge}
        meta={meta}
        refreshing={state.loading}
        onRefresh={() => void state.refresh()}
      />
      <ControlsBar>
        <PeriodTabs value={days} onChange={setDays} />
      </ControlsBar>
      <Summary data={data} />
      <Scores scores={data.scores} />
      <Panel
        className="mt-4"
        title="Semana a semana"
        description="Quanto do chat saiu como texto fixo, quantas chamadas foram refeitas por correção e quanto custou cada aluno atendido."
      >
        <DataTable
          label="Indicadores por semana"
          columns={WEEK_COLUMNS}
          rows={data.weeks}
          rowKey={(row) => row.week}
          empty="Ainda não houve uso de IA neste período."
        />
      </Panel>
      <Panel
        className="mt-4"
        title="Textos fixos no chat"
        description="Vezes em que o aluno recebeu uma mensagem pronta no lugar de uma resposta escrita para ele."
      >
        <BarList
          valueLabel="respostas"
          emptyText="Nenhum texto fixo enviado neste período."
          rows={data.chat.fixed.map(({ kind, total }) => ({
            key: kind,
            label: FIXED_CHAT_REPLY_LABELS[kind],
            value: total,
          }))}
        />
      </Panel>
      <Panel
        className="mt-4"
        title="Tarefas"
        description="O tempo soma todas as chamadas de uma mesma execução do agente do chat."
      >
        <DataTable
          label="Tarefas da IA"
          columns={TASK_COLUMNS}
          rows={data.tasks}
          rowKey={(row) => row.taskId}
          empty="Ainda não houve uso de IA neste período."
          minWidth="min-w-[56rem]"
        />
      </Panel>
    </div>
  );
}

function Summary({ data }: { data: Data }) {
  const fixed = data.chat.fixed.reduce((total, row) => total + row.total, 0);
  const calls = data.tasks.reduce((total, row) => total + row.calls, 0);
  const corrections = data.tasks.reduce((total, row) => total + row.corrections, 0);
  return (
    <KpiStrip
      items={[
        {
          id: 'fixed',
          label: 'Texto fixo no chat',
          value: share(fixed, data.chat.replies),
          hint: `${num(fixed)} de ${num(data.chat.replies)} respostas`,
        },
        {
          id: 'corrections',
          label: 'Chamadas de correção',
          value: share(corrections, calls),
          hint: `${num(corrections)} de ${num(calls)} chamadas`,
        },
        {
          id: 'cost',
          label: 'Custo médio por aluno',
          value: reais(data.cost.averageBrl),
          hint: `Metade dos alunos custa até ${reais(data.cost.medianBrl)}; os 5% mais caros, acima de ${reais(data.cost.p95Brl)}`,
        },
        {
          id: 'total',
          label: 'Custo no período',
          value: reais(data.cost.totalBrl),
          hint: `${num(data.cost.students)} alunos atendidos`,
        },
      ]}
    />
  );
}

function Scores({ scores }: { scores: readonly AiQualityScore[] }) {
  const [flow, setFlow] = useState(ALL_FLOWS);
  const byFlow = scores.filter((row) => row.week === null);
  const byWeek = scores.filter(
    (row) => row.week !== null && row.flow === (flow === ALL_FLOWS ? null : flow),
  );
  return (
    <>
      <Panel
        className="mt-4"
        title="Notas por tipo de mensagem"
        description="Notas de 1 a 5 da auditoria automática das mensagens enviadas pelos agentes."
      >
        <DataTable
          label="Notas por tipo de mensagem"
          columns={FLOW_COLUMNS}
          rows={byFlow}
          rowKey={(row) => String(row.flow)}
          empty="Nenhuma mensagem auditada neste período."
        />
      </Panel>
      <Panel
        className="mt-4"
        title="Notas por semana"
        actions={
          <SelectInput<string>
            id="filtro-tipo-mensagem"
            ariaLabel="Filtrar por tipo de mensagem"
            className="w-44 sm:w-64"
            value={flow}
            onChange={setFlow}
            options={[
              { value: ALL_FLOWS, label: 'Todas as mensagens' },
              ...byFlow.map((row) => ({
                value: String(row.flow),
                label: flowLabel(String(row.flow)),
              })),
            ]}
          />
        }
      >
        <DataTable
          label="Notas por semana"
          columns={SCORE_WEEK_COLUMNS}
          rows={byWeek}
          rowKey={(row) => String(row.week)}
          empty="Nenhuma mensagem auditada neste período."
        />
      </Panel>
    </>
  );
}
