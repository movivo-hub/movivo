'use client';

import { ExternalLink, GitBranch, Rocket, RotateCcw, Square } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import type { CicdResponse, WorkflowRun } from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { cancelWorkflow, dispatchDeploy, getCicd, rerunWorkflow } from '@/lib/system-api';

import { StatusBadge, type StatusTone } from '../control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import { DataTable, type Column } from '../finance/finance-ui';
import { FormDialog, SelectInput } from '../marketing/form-ui';
import { KpiStrip, MarketingSkeleton, Notice, Panel } from '../marketing/marketing-ui';
import { useStepUp } from './step-up';
import { relativeTime } from './system-ui';

function runState(run: WorkflowRun): { label: string; tone: StatusTone } {
  if (run.status !== 'completed') {
    return { label: run.status === 'queued' ? 'Na fila' : 'Rodando', tone: 'neutral' };
  }
  switch (run.conclusion) {
    case 'success':
      return { label: 'Sucesso', tone: 'positive' };
    case 'failure':
      return { label: 'Falhou', tone: 'attention' };
    case 'cancelled':
      return { label: 'Cancelado', tone: 'quiet' };
    case 'skipped':
      return { label: 'Pulado', tone: 'quiet' };
    default:
      return { label: run.conclusion ?? 'Concluído', tone: 'quiet' };
  }
}

