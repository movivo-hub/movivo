'use client';

import { CONSENT_TYPE_LABELS, type PrivacyOverviewResponse } from '@movivo/shared';
import { LockKeyhole } from 'lucide-react';
import { useCallback } from 'react';

import { getPrivacyOverview } from '@/lib/system-api';

import { StatusBadge } from '../control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import { DataTable, type Column } from '../finance/finance-ui';
import {
  BarList,
  KpiStrip,
  MarketingSkeleton,
  Notice,
  Panel,
  PanelGrid,
} from '../marketing/marketing-ui';
import { actionLabel, entityLabel, num, relativeTime } from './system-ui';

type SensitiveEvent = PrivacyOverviewResponse['data']['sensitiveEvents'][number];
type Consent = PrivacyOverviewResponse['data']['consents'][number];

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

const RIGHTS = [
  'Consentimento de saúde é próprio e destacado (art. 11, I), nunca deduzido do aceite dos termos.',
  'Revogação marca a data e mantém o registro: ele é a prova de que o tratamento anterior foi lícito.',
  'Ciência do uso de IA não se revoga: é dever de informação, não consentimento.',
  'Eliminação é por anonimização do titular, mantendo a trilha; ainda sem botão no painel.',
  'Pedidos de titular ainda não têm fluxo próprio no sistema. Prazo legal de resposta: 15 dias.',
];

export function ComplianceDashboard() {
  const load = useCallback((signal?: AbortSignal) => getPrivacyOverview(signal), []);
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

  const data = state.data.data;
  const active = data.consents.reduce((sum, item) => sum + item.active, 0);
  const revoked = data.consents.reduce((sum, item) => sum + item.revoked, 0);
  const failing = data.controls.filter((control) => !control.ok);

  const consentColumns: Column<Consent>[] = [
    {
      key: 'type',
      label: 'Finalidade',
      width: '52%',
      render: (item) => (
        <span className="block truncate">{CONSENT_TYPE_LABELS[item.type] ?? item.type}</span>
      ),
    },
    {
      key: 'active',
      label: 'Ativos',
      width: '24%',
      align: 'right',
      render: (item) => <span className="tabular-nums">{num(item.active)}</span>,
    },
    {
      key: 'revoked',
      label: 'Revogados',
      width: '24%',
      align: 'right',
      render: (item) => <span className="tabular-nums">{num(item.revoked)}</span>,
    },
  ];

  const eventColumns: Column<SensitiveEvent>[] = [
    {
      key: 'when',
      label: 'Quando',
      width: '20%',
      render: (event) => (
        <time
          dateTime={event.createdAt}
          title={dateTime.format(new Date(event.createdAt))}
          className="text-xs"
        >
          {relativeTime(event.createdAt)}
        </time>
      ),
    },
    {
      key: 'action',
      label: 'Ação',
      width: '40%',
      render: (event) => (
        <>
          <span className="block truncate font-medium" title={event.action}>
            {actionLabel(event.action)}
          </span>
        </>
      ),
    },
    {
      key: 'actor',
      label: 'Quem',
      width: '24%',
      render: (event) => (
        <span className="block truncate">{event.actorName ?? 'Sistema ou conta removida'}</span>
      ),
    },
    {
      key: 'entity',
      label: 'Sobre',
      width: '16%',
      render: (event) => (
        <span className="block truncate text-xs" title={event.entityType}>
          {entityLabel(event.entityType)}
        </span>
      ),
    },
  ];

  return (
    <div>
      <SectorHeader
        title="Compliance & Privacidade"
        icon={LockKeyhole}
        meta={state.data.meta}
        refreshing={state.loading}
        onRefresh={() => void state.refresh()}
      />
      {failing.length ? (
        <Notice tone="warning" title={`${failing.length} controle(s) de proteção pedem atenção`}>
          {failing.map((control) => control.label).join(', ')}.
        </Notice>
      ) : null}

      <KpiStrip
        label="Resumo de privacidade"
        items={[
          {
            id: 'consents',
            label: 'Consentimentos ativos',
            value: num(active),
            hint: `${num(revoked)} revogado(s)`,
          },
          {
            id: 'health',
            label: 'Leituras de saúde (7 dias)',
            value: num(data.healthReads.last7d),
            hint: `${num(data.healthReads.last30d)} em 30 dias`,
          },
          {
            id: 'bulk',
            label: 'Listas abertas (7 dias)',
            value: num(data.bulkViews7d),
            hint: 'Acessos em massa a dados pessoais',
          },
          {
            id: 'subjects',
            label: 'Titulares',
            value: num(data.subjects.total),
            hint: `${num(data.subjects.anonymized)} anonimizado(s)`,
          },
        ]}
      />

      <PanelGrid>
        <Panel
          title="Controles de proteção"
          description="Verificados agora, a cada abertura da tela."
        >
          <ul className="divide-y divide-border">
            {data.controls.map((control) => (
              <li key={control.key} className="flex items-start justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block text-label font-medium">{control.label}</span>
                  <span className="block text-xs text-muted-foreground">{control.detail}</span>
                </span>
                <StatusBadge tone={control.ok ? 'positive' : 'attention'}>
                  {control.ok ? 'OK' : 'Atenção'}
                </StatusBadge>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel
          title="Consentimentos por finalidade"
          description="Prova com versão do texto, data e origem."
        >
          <DataTable
            label="Consentimentos"
            columns={consentColumns}
            rows={data.consents}
            rowKey={(item) => item.type}
            empty="Nenhum consentimento registrado."
            minWidth="min-w-[24rem]"
          />
        </Panel>
      </PanelGrid>

      <PanelGrid>
        <Panel title="Quem leu dados de saúde" description="Últimos 7 dias, por pessoa da equipe.">
          <BarList
            valueLabel="Leituras"
            emptyText="Ninguém leu dados de saúde nos últimos 7 dias."
            rows={data.healthReads.byActor.map((item) => ({
              key: item.name,
              label: item.name,
              value: item.total,
            }))}
          />
        </Panel>
        <Panel title="Direitos do titular (LGPD)" description="O que o sistema garante hoje.">
          <ul className="grid gap-2.5 text-xs text-muted-foreground">
            {RIGHTS.map((item) => (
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
        title="Eventos sensíveis recentes"
        description="Leituras de saúde, chaves, equipe, documentos e acessos."
      >
        <DataTable
          label="Eventos sensíveis"
          columns={eventColumns}
          rows={data.sensitiveEvents}
          rowKey={(event) => String(event.id)}
          empty="Nenhum evento sensível registrado."
          minWidth="min-w-[44rem]"
        />
      </Panel>
    </div>
  );
}
