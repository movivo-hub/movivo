'use client';

import { Layers, Pause, Play, RotateCcw, Trash2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import type { FailedJob, SystemOps, SystemQueue } from '@movivo/shared';

import { Button } from '@/components/ui/button';
import {
  getSystemOps,
  removeFailedJob,
  retryAllFailed,
  retryFailedJob,
  setQueuePaused,
} from '@/lib/system-api';

import { StatusBadge } from '../control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import { DataTable, type Column } from '../finance/finance-ui';
import { FormDialog, SelectInput, useAction } from '../marketing/form-ui';
import { KpiStrip, MarketingSkeleton, Notice, Panel } from '../marketing/marketing-ui';
import { num, relativeTime } from './system-ui';

const DEAD_LETTER = 'dead-letter';

type Confirm =
  | { kind: 'remove'; job: FailedJob }
  | { kind: 'retry-all'; queue: SystemQueue }
  | { kind: 'pause'; queue: SystemQueue }
  | null;

export function QueuesDashboard({ canOperate = false }: { canOperate?: boolean }) {
  const load = useCallback((signal?: AbortSignal) => getSystemOps(signal), []);
  const state = useControlCenterResource(load);
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [queueFilter, setQueueFilter] = useState('ALL');
  const action = useAction();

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
  const data = state.data.data;

  const run = async (task: () => Promise<{ data: { message: string } }>) => {
    setMessage('');
    let text = '';
    const ok = await action.run(async () => {
      text = (await task()).data.message;
    });
    if (ok) {
      setMessage(text);
      setConfirm(null);
      void state.refresh();
    }
    return ok;
  };

  const failedJobs =
    queueFilter === 'ALL'
      ? data.failedJobs
      : data.failedJobs.filter((job) => job.queue === queueFilter);

  return (
    <div>
      <SectorHeader
        title="Filas & Jobs"
        icon={Layers}
        meta={state.data.meta}
        refreshing={state.loading}
        onRefresh={() => void state.refresh()}
      />
      {message ? <Notice tone="info" title={message} /> : null}
      {action.error && !confirm ? (
        <Notice tone="warning" title="Não foi possível concluir">
          {action.error}
        </Notice>
      ) : null}

      <Summary data={data} />

      <Panel
        className="mt-4"
        title="Filas"
        description="Cada fila guarda um tipo de trabalho. Falhas ficam guardadas até alguém reprocessar ou descartar. A fila de falhas definitivas é só um registro (cópia das falhas finais)."
      >
        <QueueTable
          queues={data.queues}
          canOperate={canOperate}
          onResume={(queue) => void run(() => setQueuePaused(queue.name, false))}
          onConfirm={setConfirm}
        />
      </Panel>

      <Panel
        className="mt-4"
        title="Jobs que falharam"
        description="As falhas mais recentes de cada fila. O motivo vem sem dados pessoais."
        actions={
          <SelectInput<string>
            id="filtro-fila"
            ariaLabel="Filtrar por fila"
            className="w-64"
            value={queueFilter}
            onChange={setQueueFilter}
            options={[
              { value: 'ALL', label: 'Todas as filas' },
              ...data.queues
                .filter((queue) => queue.failed > 0)
                .map((queue) => ({ value: queue.name, label: queue.label })),
            ]}
          />
        }
      >
        <FailedTable
          jobs={failedJobs}
          canOperate={canOperate}
          pending={action.pending}
          onRetry={(job) => void run(() => retryFailedJob(job.queue, job.id))}
          onRemove={(job) => setConfirm({ kind: 'remove', job })}
        />
      </Panel>

      <FormDialog
        open={confirm !== null}
        onOpenChange={(open) => (open ? null : setConfirm(null))}
        title={
          confirm?.kind === 'remove'
            ? 'Descartar job'
            : confirm?.kind === 'retry-all'
              ? 'Reprocessar todas as falhas'
              : 'Pausar fila'
        }
        description={
          confirm?.kind === 'remove'
            ? `O job "${confirm.job.name}" da fila ${confirm.job.queueLabel} some de vez e não será reprocessado.`
            : confirm?.kind === 'retry-all'
              ? `${num(confirm.queue.failed)} job(s) da fila ${confirm.queue.label} voltam para a fila agora.`
              : confirm?.kind === 'pause'
                ? `Nenhum job novo de ${confirm.queue.label} roda até retomar. Os que já estão rodando terminam.`
                : ''
        }
        submitLabel={
          confirm?.kind === 'remove'
            ? 'Descartar'
            : confirm?.kind === 'retry-all'
              ? 'Reprocessar'
              : 'Pausar'
        }
        destructive={confirm?.kind !== 'retry-all'}
        pending={action.pending}
        error={confirm ? action.error : ''}
        onSubmit={() => {
          if (!confirm) return;
          if (confirm.kind === 'remove')
            void run(() => removeFailedJob(confirm.job.queue, confirm.job.id));
          else if (confirm.kind === 'retry-all') void run(() => retryAllFailed(confirm.queue.name));
          else void run(() => setQueuePaused(confirm.queue.name, true));
        }}
      >
        {null}
      </FormDialog>
    </div>
  );
}

function Summary({ data }: { data: SystemOps }) {
  const working = data.queues.filter((queue) => queue.name !== DEAD_LETTER);
  const sum = (key: 'waiting' | 'active' | 'delayed' | 'failed') =>
    working.reduce((total, queue) => total + queue[key], 0);
  const paused = data.queues.filter((queue) => queue.paused).length;
  return (
    <KpiStrip
      label="Resumo das filas"
      items={[
        {
          id: 'waiting',
          label: 'Aguardando',
          value: num(sum('waiting')),
          hint: `${num(sum('delayed'))} agendados para depois`,
        },
        {
          id: 'active',
          label: 'Executando agora',
          value: num(sum('active')),
          hint: `${num(data.queues.length)} filas`,
        },
        {
          id: 'failed',
          label: 'Com falha',
          value: num(sum('failed')),
          hint: `${num(data.queues.filter((queue) => queue.failed > 0).length)} fila(s) com falha`,
        },
        {
          id: 'outbox',
          label: 'Eventos na fila de saída',
          value: num(data.outbox.pending),
          hint: paused
            ? `${num(paused)} fila(s) pausada(s)`
            : data.outbox.stuckDeliveries
              ? `${num(data.outbox.stuckDeliveries)} entrega(s) travada(s)`
              : 'Nada travado',
        },
      ]}
    />
  );
}

function QueueTable({
  queues,
  canOperate,
  onResume,
  onConfirm,
}: {
  queues: readonly SystemQueue[];
  canOperate: boolean;
  onResume: (queue: SystemQueue) => void;
  onConfirm: (confirm: Confirm) => void;
}) {
  const columns: Column<SystemQueue>[] = [
    {
      key: 'name',
      label: 'Fila',
      width: '28%',
      render: (queue) => (
        <>
          <span className="block truncate font-medium">{queue.label}</span>
          <span className="block truncate font-mono text-[11px] text-muted-foreground">
            {queue.name}
          </span>
        </>
      ),
    },
    {
      key: 'waiting',
      label: 'Aguardando',
      width: '10%',
      align: 'right',
      render: (queue) => num(queue.waiting),
    },
    {
      key: 'active',
      label: 'Rodando',
      width: '9%',
      align: 'right',
      render: (queue) => num(queue.active),
    },
    {
      key: 'delayed',
      label: 'Agendados',
      width: '10%',
      align: 'right',
      render: (queue) => num(queue.delayed),
    },
    {
      key: 'failed',
      label: 'Falhas',
      width: '8%',
      align: 'right',
      render: (queue) => (
        <span className={queue.failed ? 'font-semibold text-[#b4441f] dark:text-coral' : undefined}>
          {num(queue.failed)}
        </span>
      ),
    },
    {
      key: 'completed',
      label: 'Concluídos',
      width: '10%',
      align: 'right',
      render: (queue) => num(queue.completed),
    },
    {
      key: 'state',
      label: 'Situação',
      width: '11%',
      align: 'center',
      render: (queue) =>
        queue.name === DEAD_LETTER ? (
          <StatusBadge tone="quiet">Registro</StatusBadge>
        ) : queue.paused ? (
          <StatusBadge tone="attention">Pausada</StatusBadge>
        ) : queue.failed ? (
          <StatusBadge tone="neutral">Com falhas</StatusBadge>
        ) : (
          <StatusBadge tone="positive">Normal</StatusBadge>
        ),
    },
    {
      key: 'actions',
      label: 'Ações',
      width: '14%',
      align: 'center',
      render: (queue) =>
        canOperate && queue.name !== DEAD_LETTER ? (
          <div className="flex items-center justify-center gap-1">
            <Button
              type="button"
              variant="ghost"
              className="size-8 p-0"
              disabled={queue.failed === 0}
              aria-label={`Reprocessar as falhas de ${queue.label}`}
              title="Reprocessar todas as falhas"
              onClick={() => onConfirm({ kind: 'retry-all', queue })}
            >
              <RotateCcw aria-hidden="true" />
            </Button>
            {queue.paused ? (
              <Button
                type="button"
                variant="ghost"
                className="size-8 p-0"
                aria-label={`Retomar ${queue.label}`}
                title="Retomar fila"
                onClick={() => onResume(queue)}
              >
                <Play aria-hidden="true" />
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className="size-8 p-0"
                aria-label={`Pausar ${queue.label}`}
                title="Pausar fila"
                onClick={() => onConfirm({ kind: 'pause', queue })}
              >
                <Pause aria-hidden="true" />
              </Button>
            )}
          </div>
        ) : (
          '—'
        ),
    },
  ];
  return (
    <DataTable
      label="Filas"
      columns={columns}
      rows={queues}
      rowKey={(queue) => queue.name}
      empty="Nenhuma fila registrada."
      minWidth="min-w-[56rem]"
    />
  );
}

function FailedTable({
  jobs,
  canOperate,
  pending,
  onRetry,
  onRemove,
}: {
  jobs: readonly FailedJob[];
  canOperate: boolean;
  pending: boolean;
  onRetry: (job: FailedJob) => void;
  onRemove: (job: FailedJob) => void;
}) {
  const columns: Column<FailedJob>[] = [
    {
      key: 'job',
      label: 'Job',
      width: '24%',
      render: (job) => (
        <>
          <span className="block truncate font-medium">{job.queueLabel}</span>
          <span className="block truncate font-mono text-[11px] text-muted-foreground">
            {job.name} · #{job.id}
          </span>
        </>
      ),
    },
    {
      key: 'reason',
      label: 'Motivo',
      width: '42%',
      render: (job) => (
        <span className="line-clamp-2 font-mono text-[11px]" title={job.reason}>
          {job.reason}
        </span>
      ),
    },
    {
      key: 'attempts',
      label: 'Tentativas',
      width: '10%',
      align: 'right',
      render: (job) => num(job.attempts),
    },
    {
      key: 'when',
      label: 'Quando',
      width: '11%',
      render: (job) => <span className="text-xs">{relativeTime(job.failedAt)}</span>,
    },
    {
      key: 'actions',
      label: 'Ações',
      width: '13%',
      align: 'center',
      render: (job) =>
        canOperate ? (
          <div className="flex items-center justify-center gap-1">
            <Button
              type="button"
              variant="ghost"
              className="size-8 p-0"
              disabled={pending}
              aria-label={`Reprocessar job ${job.id} de ${job.queueLabel}`}
              title="Reprocessar"
              onClick={() => onRetry(job)}
            >
              <RotateCcw aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="size-8 p-0 text-[#b4441f] dark:text-coral"
              aria-label={`Descartar job ${job.id} de ${job.queueLabel}`}
              title="Descartar"
              onClick={() => onRemove(job)}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ) : (
          '—'
        ),
    },
  ];
  return (
    <DataTable
      label="Jobs que falharam"
      columns={columns}
      rows={jobs}
      rowKey={(job) => `${job.queue}-${job.id}`}
      empty="Nenhum job com falha. Tudo rodando."
      minWidth="min-w-[52rem]"
    />
  );
}