function duration(run: WorkflowRun): string {
  if (!run.startedAt) return '—';
  const end = run.status === 'completed' ? new Date(run.updatedAt).getTime() : Date.now();
  const seconds = Math.max(0, Math.round((end - new Date(run.startedAt).getTime()) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

type Confirm =
  { kind: 'deploy' } | { kind: 'rerun' | 'rerun-failed' | 'cancel'; run: WorkflowRun } | null;

export function CicdDashboard() {
  const load = useCallback((signal?: AbortSignal) => getCicd(signal), []);
  const state = useControlCenterResource(load);
  const [workflow, setWorkflow] = useState('ALL');
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const stepUp = useStepUp();

  const data = state.data?.data ?? null;
  const runs = useMemo(
    () => (data?.runs ?? []).filter((run) => workflow === 'ALL' || run.workflow === workflow),
    [data, workflow],
  );

  if (!data || !state.data) {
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

  const execute = async () => {
    if (!confirm) return;
    setPending(true);
    setNotice(null);
    try {
      const result = await stepUp.guard(() =>
        confirm.kind === 'deploy'
          ? dispatchDeploy('main')
          : confirm.kind === 'cancel'
            ? cancelWorkflow(confirm.run.id)
            : rerunWorkflow(confirm.run.id, confirm.kind === 'rerun-failed'),
      );
      setNotice({ ok: true, text: result.data.message });
      setConfirm(null);
      window.setTimeout(() => void state.refresh(), 4000);
    } catch (error) {
      setNotice({
        ok: false,
        text: error instanceof Error ? error.message : 'Não foi possível concluir.',
      });
      setConfirm(null);
    } finally {
      setPending(false);
    }
  };

  const columns: Column<WorkflowRun>[] = [
    {
      key: 'workflow',
      label: 'Execução',
      width: '30%',
      render: (run) => (
        <>
          <span className="block truncate font-medium">{run.workflow}</span>
          <span className="block truncate text-xs text-muted-foreground" title={run.title}>
            {run.title || '—'}
          </span>
        </>
      ),
    },
    {
      key: 'commit',
      label: 'Commit',
      width: '17%',
      render: (run) => (
        <span className="block text-xs">
          <span className="font-mono">{run.sha.slice(0, 7)}</span>
          <span className="block truncate text-muted-foreground">
            <GitBranch aria-hidden="true" className="mr-1 inline size-3" />
            {run.branch ?? '—'}
          </span>
        </span>
      ),
    },
    {
      key: 'who',
      label: 'Origem',
      width: '14%',
      render: (run) => (
        <span className="block truncate text-xs">
          {run.actor ?? '—'}
          <span className="block text-muted-foreground">{run.event}</span>
        </span>
      ),
    },
    {
      key: 'when',
      label: 'Quando',
      width: '12%',
      render: (run) => (
        <span className="text-xs">
          {relativeTime(run.createdAt)}
          <span className="block text-muted-foreground">{duration(run)}</span>
        </span>
      ),
    },
    {
      key: 'state',
      label: 'Situação',
      width: '12%',
      align: 'center',
      render: (run) => {
        const value = runState(run);
        return <StatusBadge tone={value.tone}>{value.label}</StatusBadge>;
      },
    },
    {
      key: 'actions',
      label: 'Ações',
      width: '15%',
      align: 'center',
      render: (run) => (
        <div className="flex items-center justify-center gap-1">
          <Button asChild variant="ghost" className="size-8 p-0" title="Abrir no GitHub">
            <a
              href={run.url}
              target="_blank"
              rel="noreferrer noopener"
              aria-label={`Abrir execução ${run.id} no GitHub`}
            >
              <ExternalLink aria-hidden="true" />
            </a>
          </Button>
          {data.canDeploy && run.status === 'completed' ? (
            <Button
              type="button"
              variant="ghost"
              className="size-8 p-0"
              title={
                run.conclusion === 'failure' ? 'Rodar de novo só o que falhou' : 'Rodar de novo'
              }
              aria-label={`Rodar de novo ${run.workflow} ${run.sha.slice(0, 7)}`}
              onClick={() =>
                setConfirm({ kind: run.conclusion === 'failure' ? 'rerun-failed' : 'rerun', run })
              }
            >
              <RotateCcw aria-hidden="true" />
            </Button>
          ) : null}
          {data.canDeploy && run.status !== 'completed' ? (
            <Button
              type="button"
              variant="ghost"
              className="size-8 p-0 text-[#b4441f] dark:text-coral"
              title="Cancelar"
              aria-label={`Cancelar ${run.workflow} ${run.sha.slice(0, 7)}`}
              onClick={() => setConfirm({ kind: 'cancel', run })}
            >
              <Square aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div>
      <SectorHeader
        title="CI/CD & Versões"
        icon={Rocket}
        meta={state.data.meta}
        refreshing={state.loading}
        onRefresh={() => void state.refresh()}
      />
      {notice ? <Notice tone={notice.ok ? 'info' : 'warning'} title={notice.text} /> : null}
      {data.problem ? (
        <Notice
          tone={data.configured ? 'warning' : 'setup'}
          title={data.configured ? 'Não deu para ler o GitHub' : 'CI/CD ainda não está ligado'}
        >
          {data.problem}
        </Notice>
      ) : null}

      <Summary data={data} />

      <Panel
        className="mt-4"
        title="Execuções do GitHub Actions"
        description={
          data.repository
            ? `Repositório ${data.repository}. As 30 mais recentes.`
            : 'As execuções aparecem quando o GitHub estiver ligado.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SelectInput<string>
              id="filtro-workflow"
              ariaLabel="Filtrar por workflow"
              className="w-48"
              value={workflow}
              onChange={setWorkflow}
              options={[
                { value: 'ALL', label: 'Todos os workflows' },
                ...data.workflows.map((item) => ({ value: item.name, label: item.name })),
              ]}
            />
            {data.canDeploy && data.configured ? (
              <Button type="button" className="h-9" onClick={() => setConfirm({ kind: 'deploy' })}>
                <Rocket aria-hidden="true" /> Disparar deploy
              </Button>
            ) : null}
          </div>
        }
      >
        <DataTable
          label="Execuções"
          columns={columns}
          rows={runs}
          rowKey={(run) => String(run.id)}
          empty={
            data.configured
              ? 'Nenhuma execução encontrada.'
              : 'Ligue o GitHub para ver as execuções.'
          }
          minWidth="min-w-[56rem]"
        />
      </Panel>

      <FormDialog
        open={confirm !== null}
        onOpenChange={(open) => (open ? null : setConfirm(null))}
        title={
          confirm?.kind === 'deploy'
            ? 'Disparar deploy'
            : confirm?.kind === 'cancel'
              ? 'Cancelar execução'
              : 'Rodar de novo'
        }
        description={
          confirm?.kind === 'deploy'
            ? 'Gera as imagens a partir da main e publica em produção. Os alunos podem notar alguns segundos de instabilidade.'
            : confirm?.kind === 'cancel'
              ? `Para a execução de ${confirm.run.workflow} (${confirm.run.sha.slice(0, 7)}).`
              : confirm
                ? `${confirm.kind === 'rerun-failed' ? 'Só os jobs que falharam de' : 'Toda a execução de'} ${confirm.run.workflow} (${confirm.run.sha.slice(0, 7)}) roda de novo.`
                : ''
        }
        submitLabel={
          confirm?.kind === 'deploy'
            ? 'Disparar'
            : confirm?.kind === 'cancel'
              ? 'Cancelar execução'
              : 'Rodar de novo'
        }
        destructive={confirm?.kind === 'cancel' || confirm?.kind === 'deploy'}
        pending={pending}
        error=""
        onSubmit={() => void execute()}
      >
        {null}
      </FormDialog>
      {stepUp.dialog}
    </div>
  );
}

function Summary({ data }: { data: CicdResponse['data'] }) {
  const lastDeploy = data.runs.find(
    (run) => run.workflowFile === 'deploy.yml' && run.status === 'completed',
  );
  const lastCi = data.runs.find(
    (run) => run.workflowFile === 'ci.yml' && run.status === 'completed',
  );
  const running = data.runs.filter((run) => run.status !== 'completed').length;
  const inSync =
    lastDeploy?.conclusion === 'success' && data.runningRevision !== 'local'
      ? data.runningRevision.startsWith(lastDeploy.sha) ||
        lastDeploy.sha.startsWith(data.runningRevision)
      : null;
  return (
    <KpiStrip
      label="Resumo de CI/CD"
      items={[
        {
          id: 'running',
          label: 'Versão no ar',
          value: data.runningRevision === 'local' ? 'local' : data.runningRevision.slice(0, 7),
          hint:
            inSync === null
              ? 'Ambiente local, sem commit'
              : inSync
                ? 'Igual ao último deploy com sucesso'
                : 'Diferente do último deploy com sucesso',
        },
        {
          id: 'deploy',
          label: 'Último deploy',
          value: lastDeploy ? runState(lastDeploy).label : '—',
          hint: lastDeploy
            ? `${relativeTime(lastDeploy.createdAt)} · ${lastDeploy.sha.slice(0, 7)}`
            : 'Nenhum encontrado',
        },
        {
          id: 'ci',
          label: 'Último CI',
          value: lastCi ? runState(lastCi).label : '—',
          hint: lastCi
            ? `${relativeTime(lastCi.createdAt)} · ${lastCi.branch ?? ''}`
            : 'Nenhum encontrado',
        },
        {
          id: 'now',
          label: 'Rodando agora',
          value: String(running),
          hint: running ? 'Execuções em andamento' : 'Nada em andamento',
        },
      ]}
    />
  );
}
