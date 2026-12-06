'use client';

import { useCallback, useState } from 'react';
import {
  DEFAULT_MARKETING_PERIOD_DAYS,
  SUBSCRIPTION_PLANS,
  type CancellationContact,
  type MarketingPeriodDays,
} from '@movivo/shared';

import { getCancellations } from '@/lib/control-center-api';
import { cn } from '@/lib/utils';

import { ResourceState, useControlCenterResource } from '../control-center-ui';
import { TBODY_ROW, THEAD_ROW } from '../control-center-table';
import { StudentName } from '../finance/finance-ui';
import {
  BarList,
  FitTable,
  formatCount,
  formatPercent,
  Panel,
  PERIOD_LABEL,
  PeriodTabs,
} from './marketing-ui';

const CELL = 'px-3 py-2.5 align-top';
const DATE = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'America/Sao_Paulo',
});

function planLabel(plan: CancellationContact['plan']): string {
  return SUBSCRIPTION_PLANS.find((candidate) => candidate.id === plan)?.label ?? 'Sem plano';
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-background px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-h3 font-semibold tabular-nums text-foreground">{value}</dd>
      {hint ? <dd className="text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

export function CancellationsPanel({ canOpenStudent = false }: { canOpenStudent?: boolean }) {
  const [days, setDays] = useState<MarketingPeriodDays>(DEFAULT_MARKETING_PERIOD_DAYS);
  const resource = useControlCenterResource(
    useCallback((signal?: AbortSignal) => getCancellations(days, signal), [days]),
  );
  const tabs = <PeriodTabs value={days} onChange={setDays} />;
  const data = resource.data?.data;

  return (
    <div className="mt-4 grid gap-4">
      <Panel
        title="Por que as pessoas cancelam"
        description={`Motivo escolhido no cancelamento nos últimos ${PERIOD_LABEL[days]}. Responder é opcional para o aluno.`}
        source="movivo"
        actions={tabs}
      >
        {!data ? (
          <ResourceState
            loading={resource.loading}
            error={resource.error}
            forbidden={resource.forbidden}
            onRetry={() => void resource.refresh()}
          />
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
              <Stat label="Cancelamentos" value={formatCount(data.cancellations)} />
              <Stat
                label="Disseram o motivo"
                value={formatCount(data.answered)}
                hint={
                  data.cancellations
                    ? `${formatPercent(data.answered / data.cancellations)} dos cancelamentos`
                    : undefined
                }
              />
              <Stat label="Aceitam contato" value={formatCount(data.contactOk)} />
            </dl>
            <BarList
              valueLabel="Pessoas"
              emptyText="Ninguém respondeu o motivo no período."
              rows={data.reasons.map((row) => ({
                key: row.reason,
                label: row.label,
                value: row.count,
                secondary: formatPercent(row.count / data.answered),
              }))}
            />
          </div>
        )}
      </Panel>

      <Panel
        title="Lista de reconquista"
        description="Só aparece quem marcou que aceita ser chamado no WhatsApp com uma condição para voltar."
        source="movivo"
        bodyClassName="px-0 pb-0"
      >
        {!data ? (
          <div className="px-5 pb-5">
            <ResourceState
              loading={resource.loading}
              error={resource.error}
              forbidden={resource.forbidden}
              onRetry={() => void resource.refresh()}
            />
          </div>
        ) : data.contacts.length === 0 ? (
          <p className="px-5 py-10 text-center text-xs text-muted-foreground">
            Ninguém autorizou o contato nos últimos {PERIOD_LABEL[days]}.
          </p>
        ) : (
          <FitTable label="Tabela de reconquista">
            <table className="w-full min-w-[44rem] table-fixed text-sm lg:min-w-0">
              <colgroup>
                <col style={{ width: '22%' }} />
                <col style={{ width: '24%' }} />
                <col />
                <col style={{ width: '12%' }} />
                <col style={{ width: '13%' }} />
              </colgroup>
              <thead className="bg-secondary/40">
                <tr className={THEAD_ROW}>
                  {['Aluno', 'Motivo', 'O que contou', 'Plano', 'Cancelou em'].map((label) => (
                    <th
                      key={label}
                      scope="col"
                      className="px-3 py-2.5 text-left text-xs font-medium text-muted-foreground"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.contacts.map((row) => (
                  <tr key={row.userId} className={TBODY_ROW}>
                    <th scope="row" className={cn(CELL, 'text-left')}>
                      <StudentName userId={row.userId} name={row.name} linkable={canOpenStudent} />
                    </th>
                    <td className={CELL}>{row.label}</td>
                    <td
                      className={cn(CELL, 'whitespace-pre-line break-words text-muted-foreground')}
                    >
                      {row.details || 'Não detalhou.'}
                    </td>
                    <td className={CELL}>{planLabel(row.plan)}</td>
                    <td className={cn(CELL, 'tabular-nums')}>
                      {DATE.format(new Date(row.canceledAt))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </FitTable>
        )}
      </Panel>
    </div>
  );
}
