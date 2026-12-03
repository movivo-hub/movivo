'use client';

import { CalendarClock, Play, Terminal, Users, Wrench } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  ControlCenterScript,
  ControlCenterScriptHistoryItem,
  ControlCenterScriptRunState,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { getSystemScripts, runSystemScript } from '@/lib/control-center-api';

import { StatusBadge, type StatusTone } from '../control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import { DataTable, type Column } from '../finance/finance-ui';
import { CopyButton, FormDialog, useAction } from '../marketing/form-ui';
import {
  KpiStrip,
  MarketingSkeleton,
  Notice,
  Panel,
  PanelGrid,
  TabbedPanel,
} from '../marketing/marketing-ui';
import { CommandBuilderDialog } from './command-builder';
import { StudentPicker, type PickedStudent } from './student-picker';
import { relativeTime } from './system-ui';

const POLL_INTERVAL_MS = 3_000;

const RUN_STATE: Record<ControlCenterScriptRunState, { label: string; tone: StatusTone }> = {
  QUEUED: { label: 'Na fila', tone: 'neutral' },
  RUNNING: { label: 'Executando', tone: 'neutral' },
  COMPLETED: { label: 'Concluído', tone: 'positive' },
  FAILED: { label: 'Falhou', tone: 'attention' },
};

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

type Run = NonNullable<ControlCenterScript['lastRun']>;
type Tab = 'CRON' | 'ROUTINE' | 'TERMINAL' | 'HOST_TIMER';

function isInFlight(script: ControlCenterScript): boolean {
  const state = script.lastRun?.state;
  return state === 'QUEUED' || state === 'RUNNING';
}

function RunCell({ run, empty }: { run: Run | null | undefined; empty: string }) {
  if (!run) return <span className="text-xs text-muted-foreground">{empty}</span>;
  const { label, tone } = RUN_STATE[run.state];
  return (
    <span className="grid gap-1 text-xs">
      <span className="flex flex-wrap items-center gap-1.5">
        <StatusBadge tone={tone}>{label}</StatusBadge>
        {run.at ? (
          <time
            dateTime={run.at}
            title={dateTime.format(new Date(run.at))}
            className="text-muted-foreground"
          >
            {relativeTime(run.at)}
          </time>
        ) : null}
      </span>
      {run.summary ? (
        <span className="line-clamp-2 text-muted-foreground" title={run.summary}>
          {run.summary}
        </span>
      ) : null}
    </span>
  );
}

function ScriptCell({ script }: { script: ControlCenterScript }) {
  return (
    <>
      <span className="flex items-center gap-1.5">
        <span className="truncate font-medium">{script.name}</span>
        {script.targetable ? (
          <span
            title="Aceita alunos específicos na execução manual"
            className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground"
          >
            <Users aria-hidden="true" className="size-3" /> por aluno
          </span>
        ) : null}
      </span>
      <span className="line-clamp-2 text-xs text-muted-foreground" title={script.description}>
        {script.description}
      </span>
    </>
  );
}

