'use client';

import { Pencil, Plus, Search, TicketPercent, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { COUPON_APPLIES_TO_LABELS, SUBSCRIPTION_PLANS, type CouponListItem } from '@movivo/shared';

import { Button } from '@/components/ui/button';
import {
  createBrandCoupon,
  deleteCoupon,
  getCoupons,
  setCouponActive,
  updateBrandCoupon,
} from '@/lib/marketing-api';
import { cn } from '@/lib/utils';

import { StatusBadge, TBODY_ROW, THEAD_ROW } from '../control-center-table';
import {
  EmptyState,
  ResourceState,
  SectorHeader,
  useControlCenterResource,
} from '../control-center-ui';
import { CopyButton, FormDialog, INPUT_CLASS, SelectInput, useAction } from './form-ui';
import { CouponFormDialog } from './influencer-forms';
import { money } from './influencers-dashboard';
import {
  FitTable,
  formatCount,
  formatDecimal,
  KpiStrip,
  MarketingSkeleton,
  Panel,
} from './marketing-ui';

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' });

function day(value: string | null): string {
  return value ? dateFormat.format(new Date(`${value}T12:00:00Z`)) : '';
}

function discountText(coupon: CouponListItem): string {
  return coupon.discountType === 'PERCENT'
    ? `${formatDecimal(coupon.discountValue)}%`
    : money(coupon.discountValue);
}

function validity(coupon: CouponListItem): string {
  if (!coupon.startsOn && !coupon.endsOn) return 'Sem prazo';
  if (coupon.startsOn && coupon.endsOn) return `${day(coupon.startsOn)} a ${day(coupon.endsOn)}`;
  return coupon.endsOn ? `Até ${day(coupon.endsOn)}` : `A partir de ${day(coupon.startsOn)}`;
}

function plansText(coupon: CouponListItem): string {
  if (!coupon.plans) return 'Todos';
  return coupon.plans
    .map((id) => SUBSCRIPTION_PLANS.find((plan) => plan.id === id)?.label ?? id)
    .join(', ');
}

const COLUMNS = [
  { key: 'code', label: 'Cupom', width: '11%' },
  { key: 'owner', label: 'De quem é', width: '12%' },
  { key: 'discount', label: 'Desconto', width: '7%' },
  { key: 'rules', label: 'Regras', width: '14%' },
  { key: 'validity', label: 'Validade', width: '9%' },
  { key: 'uses', label: 'Usos', width: '6%' },
  { key: 'revenue', label: 'Receita', width: '10%' },
  { key: 'status', label: 'Situação', width: '15%' },
  { key: 'actions', label: '', width: '16%' },
] as const;

const CELL = 'px-3 py-2.5 align-middle';

type OwnerFilter = 'ALL' | 'BRAND' | 'INFLUENCER';
type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

export function CouponsDashboard({ canWrite = false }: { canWrite?: boolean }) {
  const load = useCallback((signal?: AbortSignal) => getCoupons(signal), []);
  const state = useControlCenterResource(load);
  const [query, setQuery] = useState('');
  const [owner, setOwner] = useState<OwnerFilter>('ALL');
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const [editing, setEditing] = useState<CouponListItem | 'new' | null>(null);
  const [deleting, setDeleting] = useState<CouponListItem | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState('');
  const removal = useAction();

  const toggle = async (coupon: CouponListItem) => {
    setToggling(coupon.id);
    setToggleError('');
    try {
      state.setData(await setCouponActive(coupon.id, !coupon.active));
    } catch (caught) {
      setToggleError(
        caught instanceof Error ? caught.message : 'Não foi possível mudar a situação do cupom.',
      );
    } finally {
      setToggling(null);
    }
  };

  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    return (state.data?.data.coupons ?? []).filter(
      (coupon) =>
        (owner === 'ALL' ||
          (owner === 'BRAND' ? coupon.influencerId === null : coupon.influencerId !== null)) &&
        (status === 'ALL' || (status === 'ACTIVE' ? coupon.active : !coupon.active)) &&
        (!text ||
          coupon.code.toLowerCase().includes(text) ||
          (coupon.label ?? '').toLowerCase().includes(text) ||
          (coupon.influencerName ?? '').toLowerCase().includes(text)),
    );
  }, [state.data, query, owner, status]);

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
  const site = data.siteUrl.replace(/\/+$/, '');

  return (
    <div>
      <SectorHeader
        title="Cupons de desconto"
        icon={TicketPercent}
        meta={meta}
        refreshing={state.loading}
        onRefresh={() => void state.refresh()}
      />

      <KpiStrip
        label="Resumo dos cupons"
        items={[
          {
            id: 'active',
            label: 'Cupons ativos',
            value: formatCount(data.totals.active),
            hint: `${formatCount(data.coupons.length)} criados`,
          },
          {
            id: 'redemptions',
            label: 'Usos no pagamento',
            value: formatCount(data.totals.redemptions),
          },
          {
            id: 'revenue',
            label: 'Receita de quem usou cupom',
            value: money(data.totals.revenueCents),
            hint: 'Pagamentos que de fato entraram',
          },
          {
            id: 'discount',
            label: 'Desconto concedido',
            value: money(data.totals.discountGivenCents),
          },
        ]}
      />

      <Panel
        className="mt-4"
        title="Todos os cupons"
        description="Cupons da marca, para campanhas e promoções, e cupons de influenciadores. Para divulgar, use o link com o cupom já aplicado."
        actions={
          canWrite ? (
            <Button type="button" className="h-9" onClick={() => setEditing('new')}>
              <Plus aria-hidden="true" /> Novo cupom
            </Button>
          ) : undefined
        }
      >
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_13rem_13rem]">
          <label className="relative">
            <span className="sr-only">Buscar</span>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              className={cn(INPUT_CLASS, 'pl-9')}
              placeholder="Buscar por código, nome ou influenciador"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <SelectInput<OwnerFilter>
            id="filtro-dono"
            ariaLabel="Dono do cupom"
            value={owner}
            onChange={setOwner}
            options={[
              { value: 'ALL', label: 'Marca e influenciadores' },
              { value: 'BRAND', label: 'Só da marca' },
              { value: 'INFLUENCER', label: 'Só de influenciadores' },
            ]}
          />
          <SelectInput<StatusFilter>
            id="filtro-situacao-cupom"
            ariaLabel="Situação do cupom"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'ALL', label: 'Todas as situações' },
              { value: 'ACTIVE', label: 'Ativos' },
              { value: 'INACTIVE', label: 'Desativados' },
            ]}
          />
        </div>

        {toggleError ? (
          <p
            role="alert"
            className="mb-3 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {toggleError}
          </p>
        ) : null}
        {data.coupons.length === 0 ? (
          <EmptyState
            title="Nenhum cupom criado"
            description="Crie o primeiro cupom para uma campanha da marca ou para um influenciador."
          />
        ) : filtered.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">
            Nenhum cupom com esse filtro.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border">
            <FitTable label="Cupons, área rolável">
              <table className="w-full min-w-[54rem] table-fixed text-sm lg:min-w-0">
                <colgroup>
                  {COLUMNS.map((column) => (
                    <col key={column.key} style={{ width: column.width }} />
                  ))}
                </colgroup>
                <thead className="bg-secondary/40">
                  <tr className={THEAD_ROW}>
                    {COLUMNS.map((column) => (
                      <th
                        key={column.key}
                        scope="col"
                        className="px-3 py-2.5 text-center text-xs font-medium text-muted-foreground"
                      >
                        {column.label || <span className="sr-only">Ações</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((coupon) => (
                    <tr key={coupon.id} className={TBODY_ROW}>
                      <th scope="row" className={cn(CELL, 'text-left')}>
                        <span className="block truncate font-mono font-semibold">
                          {coupon.code}
                        </span>
                        {coupon.label ? (
                          <span className="block truncate text-xs font-normal text-muted-foreground">
                            {coupon.label}
                          </span>
                        ) : null}
                      </th>
                      <td className={cn(CELL, 'text-xs')}>
                        {coupon.influencerId && coupon.influencerArchived ? (
                          <>
                            <span className="block truncate text-muted-foreground">
                              {coupon.influencerName}
                            </span>
                            <span className="block text-[11px] font-medium text-[#b4441f] dark:text-coral">
                              Influenciador excluído
                            </span>
                          </>
                        ) : coupon.influencerId ? (
                          <Link
                            href={`/dashboard/influenciadores/${coupon.influencerId}`}
                            className="block truncate underline-offset-2 hover:underline"
                          >
                            {coupon.influencerName}
                          </Link>
                        ) : (
                          'Movivo'
                        )}
                      </td>
                      <td className={cn(CELL, 'text-center font-mono text-xs')}>
                        {discountText(coupon)}
                      </td>
                      <td className={cn(CELL, 'text-xs')}>
                        <span className="block">{COUPON_APPLIES_TO_LABELS[coupon.appliesTo]}</span>
                        <span className="block text-muted-foreground">
                          {coupon.plans ? `Planos: ${plansText(coupon)}` : 'Todos os planos'}
                        </span>
                      </td>
                      <td className={cn(CELL, 'text-center text-xs')}>{validity(coupon)}</td>
                      <td className={cn(CELL, 'text-center font-mono text-xs')}>
                        {formatCount(coupon.redemptions)}
                        {coupon.maxRedemptions ? ` / ${formatCount(coupon.maxRedemptions)}` : ''}
                      </td>
                      <td className={cn(CELL, 'text-right font-mono text-xs')}>
                        {money(coupon.revenueCents)}
                      </td>
                      <td className={cn(CELL, 'text-center')}>
                        {canWrite ? (
                          <CouponSwitch
                            code={coupon.code}
                            active={coupon.active}
                            locked={coupon.influencerArchived}
                            pending={toggling === coupon.id}
                            onToggle={() => void toggle(coupon)}
                          />
                        ) : (
                          <StatusBadge tone={coupon.active ? 'positive' : 'quiet'}>
                            {coupon.active ? 'Ativo' : 'Desativado'}
                          </StatusBadge>
                        )}
                      </td>
                      <td className={cn(CELL, 'text-center')}>
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          <CopyButton
                            iconOnly
                            text={`${site}/?cupom=${coupon.code}`}
                            label={`Copiar link do cupom ${coupon.code}`}
                          />
                          {canWrite ? (
                            <Button
                              type="button"
                              variant="ghost"
                              className="size-9 p-0"
                              aria-label={`Editar cupom ${coupon.code}`}
                              title="Editar"
                              onClick={() => setEditing(coupon)}
                            >
                              <Pencil aria-hidden="true" />
                            </Button>
                          ) : null}
                          {canWrite ? (
                            <Button
                              type="button"
                              variant="ghost"
                              className="size-9 p-0 text-destructive hover:text-destructive"
                              aria-label={`Excluir cupom ${coupon.code}`}
                              title="Excluir"
                              onClick={() => {
                                removal.setError('');
                                setDeleting(coupon);
                              }}
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </FitTable>
          </div>
        )}
      </Panel>

      {canWrite ? (
        <FormDialog
          open={deleting !== null}
          onOpenChange={(open) => (open ? undefined : setDeleting(null))}
          title={deleting ? `Excluir o cupom ${deleting.code}?` : 'Excluir cupom'}
          description={
            deleting && deleting.redemptions > 0
              ? `Este cupom já foi usado ${formatCount(deleting.redemptions)} vez(es). Ele sai da lista e para de funcionar no checkout na hora; quem já pagou com ele mantém o desconto contratado, e o histórico de vendas e comissões continua guardado. O código fica livre para um cupom novo.`
              : 'O cupom nunca foi usado em um pagamento e será apagado. Quem já aplicou e ainda não pagou passa a ver o preço sem desconto. Essa ação não pode ser desfeita.'
          }
          submitLabel="Excluir cupom"
          destructive
          pending={removal.pending}
          error={removal.error}
          onSubmit={() => {
            if (!deleting) return;
            void removal
              .run(async () => state.setData(await deleteCoupon(deleting.id)))
              .then((ok) => ok && setDeleting(null));
          }}
        >
          <span />
        </FormDialog>
      ) : null}

      {canWrite ? (
        <CouponFormDialog
          open={editing !== null}
          onOpenChange={(open) => (open ? undefined : setEditing(null))}
          coupon={editing && editing !== 'new' ? editing : undefined}
          owners={data.influencers}
          onSubmit={async (input) => {
            state.setData(
              editing && editing !== 'new'
                ? await updateBrandCoupon(editing.id, input)
                : await createBrandCoupon(input),
            );
          }}
        />
      ) : null}
    </div>
  );
}

function CouponSwitch({
  code,
  active,
  locked = false,
  pending,
  onToggle,
}: {
  code: string;
  active: boolean;
  locked?: boolean;
  pending: boolean;
  onToggle: () => void;
}) {
  const blocked = locked && !active;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={`Cupom ${code} ${active ? 'ativo' : 'desativado'}`}
      title={
        blocked
          ? 'O influenciador deste cupom foi excluído. Para usar de novo, edite e escolha "Movivo".'
          : active
            ? 'Clique para desativar'
            : 'Clique para ativar'
      }
      disabled={pending || blocked}
      onClick={onToggle}
      className={cn(
        'inline-flex items-center gap-2 rounded-full px-1 py-1 text-xs font-medium transition-colors',
        'outline-none focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-60',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors',
          active ? 'bg-verde-pulso' : 'bg-muted-foreground/40',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform',
            active ? 'translate-x-[18px]' : 'translate-x-0.5',
          )}
        />
      </span>
      <span className={active ? 'text-foreground' : 'text-muted-foreground'}>
        {active ? 'Ativo' : 'Desativado'}
      </span>
    </button>
  );
}
