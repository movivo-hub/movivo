'use client';

import { AlertTriangle, Plus, Search, Smartphone } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import {
  INFLUENCER_STATUS_LABELS,
  SOCIAL_NETWORK_LABELS,
  type InfluencerStatus,
  type InfluencerSummary,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { getInfluencers } from '@/lib/marketing-api';
import { cn } from '@/lib/utils';

import { StatusBadge, TBODY_ROW, THEAD_ROW } from '../control-center-table';
import type { StatusTone } from '../control-center-table';
import {
  EmptyState,
  ResourceState,
  SectorHeader,
  useControlCenterResource,
} from '../control-center-ui';
import { INPUT_CLASS, SelectInput } from './form-ui';
import { InfluencerFormDialog } from './influencer-forms';
import { FitTable, formatCount, KpiStrip, MarketingSkeleton, Panel } from './marketing-ui';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });

export const STATUS_TONE: Record<InfluencerStatus, StatusTone> = {
  ACTIVE: 'positive',
  NEGOTIATING: 'neutral',
  PROSPECT: 'quiet',
  PAUSED: 'quiet',
  ENDED: 'quiet',
};

export function money(cents: number): string {
  return brl.format(cents / 100);
}

function mainProfile(influencer: InfluencerSummary): string | null {
  const profile = influencer.socialProfiles[0];
  if (!profile) return null;
  const followers = profile.followers ? ` · ${compact.format(profile.followers)} seguidores` : '';
  return `${SOCIAL_NETWORK_LABELS[profile.network]} ${profile.handle}${followers}`;
}

const COLUMNS = [
  { label: 'Influenciador', width: '20%' },
  { label: 'Situação', width: '11%' },
  { label: 'Cupons ativos', width: '12%' },
  { label: 'Contrato vigente', width: '17%' },
  { label: 'Cadastros pelo link', width: '10%' },
  { label: 'Pagantes', width: '8%' },
  { label: 'Receita trazida', width: '11%' },
  { label: 'Comissão a pagar', width: '11%' },
] as const;

const CELL = 'px-3 py-2.5 align-middle';
const NUM = 'text-right font-mono text-xs';

type StatusFilter = 'ALL' | InfluencerStatus;