export function ScriptsDashboard() {
  const load = useCallback((signal?: AbortSignal) => getSystemScripts(signal), []);
  const state = useControlCenterResource(load);
  const { refresh } = state;
  const [confirm, setConfirm] = useState<ControlCenterScript | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<'ALL' | 'SOME'>('ALL');
  const [picked, setPicked] = useState<PickedStudent[]>([]);
  const [building, setBuilding] = useState<ControlCenterScript | null>(null);
  const action = useAction();

  const scripts = useMemo(() => state.data?.data.scripts ?? [], [state.data]);
  const history = state.data?.data.history ?? [];
  const anyInFlight = scripts.some(isInFlight);

  useEffect(() => {
    if (!anyInFlight) return;
    const id = window.setInterval(() => void refresh(), POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [anyInFlight, refresh]);

  if (!state.data) {
    return state.loading && !state.error ? (
      <MarketingSkeleton />
    ) : (
      <ResourceState
        loading={state.loading}
        error={state.error}
        forbidden={state.forbidden}
        onRetry={() => void refresh()}
      />
    );
  }

  const byKind = (kind: Tab) => scripts.filter((script) => script.kind === kind);
  const crons = byKind('CRON');
  const routines = byKind('ROUTINE');
  const terminal = byKind('TERMINAL');
  const timers = byKind('HOST_TIMER');

  const run = async () => {
    if (!confirm) return;
    const targeted = confirm.targetable && mode === 'SOME';
    if (targeted && !picked.length) return action.setError('Escolha ao menos um aluno.');
    let message = '';
    const ok = await action.run(async () => {
      const ids = targeted ? picked.map((student) => student.id) : undefined;
      message = (await runSystemScript(confirm.id, ids)).data.message;
    });
    if (ok) {
      setNotice(message);
      setConfirm(null);
      void refresh();
    }
  };

  const runButton = (script: ControlCenterScript) =>
    script.runnable ? (
      <Button
        type="button"
        className="size-8 p-0"
        aria-label={`Executar ${script.name}`}
        title={isInFlight(script) ? 'Já está em execução' : 'Executar agora'}
        disabled={isInFlight(script)}
        onClick={() => {
          action.setError('');
          setMode('ALL');
          setPicked([]);
          setConfirm(script);
        }}
      >
        <Play aria-hidden="true" />
      </Button>
    ) : (
      <Button
        type="button"
        variant="outline"
        className="size-8 p-0"
        disabled
        aria-label={`Executar ${script.name}`}
        title={script.notRunnableReason ?? 'Não executável pelo painel.'}
      >
        <Play aria-hidden="true" />
      </Button>
    );

  const cronColumns: Column<ControlCenterScript>[] = [
    {
      key: 'script',
      label: 'Cron',
      width: '30%',
      render: (script) => <ScriptCell script={script} />,
    },
    {
      key: 'schedule',
      label: 'Agenda',
      width: '20%',
      render: (script) => (
        <span className="grid gap-1 text-xs">
          <span className="line-clamp-2">{script.schedule}</span>
          <span className="flex items-center gap-1 text-muted-foreground">
            <CalendarClock aria-hidden="true" className="size-3" />
            {script.nextRunAt
              ? `próxima varredura ${relativeTime(script.nextRunAt)}`
              : 'sem disparo registrado'}
          </span>
        </span>
      ),
    },
    {
      key: 'auto',
      label: 'Última automática',
      width: '20%',
      render: (script) => <RunCell run={script.lastAutoRun} empty="Sem execução recente" />,
    },
    {
      key: 'manual',
      label: 'Última manual',
      width: '20%',
      render: (script) => <RunCell run={script.lastRun} empty="Nenhuma" />,
    },
    { key: 'action', label: 'Executar', width: '10%', align: 'center', render: runButton },
  ];

  const routineColumns: Column<ControlCenterScript>[] = [
    {
      key: 'script',
      label: 'Rotina',
      width: '45%',
      render: (script) => <ScriptCell script={script} />,
    },
    {
      key: 'schedule',
      label: 'Quando roda',
      width: '25%',
      render: (script) => <span className="text-xs">{script.schedule ?? 'Sob demanda'}</span>,
    },
    {
      key: 'note',
      label: 'Observação',
      width: '20%',
      render: (script) => (
        <span className="text-xs text-muted-foreground">
          {script.notRunnableReason ?? 'Roda na hora, dentro da API.'}
        </span>
      ),
    },
    { key: 'action', label: 'Executar', width: '10%', align: 'center', render: runButton },
  ];

  const terminalColumns: Column<ControlCenterScript>[] = [
    {
      key: 'script',
      label: 'Script',
      width: '30%',
      render: (script) => <ScriptCell script={script} />,
    },
    {
      key: 'command',
      label: 'Comando',
      width: '40%',
      render: (script) => (
        <span className="flex items-center gap-1.5">
          <code
            className="min-w-0 flex-1 truncate rounded bg-secondary px-2 py-1 font-mono text-[11px]"
            title={script.command ?? ''}
          >
            {script.command}
          </code>
          {script.params?.length ? (
            <Button
              type="button"
              variant="outline"
              className="h-8 shrink-0 px-2 text-xs"
              aria-label={`Montar comando de ${script.name}`}
              onClick={() => setBuilding(script)}
            >
              <Wrench aria-hidden="true" /> Montar
            </Button>
          ) : script.command ? (
            <CopyButton text={script.command} />
          ) : null}
        </span>
      ),
    },
    {
      key: 'why',
      label: 'Por que só no terminal',
      width: '30%',
      render: (script) => (
        <span
          className="line-clamp-3 text-xs text-muted-foreground"
          title={script.notRunnableReason ?? ''}
        >
          {script.notRunnableReason}
        </span>
      ),
    },
  ];

  const timerColumns: Column<ControlCenterScript>[] = [
    {
      key: 'script',
      label: 'Agendamento',
      width: '35%',
      render: (script) => <ScriptCell script={script} />,
    },
    {
      key: 'schedule',
      label: 'Quando roda',
      width: '25%',
      render: (script) => <span className="text-xs">{script.schedule}</span>,
    },
    {
      key: 'command',
      label: 'Disparar agora (na VPS)',
      width: '40%',
      render: (script) => (
        <span className="flex items-center gap-1.5">
          <code
            className="min-w-0 flex-1 truncate rounded bg-secondary px-2 py-1 font-mono text-[11px]"
            title={script.command ?? ''}
          >
            {script.command}
          </code>
          {script.command ? <CopyButton text={script.command} /> : null}
        </span>
      ),
    },
  ];

  const upcoming = crons
    .filter((script) => script.nextRunAt)
    .sort((a, b) => (a.nextRunAt ?? '').localeCompare(b.nextRunAt ?? ''))[0];
  const failing = crons.filter(
    (script) => script.lastAutoRun?.state === 'FAILED' || script.lastRun?.state === 'FAILED',
  );
  const registered = crons.filter((script) => script.nextRunAt).length;

  return (
    <div>
      <SectorHeader
        title="Scripts"
        icon={Terminal}
        meta={state.data.meta}
        refreshing={state.loading}
        onRefresh={() => void refresh()}
      />
      {notice ? <Notice tone="info" title={notice} /> : null}
      {failing.length ? (
        <Notice tone="warning" title={`${failing.length} cron(s) com falha na última execução`}>
          {failing.map((script) => script.name).join(', ')}. Veja o motivo na tabela e em Filas
          &amp; Jobs.
        </Notice>
      ) : null}

      <KpiStrip
        label="Resumo dos scripts"
        items={[
          {
            id: 'crons',
            label: 'Crons agendados',
            value: String(crons.length),
            hint: `${registered} com disparo registrado na fila`,
          },
          {
            id: 'next',
            label: 'Próximo disparo',
            value: upcoming?.nextRunAt ? relativeTime(upcoming.nextRunAt) : '—',
            hint: upcoming ? upcoming.name : 'Nenhum registrado',
          },
          {
            id: 'manual',
            label: 'Execuções manuais',
            value: String(history.length),
            hint: history[0] ? `última ${relativeTime(history[0].at)}` : 'Nenhuma registrada',
          },
          {
            id: 'failing',
            label: 'Com falha',
            value: String(failing.length),
            hint: failing.length ? 'Veja os detalhes abaixo' : 'Tudo certo nas últimas execuções',
          },
        ]}
      />

      <TabbedPanel<Tab>
        className="mt-4"
        title="Catálogo"
        description="Executar um cron roda uma vez agora, sem mudar o horário padrão."
        tabs={[
          { id: 'CRON', label: `Crons (${crons.length})` },
          { id: 'ROUTINE', label: `Rotinas (${routines.length})` },
          { id: 'TERMINAL', label: `Terminal (${terminal.length})` },
          { id: 'HOST_TIMER', label: `VPS (${timers.length})` },
        ]}
        render={(tab) =>
          tab === 'CRON' ? (
            <DataTable
              label="Crons"
              columns={cronColumns}
              rows={crons}
              rowKey={(script) => script.id}
              empty="Nenhum cron."
              minWidth="min-w-[60rem]"
            />
          ) : tab === 'ROUTINE' ? (
            <DataTable
              label="Rotinas"
              columns={routineColumns}
              rows={routines}
              rowKey={(script) => script.id}
              empty="Nenhuma rotina."
              minWidth="min-w-[48rem]"
            />
          ) : tab === 'TERMINAL' ? (
            <DataTable
              label="Scripts de terminal"
              columns={terminalColumns}
              rows={terminal}
              rowKey={(script) => script.id}
              empty="Nenhum script."
              minWidth="min-w-[56rem]"
            />
          ) : (
            <DataTable
              label="Agendamentos da VPS"
              columns={timerColumns}
              rows={timers}
              rowKey={(script) => script.id}
              empty="Nenhum agendamento."
              minWidth="min-w-[52rem]"
            />
          )
        }
      />

      <PanelGrid>
        <Panel
          title="Execuções manuais recentes"
          description="Da trilha de auditoria: quem rodou o quê."
        >
          <HistoryList items={history} />
        </Panel>
        <Panel title="Como funciona" description="Regras de execução pelo painel.">
          <ul className="grid gap-2.5 text-xs text-muted-foreground">
            {[
              'Cron executado aqui vira um job extra na mesma fila, com retry e fila de falhas.',
              'O horário padrão não muda e quem já recebeu uma mensagem não recebe de novo.',
              'Só uma execução manual por cron de cada vez.',
              'Os marcados "por aluno" podem rodar só para alunos escolhidos; as regras de cada cron continuam valendo.',
              'Rotinas rodam na hora, dentro da API.',
              'Scripts de terminal pedem argumento, acesso à VPS ou são destrutivos: só pelo terminal.',
              'Toda execução fica na auditoria com o nome de quem acionou.',
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <span
                  aria-hidden="true"
                  className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[#0a7d52] dark:bg-verde-pulso"
                />
                {item}
              </li>
            ))}
          </ul>
        </Panel>
      </PanelGrid>

      <FormDialog
        open={confirm !== null}
        onOpenChange={(open) => (open ? null : setConfirm(null))}
        title={confirm ? `Executar "${confirm.name}" agora?` : ''}
        description={
          confirm
            ? (confirm.runEffect ?? '') +
              (confirm.kind === 'CRON' ? ' O agendamento padrão não é alterado.' : '')
            : undefined
        }
        submitLabel={
          confirm?.targetable && mode === 'SOME'
            ? `Executar para ${picked.length} aluno(s)`
            : 'Executar agora'
        }
        pending={action.pending}
        error={action.error}
        onSubmit={() => void run()}
      >
        {confirm?.targetable ? (
          <div className="grid gap-3">
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-xs font-semibold">Para quem</legend>
              {(
                [
                  [
                    'ALL',
                    'Toda a base elegível',
                    'Como no agendamento, para todos que cumprem as regras.',
                  ],
                  ['SOME', 'Alunos específicos', 'Só para os alunos escolhidos abaixo.'],
                ] as const
              ).map(([value, label, hint]) => (
                <label
                  key={value}
                  className="flex cursor-pointer items-start gap-2 rounded-xl border border-border p-3 has-checked:border-[#0a7d52] dark:has-checked:border-verde-pulso"
                >
                  <input
                    type="radio"
                    name="script-target"
                    className="mt-0.5 size-4 accent-[#0a7d52]"
                    checked={mode === value}
                    onChange={() => setMode(value)}
                  />
                  <span>
                    <span className="block text-label font-medium">{label}</span>
                    <span className="block text-xs text-muted-foreground">{hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {mode === 'SOME' ? <StudentPicker value={picked} onChange={setPicked} /> : null}
          </div>
        ) : null}
      </FormDialog>
      <CommandBuilderDialog
        script={building}
        actorId={state.data.data.actorId}
        onClose={() => setBuilding(null)}
      />
    </div>
  );
}

function HistoryList({ items }: { items: readonly ControlCenterScriptHistoryItem[] }) {
  if (!items.length) {
    return (
      <p className="py-6 text-center text-xs text-muted-foreground">
        Nenhuma execução manual registrada.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-border">
      {items.slice(0, 8).map((item) => (
        <li
          key={`${item.at}-${item.scriptId}`}
          className="flex items-center justify-between gap-3 py-2.5"
        >
          <span className="min-w-0">
            <span className="block truncate text-label font-medium">{item.scriptName}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {item.actorName ?? 'Conta removida'} ·{' '}
              {item.status === 'COMPLETED' ? 'rodou na hora' : 'enfileirado'}
              {item.targets ? ` · ${item.targets} aluno(s)` : ' · base toda'}
            </span>
          </span>
          <time
            dateTime={item.at}
            title={dateTime.format(new Date(item.at))}
            className="shrink-0 text-xs text-muted-foreground"
          >
            {relativeTime(item.at)}
          </time>
        </li>
      ))}
    </ul>
  );
}
