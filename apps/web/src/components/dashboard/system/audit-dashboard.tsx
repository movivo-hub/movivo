'use client';

import type { AuditSearchQuery, AuditSearchResponse } from '@movivo/shared';
import { ScrollText, Search, ShieldCheck, ShieldAlert } from 'lucide-react';
import { useCallback, useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { getAuditEvents } from '@/lib/control-center-api';
import { getAuditOverview } from '@/lib/system-api';

import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import { DataTable, type Column } from '../finance/finance-ui';
import { FormField, INPUT_CLASS, SelectInput } from '../marketing/form-ui';
import {
  BarList,
  KpiStrip,
  MarketingSkeleton,
  Notice,
  Panel,
  PanelGrid,
  TrendArea,
} from '../marketing/marketing-ui';
import { actionLabel, entityLabel, num } from './system-ui';

type AuditSearchEvent = AuditSearchResponse['data']['events'][number];

const INITIAL: AuditSearchQuery = { page: 1, pageSize: 25 };

const shortId = (value: string) => `${value.slice(0, 8)}…`;

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: 'America/Sao_Paulo',
});

export function AuditDashboard() {
  const loadOverview = useCallback((signal?: AbortSignal) => getAuditOverview(signal), []);
  const overview = useControlCenterResource(loadOverview);
  const [form, setForm] = useState<AuditSearchQuery>(INITIAL);
  const [applied, setApplied] = useState<AuditSearchQuery>(INITIAL);
  const loadEvents = useCallback(
    (signal?: AbortSignal) => getAuditEvents(applied, signal),
    [applied],
  );
  const search = useControlCenterResource(loadEvents);

  if (!overview.data) {
    return overview.loading && !overview.error ? (
      <MarketingSkeleton />
    ) : (
      <ResourceState
        loading={overview.loading}
        error={overview.error}
        forbidden={overview.forbidden}
        onRetry={() => void overview.refresh()}
      />
    );
  }

  const data = overview.data.data;
  const { integrity } = data;
  const tampered = integrity.invalidHash + integrity.orphans;

  const apply = (event: FormEvent) => {
    event.preventDefault();
    setApplied({ ...form, page: 1 });
  };
  const move = (page: number) => {
    const next = { ...applied, page };
    setForm(next);
    setApplied(next);
  };

  const columns: Column<AuditSearchEvent>[] = [
    {
      key: 'when',
      label: 'Quando',
      width: '18%',
      render: (event) => (
        <span className="text-xs whitespace-nowrap">
          {dateTime.format(new Date(event.createdAt))}
        </span>
      ),
    },
    {
      key: 'actor',
      label: 'Quem',
      width: '20%',
      render: (event) => (
        <>
          <span className="block truncate">{event.actorName ?? 'Sistema ou conta removida'}</span>
          <span className="block font-mono text-[11px] text-muted-foreground">
            {shortId(event.actorId)}
          </span>
        </>
      ),
    },
    {
      key: 'action',
      label: 'Ação',
      width: '28%',
      render: (event) => (
        <>
          <span className="block truncate font-medium" title={event.action}>
            {actionLabel(event.action)}
          </span>
        </>
      ),
    },
    {
      key: 'entity',
      label: 'Sobre',
      width: '20%',
      render: (event) => (
        <>
          <span className="block truncate text-xs" title={event.entityType}>
            {entityLabel(event.entityType)}
          </span>
          <span className="block font-mono text-[11px] text-muted-foreground">
            {shortId(event.entityId)}
          </span>
        </>
      ),
    },
    {
      key: 'subject',
      label: 'Titular',
      width: '14%',
      render: (event) => <span className="font-mono text-[11px]">{shortId(event.subjectId)}</span>,
    },
  ];

  const result = search.data?.data;
  const pagination = result?.pagination;

  return (
    <div>
      <SectorHeader
        title="Auditoria"
        icon={ScrollText}
        meta={overview.data.meta}
        refreshing={overview.loading || search.loading}
        onRefresh={() => {
          void overview.refresh();
          void search.refresh();
        }}
      />
      {tampered ? (
        <Notice tone="warning" title="A verificação da trilha encontrou inconsistências">
          {integrity.invalidHash} registro(s) com hash que não bate com o conteúdo e{' '}
          {integrity.orphans} apontando para um registro que não existe mais. Trate como incidente
          de segurança.
        </Notice>
      ) : null}

      <KpiStrip
        label="Resumo da auditoria"
        items={[
          {
            id: 'day',
            label: 'Eventos em 24 h',
            value: num(data.last24h),
            hint: `${num(data.total)} no total`,
          },
          {
            id: 'week',
            label: 'Eventos em 7 dias',
            value: num(data.last7d),
            hint: 'Leituras e alterações',
          },
          {
            id: 'actors',
            label: 'Quem agiu (7 dias)',
            value: num(data.actors7d),
            hint: 'Contas distintas',
          },
          {
            id: 'auth',
            label: 'Falhas de acesso (24 h)',
            value: num(data.authFailures24h),
            hint: 'Senha ou código errados',
          },
        ]}
      />

      <PanelGrid>
        <Panel title="Eventos por dia" description="Últimos 14 dias, no horário de Brasília.">
          <TrendArea
            points={data.daily.map((point) => ({ date: point.day, value: point.total }))}
            unit="eventos"
            height={200}
          />
        </Panel>
        <Panel title="Ações mais comuns" description="Últimos 7 dias.">
          <BarList
            valueLabel="Eventos"
            rows={data.topActions.map((item) => ({
              key: item.action,
              label: actionLabel(item.action),
              title: item.action,
              value: item.total,
            }))}
          />
        </Panel>
      </PanelGrid>

      <PanelGrid>
        <Panel
          title="Integridade da trilha"
          description={`Recalculada agora nos ${num(integrity.checked)} registros mais recentes.`}
        >
          <div className="flex items-center gap-3 rounded-xl border border-border p-3">
            {tampered ? (
              <ShieldAlert
                aria-hidden="true"
                className="size-5 shrink-0 text-[#b4441f] dark:text-coral"
              />
            ) : (
              <ShieldCheck
                aria-hidden="true"
                className="size-5 shrink-0 text-[#0a7d52] dark:text-verde-pulso"
              />
            )}
            <span className="text-label font-medium">
              {tampered ? 'Inconsistência encontrada' : 'Nenhum registro alterado ou apagado'}
            </span>
          </div>
          <dl className="mt-3 grid grid-cols-3 divide-x divide-border rounded-xl border border-border text-center">
            {[
              { label: 'Hash inválido', value: integrity.invalidHash },
              { label: 'Elo apagado', value: integrity.orphans },
              { label: 'Gravações simultâneas', value: integrity.forks },
            ].map((item) => (
              <div key={item.label} className="grid gap-0.5 p-3">
                <dt className="text-xs text-muted-foreground">{item.label}</dt>
                <dd className="text-h3 font-semibold tabular-nums">{num(item.value)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">
            Gravações simultâneas são dois registros ligados ao mesmo anterior: não indicam perda de
            dado.
          </p>
        </Panel>
        <Panel title="Como a trilha é protegida" description="Garantias aplicadas pelo banco.">
          <ul className="grid gap-2.5 text-xs text-muted-foreground">
            {[
              'Cada registro guarda o hash do anterior (SHA-256), formando uma cadeia.',
              'O banco recusa qualquer alteração ou exclusão de registro.',
              'A tela mostra só quem, o quê e quando; o detalhe fica no servidor.',
              'Consultar a auditoria também fica registrado.',
              'Identificadores aparecem abreviados.',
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

      <Panel
        className="mt-4"
        title="Busca na trilha"
        description={
          pagination
            ? `${num(pagination.total)} evento(s) encontrado(s).`
            : 'Filtre por pessoa, ação e período.'
        }
      >
        <form
          className="mb-4 grid gap-x-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem_10rem_auto]"
          onSubmit={apply}
        >
          <FormField label="Pessoa">
            {(id) => (
              <SelectInput<string>
                id={id}
                value={form.actorId ?? ''}
                onChange={(value) =>
                  setForm((current) => ({ ...current, actorId: value || undefined }))
                }
                options={[
                  { value: '', label: 'Todas' },
                  ...(result?.actors ?? []).map((actor) => ({
                    value: actor.id,
                    label: actor.name ?? shortId(actor.id),
                  })),
                ]}
              />
            )}
          </FormField>
          <FormField label="Ação">
            {(id) => (
              <SelectInput<string>
                id={id}
                value={form.action ?? ''}
                onChange={(value) =>
                  setForm((current) => ({ ...current, action: value || undefined }))
                }
                options={[
                  { value: '', label: 'Todas' },
                  ...(result?.actions ?? []).map((action) => ({
                    value: action,
                    label: actionLabel(action),
                  })),
                ]}
              />
            )}
          </FormField>
          <FormField label="De">
            {(id) => (
              <input
                id={id}
                type="date"
                className={INPUT_CLASS}
                value={form.from ?? ''}
                onChange={(event) =>
                  setForm((current) => ({ ...current, from: event.target.value || undefined }))
                }
              />
            )}
          </FormField>
          <FormField label="Até">
            {(id) => (
              <input
                id={id}
                type="date"
                className={INPUT_CLASS}
                value={form.to ?? ''}
                onChange={(event) =>
                  setForm((current) => ({ ...current, to: event.target.value || undefined }))
                }
              />
            )}
          </FormField>
          <div className="row-span-3 grid grid-rows-subgrid gap-y-1.5">
            <span aria-hidden="true" />
            <Button className="h-11" type="submit">
              <Search aria-hidden="true" /> Buscar
            </Button>
          </div>
        </form>

        {result ? (
          <DataTable
            label="Eventos de auditoria"
            columns={columns}
            rows={result.events}
            rowKey={(event) => String(event.id)}
            empty="Nenhum evento para os filtros escolhidos."
            minWidth="min-w-[52rem]"
          />
        ) : (
          <ResourceState
            loading={search.loading}
            error={search.error}
            forbidden={search.forbidden}
            onRetry={() => void search.refresh()}
          />
        )}

        {pagination ? (
          <nav
            className="mt-4 flex items-center justify-between gap-3"
            aria-label="Paginação da auditoria"
          >
            <Button
              variant="outline"
              className="h-9"
              disabled={pagination.page <= 1}
              onClick={() => move(pagination.page - 1)}
            >
              Anterior
            </Button>
            <p className="text-xs text-muted-foreground">
              Página {pagination.page} de {Math.max(pagination.totalPages, 1)}
            </p>
            <Button
              variant="outline"
              className="h-9"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => move(pagination.page + 1)}
            >
              Próxima
            </Button>
          </nav>
        ) : null}
      </Panel>
    </div>
  );
}