export function InfluencersDashboard({ canWrite = false }: { canWrite?: boolean }) {
  const router = useRouter();
  const load = useCallback((signal?: AbortSignal) => getInfluencers(signal), []);
  const state = useControlCenterResource(load);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const [creating, setCreating] = useState(false);

  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    return (state.data?.data.influencers ?? []).filter(
      (item) =>
        (status === 'ALL' || item.status === status) &&
        (!text ||
          item.name.toLowerCase().includes(text) ||
          item.referralCode.includes(text) ||
          item.activeCoupons.some((code) => code.toLowerCase().includes(text)) ||
          item.socialProfiles.some((profile) => profile.handle.toLowerCase().includes(text))),
    );
  }, [state.data, query, status]);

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
        title="Influenciadores"
        icon={Smartphone}
        meta={meta}
        refreshing={state.loading}
        onRefresh={() => void state.refresh()}
      />

      <KpiStrip
        label="Resumo dos influenciadores"
        items={[
          {
            id: 'active',
            label: 'Influenciadores ativos',
            value: formatCount(data.totals.activeInfluencers),
            hint: `${formatCount(data.influencers.length)} cadastrados`,
          },
          {
            id: 'customers',
            label: 'Alunos pagantes trazidos',
            value: formatCount(data.totals.paidCustomers),
            hint: 'Por cupom ou link de afiliado',
          },
          {
            id: 'revenue',
            label: 'Receita trazida',
            value: money(data.totals.revenueCents),
            hint: 'Pagamentos que de fato entraram',
          },
          {
            id: 'balance',
            label: 'Comissão a pagar',
            value: money(data.totals.commissionBalanceCents),
            hint: `${money(data.totals.commissionEarnedCents)} gerados no total`,
          },
        ]}
      />

      <Panel
        className="mt-4"
        title="Todos os influenciadores"
        description="Clique em um nome para ver cupons, contratos, comissões e e-mails."
        actions={
          canWrite ? (
            <Button type="button" className="h-9" onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" /> Novo influenciador
            </Button>
          ) : undefined
        }
      >
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_14rem]">
          <label className="relative">
            <span className="sr-only">Buscar</span>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              className={cn(INPUT_CLASS, 'pl-9')}
              placeholder="Buscar por nome, @perfil, código ou cupom"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <SelectInput<StatusFilter>
            id="filtro-situacao"
            ariaLabel="Situação do influenciador"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'ALL', label: 'Todas as situações' },
              ...(
                Object.entries(INFLUENCER_STATUS_LABELS) as Array<[InfluencerStatus, string]>
              ).map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>

        {data.influencers.length === 0 ? (
          <EmptyState
            title="Nenhum influenciador cadastrado"
            description="Cadastre o primeiro parceiro para gerar o link de afiliado, criar cupons e acompanhar as vendas."
          />
        ) : filtered.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">
            Nenhum influenciador com esse filtro.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border">
            <FitTable label="Influenciadores, área rolável">
              <table className="w-full min-w-[54rem] table-fixed text-sm lg:min-w-0">
                <colgroup>
                  {COLUMNS.map((column) => (
                    <col key={column.label} style={{ width: column.width }} />
                  ))}
                </colgroup>
                <thead className="bg-secondary/40">
                  <tr className={THEAD_ROW}>
                    {COLUMNS.map((column) => (
                      <th
                        key={column.label}
                        scope="col"
                        className="px-3 py-2.5 text-center text-xs font-medium text-muted-foreground"
                      >
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item) => (
                    <tr key={item.id} className={TBODY_ROW}>
                      <th scope="row" className={cn(CELL, 'text-left')}>
                        <Link
                          href={`/dashboard/influenciadores/${item.id}`}
                          className="block truncate font-semibold hover:underline focus-visible:underline"
                        >
                          {item.name}
                        </Link>
                        <span className="block truncate text-xs font-normal text-muted-foreground">
                          {mainProfile(item) ?? `link: ?ref=${item.referralCode}`}
                        </span>
                      </th>
                      <td className={cn(CELL, 'text-center')}>
                        <StatusBadge tone={STATUS_TONE[item.status]}>
                          {INFLUENCER_STATUS_LABELS[item.status]}
                        </StatusBadge>
                      </td>
                      <td className={cn(CELL, 'truncate text-center font-mono text-xs')}>
                        {item.activeCoupons.length ? item.activeCoupons.join(', ') : '—'}
                      </td>
                      <td className={cn(CELL, 'text-xs')}>
                        {item.currentContract ? (
                          <>
                            {item.currentContract.title}
                            {item.lateDeliverables > 0 ? (
                              <span className="mt-0.5 flex items-center gap-1 text-[#b4441f] dark:text-coral">
                                <AlertTriangle aria-hidden="true" className="size-3" />
                                {item.lateDeliverables} entrega(s) atrasada(s)
                              </span>
                            ) : null}
                          </>
                        ) : (
                          <span className="text-muted-foreground">sem contrato vigente</span>
                        )}
                      </td>
                      <td className={cn(CELL, NUM)}>{formatCount(item.metrics.linkSignups)}</td>
                      <td className={cn(CELL, NUM)}>{formatCount(item.metrics.paidCustomers)}</td>
                      <td className={cn(CELL, NUM)}>{money(item.metrics.revenueCents)}</td>
                      <td className={cn(CELL, NUM)}>
                        {money(item.metrics.commissionBalanceCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </FitTable>
          </div>
        )}
      </Panel>

      <InfluencerFormDialog
        open={creating}
        onOpenChange={setCreating}
        onSaved={(response) =>
          router.push(`/dashboard/influenciadores/${response.data.influencer.id}`)
        }
      />
    </div>
  );
}
