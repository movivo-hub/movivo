'use client';

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Mail,
  Pencil,
  Plus,
  Smartphone,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import {
  ATTRIBUTION_VIA_LABELS,
  COUPON_APPLIES_TO_LABELS,
  DELIVERABLE_KIND_LABELS,
  DELIVERABLE_STATUS_LABELS,
  INFLUENCER_CONTRACT_STATUS_LABELS,
  INFLUENCER_EMAIL_STATUS_LABELS,
  INFLUENCER_STATUS_LABELS,
  PAYOUT_STATUS_LABELS,
  SOCIAL_NETWORK_LABELS,
  SUBSCRIPTION_PLANS,
  type InfluencerContract,
  type InfluencerContractStatus,
  type InfluencerCoupon,
  type InfluencerDetail,
  type InfluencerDetailResponse,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { archiveInfluencer, createCoupon, getInfluencer, updateCoupon } from '@/lib/marketing-api';
import { cn } from '@/lib/utils';

import {
  StatusBadge,
  TableScroll,
  TBODY_ROW,
  TD,
  TD_NUM,
  THEAD_ROW,
} from '../control-center-table';
import type { StatusTone } from '../control-center-table';
import { ResourceState, UpdatedAt, useControlCenterResource } from '../control-center-ui';
import { CopyButton, FormDialog, useAction } from './form-ui';
import {
  ContractFormDialog,
  CouponFormDialog,
  EmailComposerDialog,
  InfluencerFormDialog,
  PayDialog,
  PayoutFormDialog,
} from './influencer-forms';
import { money, STATUS_TONE } from './influencers-dashboard';
import {
  BarList,
  formatCount,
  formatDecimal,
  KpiStrip,
  MarketingSkeleton,
  Notice,
  Panel,
  PanelGrid,
  PanelTabs,
} from './marketing-ui';

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' });
const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const monthFormat = new Intl.DateTimeFormat('pt-BR', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function day(value: string | null): string {
  return value ? dateFormat.format(new Date(`${value}T12:00:00Z`)) : '—';
}

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

const CONTRACT_TONE: Record<InfluencerContractStatus, StatusTone> = {
  ACTIVE: 'positive',
  AWAITING_SIGNATURE: 'neutral',
  DRAFT: 'quiet',
  ENDED: 'quiet',
  CANCELED: 'quiet',
};

function couponDiscount(coupon: InfluencerCoupon): string {
  return coupon.discountType === 'PERCENT'
    ? `${formatDecimal(coupon.discountValue)}%`
    : money(coupon.discountValue);
}

function couponPlans(coupon: InfluencerCoupon): string {
  if (!coupon.plans) return 'Todos os planos';
  return coupon.plans
    .map((id) => SUBSCRIPTION_PLANS.find((plan) => plan.id === id)?.label ?? id)
    .join(', ');
}

type Tab = 'results' | 'coupons' | 'contracts' | 'commissions' | 'emails' | 'profile';
const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'results', label: 'Resultados' },
  { id: 'coupons', label: 'Cupons' },
  { id: 'contracts', label: 'Contratos e entregas' },
  { id: 'commissions', label: 'Comissões' },
  { id: 'emails', label: 'E-mails' },
  { id: 'profile', label: 'Dados cadastrais' },
];

export function InfluencerDetailView({ id, canWrite = false }: { id: string; canWrite?: boolean }) {
  const router = useRouter();
  const load = useCallback((signal?: AbortSignal) => getInfluencer(id, signal), [id]);
  const state = useControlCenterResource(load);
  const [tab, setTab] = useState<Tab>('results');
  const [editing, setEditing] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [coupon, setCoupon] = useState<InfluencerCoupon | 'new' | null>(null);
  const [contract, setContract] = useState<InfluencerContract | 'new' | null>(null);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const archive = useAction();
  const saved = (response: InfluencerDetailResponse) => state.setData(response);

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
  const { influencer, emailConfigured, siteUrl } = state.data.data;
  const { metrics } = influencer;
  const affiliateLink = `${siteUrl.replace(/\/+$/, '')}/?ref=${influencer.referralCode}`;
  const firstCoupon = influencer.activeCoupons[0];

  return (
    <div>
      <Link
        href="/dashboard/influenciadores"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-3.5" /> Influenciadores
      </Link>
      <header className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-3 text-h1 font-bold">
            <Smartphone aria-hidden="true" className="size-7 text-verde-pulso" />
            {influencer.name}
            <StatusBadge tone={STATUS_TONE[influencer.status]} variant="solid">
              {INFLUENCER_STATUS_LABELS[influencer.status]}
            </StatusBadge>
          </h1>
          <UpdatedAt meta={state.data.meta} />
        </div>
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-10"
              disabled={!influencer.email || !emailConfigured}
              title={
                !influencer.email
                  ? 'Cadastre o e-mail do influenciador.'
                  : !emailConfigured
                    ? 'O envio de e-mail ainda não foi configurado.'
                    : undefined
              }
              onClick={() => setEmailing(true)}
            >
              <Mail aria-hidden="true" /> Enviar e-mail
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-10"
              onClick={() => setEditing(true)}
            >
              <Pencil aria-hidden="true" /> Editar
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-10 text-destructive"
              onClick={() => {
                archive.setError('');
                setArchiving(true);
              }}
            >
              <Trash2 aria-hidden="true" /> Excluir
            </Button>
          </div>
        ) : null}
      </header>

      <KpiStrip
        label="Vendas"
        items={[
          {
            id: 'revenue',
            label: 'Receita trazida',
            value: money(metrics.revenueCents),
            hint: `Cupom ${money(metrics.revenueByVia.COUPON)} · link ${money(metrics.revenueByVia.LINK)}`,
          },
          {
            id: 'customers',
            label: 'Alunos pagantes',
            value: formatCount(metrics.paidCustomers),
            hint: `${formatCount(metrics.activeCustomers)} ativos hoje · ${money(metrics.monthlyRecurringCents)}/mês`,
          },
          {
            id: 'commission',
            label: 'Comissão gerada',
            value: money(metrics.commissionEarnedCents),
            hint: `Sobre ${money(metrics.commissionableRevenueCents)} dentro de contrato`,
          },
          {
            id: 'balance',
            label: 'Comissão a pagar',
            value: money(metrics.commissionBalanceCents),
            hint: `${money(metrics.commissionPaidCents)} já pagos`,
          },
        ]}
      />
      <KpiStrip
        label="Funil e custo"
        items={[
          {
            id: 'signups',
            label: 'Cadastros pelo link',
            value: formatCount(metrics.linkSignups),
          },
          {
            id: 'redemptions',
            label: 'Usos do cupom',
            value: formatCount(metrics.couponRedemptions),
          },
          {
            id: 'cpa',
            label: 'Custo por aluno pagante',
            value:
              metrics.costPerCustomerCents === null ? '—' : money(metrics.costPerCustomerCents),
            hint: `Cachês ${money(metrics.fixedFeesCents)} + comissão`,
          },
          {
            id: 'roi',
            label: 'Retorno sobre o custo',
            value: metrics.returnOnCost === null ? '—' : `${formatDecimal(metrics.returnOnCost)}×`,
            hint: 'Receita ÷ (cachê + comissão)',
          },
        ]}
      />

      <Panel
        className="mt-4"
        title="Link e cupom de divulgação"
        description="O que o influenciador usa para divulgar. Tudo que chegar por eles fica no nome dele."
      >
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary/50 p-2 pl-3">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-muted-foreground">Link de afiliado</p>
              <p className="truncate font-mono text-xs">{affiliateLink}</p>
            </div>
            <CopyButton text={affiliateLink} />
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary/50 p-2 pl-3">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-muted-foreground">
                Link com o cupom já aplicado
              </p>
              <p className="truncate font-mono text-xs">
                {firstCoupon ? `${affiliateLink}&cupom=${firstCoupon}` : 'Crie um cupom ativo'}
              </p>
            </div>
            {firstCoupon ? <CopyButton text={`${affiliateLink}&cupom=${firstCoupon}`} /> : null}
          </div>
        </div>
      </Panel>

      <div className="mt-6 border-b border-border pb-3">
        <PanelTabs tabs={TABS} value={tab} onChange={setTab} label="Seções do influenciador" />
      </div>

      {tab === 'results' ? <ResultsTab influencer={influencer} /> : null}

      {tab === 'coupons' ? (
        <Panel
          className="mt-4"
          title="Cupons"
          description="Desativar um cupom tira ele do checkout na hora; o histórico de uso continua."
          actions={
            canWrite ? (
              <Button type="button" className="h-9" onClick={() => setCoupon('new')}>
                <Plus aria-hidden="true" /> Novo cupom
              </Button>
            ) : undefined
          }
        >
          {influencer.coupons.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">Nenhum cupom criado.</p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border">
              <TableScroll label="Cupons, área rolável">
                <table className="w-full min-w-[56rem] text-sm">
                  <thead className="bg-secondary/40">
                    <tr className={THEAD_ROW}>
                      {[
                        'Cupom',
                        'Desconto',
                        'Vale para',
                        'Planos',
                        'Validade',
                        'Usos',
                        'Receita',
                        'Situação',
                        '',
                      ].map((column) => (
                        <th
                          key={column || 'acoes'}
                          scope="col"
                          className="px-4 py-2.5 text-center text-xs font-medium text-muted-foreground"
                        >
                          {column || <span className="sr-only">Ações</span>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {influencer.coupons.map((item) => (
                      <tr key={item.id} className={TBODY_ROW}>
                        <th scope="row" className={cn(TD, 'text-left font-mono font-semibold')}>
                          {item.code}
                        </th>
                        <td className={TD_NUM}>{couponDiscount(item)}</td>
                        <td className={cn(TD, 'text-xs')}>
                          {COUPON_APPLIES_TO_LABELS[item.appliesTo]}
                        </td>
                        <td className={cn(TD, 'text-xs')}>{couponPlans(item)}</td>
                        <td className={cn(TD, 'text-xs')}>
                          {item.startsOn || item.endsOn
                            ? `${day(item.startsOn)} a ${day(item.endsOn)}`
                            : 'Sem prazo'}
                        </td>
                        <td className={TD_NUM}>
                          {formatCount(item.redemptions)}
                          {item.maxRedemptions ? ` / ${formatCount(item.maxRedemptions)}` : ''}
                        </td>
                        <td className={TD_NUM}>{money(item.revenueCents)}</td>
                        <td className={cn(TD, 'whitespace-nowrap')}>
                          <StatusBadge tone={item.active ? 'positive' : 'quiet'}>
                            {item.active ? 'Ativo' : 'Desativado'}
                          </StatusBadge>
                        </td>
                        <td className={cn(TD, 'w-0 whitespace-nowrap')}>
                          {canWrite ? (
                            <Button
                              type="button"
                              variant="ghost"
                              className="h-8 text-xs"
                              onClick={() => setCoupon(item)}
                            >
                              <Pencil aria-hidden="true" /> Editar
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </div>
          )}
        </Panel>
      ) : null}

      {tab === 'contracts' ? (
        <div className="mt-4">
          {canWrite ? (
            <div className="mb-4 flex justify-end">
              <Button type="button" className="h-9" onClick={() => setContract('new')}>
                <Plus aria-hidden="true" /> Novo contrato
              </Button>
            </div>
          ) : null}
          {influencer.contracts.length === 0 ? (
            <Panel title="Contratos">
              <p className="py-6 text-center text-xs text-muted-foreground">
                Nenhum contrato. Sem contrato vigente não há comissão.
              </p>
            </Panel>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {influencer.contracts.map((item) => (
                <ContractCard
                  key={item.id}
                  contract={item}
                  defaultCommission={influencer.defaultCommissionPercent}
                  onEdit={canWrite ? () => setContract(item) : undefined}
                />
              ))}
            </div>
          )}
        </div>
      ) : null}

      {tab === 'commissions' ? (
        <Panel
          className="mt-4"
          title="Comissões"
          description="Registre o valor a pagar no fechamento do período e marque como pago quando o Pix sair."
          actions={
            canWrite ? (
              <Button type="button" className="h-9" onClick={() => setPayoutOpen(true)}>
                <Plus aria-hidden="true" /> Registrar comissão a pagar
              </Button>
            ) : undefined
          }
        >
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            {[
              ['Gerada', metrics.commissionEarnedCents],
              ['Paga', metrics.commissionPaidCents],
              ['Saldo a pagar', metrics.commissionBalanceCents],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-border p-4">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="mt-1 font-mono text-xl font-bold">{money(Number(value))}</p>
              </div>
            ))}
          </div>
          {influencer.payouts.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Nenhuma comissão registrada.
            </p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border">
              <TableScroll label="Comissões, área rolável">
                <table className="w-full min-w-[44rem] text-sm">
                  <thead className="bg-secondary/40">
                    <tr className={THEAD_ROW}>
                      {['Período', 'Valor', 'Situação', 'Pago em', 'Comprovante', ''].map(
                        (column) => (
                          <th
                            key={column || 'acoes'}
                            scope="col"
                            className="px-4 py-2.5 text-center text-xs font-medium text-muted-foreground"
                          >
                            {column || <span className="sr-only">Ações</span>}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {influencer.payouts.map((payout) => (
                      <tr key={payout.id} className={TBODY_ROW}>
                        <th scope="row" className={cn(TD, 'text-left text-xs font-medium')}>
                          {day(payout.periodStart)} a {day(payout.periodEnd)}
                        </th>
                        <td className={TD_NUM}>{money(payout.amountCents)}</td>
                        <td className={cn(TD, 'whitespace-nowrap')}>
                          <StatusBadge tone={payout.status === 'PAID' ? 'positive' : 'neutral'}>
                            {PAYOUT_STATUS_LABELS[payout.status]}
                          </StatusBadge>
                        </td>
                        <td className={TD_NUM}>{day(payout.paidOn)}</td>
                        <td className={cn(TD, 'text-xs')}>{payout.reference ?? '—'}</td>
                        <td className={cn(TD, 'w-0 whitespace-nowrap')}>
                          {canWrite && payout.status === 'PENDING' ? (
                            <Button
                              type="button"
                              variant="ghost"
                              className="h-8 text-xs"
                              onClick={() => setPaying(payout.id)}
                            >
                              <CheckCircle2 aria-hidden="true" /> Marcar como pago
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </div>
          )}
        </Panel>
      ) : null}

      {tab === 'emails' ? (
        <Panel
          className="mt-4"
          title="E-mails"
          description="Mensagens enviadas pela plataforma para este influenciador."
          actions={
            canWrite && influencer.email && emailConfigured ? (
              <Button type="button" className="h-9" onClick={() => setEmailing(true)}>
                <Mail aria-hidden="true" /> Novo e-mail
              </Button>
            ) : undefined
          }
        >
          {!emailConfigured ? (
            <Notice tone="setup" title="Envio de e-mail ainda não configurado">
              Assim que a chave do Resend e o remetente forem configurados no servidor, o botão de
              enviar aparece aqui.
            </Notice>
          ) : !influencer.email ? (
            <Notice tone="info" title="Influenciador sem e-mail">
              Edite o cadastro e informe o e-mail para enviar mensagens.
            </Notice>
          ) : null}
          {influencer.emails.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">Nenhum e-mail enviado.</p>
          ) : (
            <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
              {influencer.emails.map((email) => (
                <li key={email.id} className="p-4">
                  <details>
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                      <span className="text-label font-semibold">{email.subject}</span>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {dateTime.format(new Date(email.createdAt))}
                        {email.sentByName ? ` · ${email.sentByName}` : ''}
                        <StatusBadge tone={email.status === 'SENT' ? 'positive' : 'attention'}>
                          {INFLUENCER_EMAIL_STATUS_LABELS[email.status]}
                        </StatusBadge>
                      </span>
                    </summary>
                    {email.error ? (
                      <p className="mt-2 text-xs text-destructive">{email.error}</p>
                    ) : null}
                    <p className="mt-3 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                      {email.body}
                    </p>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : null}

      {tab === 'profile' ? <ProfileTab influencer={influencer} /> : null}

      {canWrite ? (
        <>
          <InfluencerFormDialog
            open={editing}
            onOpenChange={setEditing}
            influencer={influencer}
            onSaved={saved}
          />
          <CouponFormDialog
            open={coupon !== null}
            onOpenChange={(open) => (open ? undefined : setCoupon(null))}
            coupon={coupon && coupon !== 'new' ? coupon : undefined}
            onSubmit={async (input) => {
              saved(
                coupon && coupon !== 'new'
                  ? await updateCoupon(coupon.id, input)
                  : await createCoupon(influencer.id, input),
              );
            }}
          />
          <ContractFormDialog
            open={contract !== null}
            onOpenChange={(open) => (open ? undefined : setContract(null))}
            influencerId={influencer.id}
            contract={contract && contract !== 'new' ? contract : undefined}
            onSaved={saved}
          />
          <PayoutFormDialog
            open={payoutOpen}
            onOpenChange={setPayoutOpen}
            influencerId={influencer.id}
            suggestedCents={Math.max(metrics.commissionBalanceCents, 0)}
            onSaved={saved}
          />
          <PayDialog
            payoutId={paying}
            onOpenChange={(open) => (open ? undefined : setPaying(null))}
            onSaved={saved}
          />
          <EmailComposerDialog
            open={emailing}
            onOpenChange={setEmailing}
            influencer={influencer}
            siteUrl={siteUrl}
            onSaved={(response) => {
              saved(response);
              setTab('emails');
            }}
          />
          <FormDialog
            open={archiving}
            onOpenChange={setArchiving}
            title={`Excluir ${influencer.name}?`}
            description="O influenciador some da lista e os cupons dele param de funcionar no checkout. O histórico de vendas e comissões continua guardado para conferência."
            submitLabel="Excluir"
            destructive
            pending={archive.pending}
            error={archive.error}
            onSubmit={() => {
              void archive
                .run(() => archiveInfluencer(influencer.id))
                .then((ok) => ok && router.push('/dashboard/influenciadores'));
            }}
          >
            <span />
          </FormDialog>
        </>
      ) : null}
    </div>
  );
}

function ResultsTab({ influencer }: { influencer: InfluencerDetail }) {
  const { metrics } = influencer;
  const totalVia = metrics.revenueByVia.COUPON + metrics.revenueByVia.LINK;
  return (
    <PanelGrid>
      <Panel
        title="Receita por mês"
        description="Pagamentos que entraram de alunos trazidos pelo influenciador, e a comissão de cada mês."
      >
        <BarList
          valueLabel="Receita"
          limit={12}
          format={(value) => (value === null ? '—' : money(value))}
          emptyText="Nenhum pagamento de aluno trazido por este influenciador ainda."
          rows={[...influencer.monthly].reverse().map((point) => ({
            key: point.month,
            label: monthFormat.format(new Date(`${point.month}-01T12:00:00Z`)),
            value: point.revenueCents,
            secondary: `comissão ${money(point.commissionCents)}`,
          }))}
        />
      </Panel>
      <Panel
        title="Como as vendas chegaram"
        description="Cupom vale mais que link: se o aluno usou o cupom, a venda é do cupom."
      >
        <BarList
          valueLabel="Receita"
          max={Math.max(totalVia, 1)}
          format={(value) => (value === null ? '—' : money(value))}
          rows={(['COUPON', 'LINK'] as const).map((via) => ({
            key: via,
            label: ATTRIBUTION_VIA_LABELS[via],
            value: metrics.revenueByVia[via],
          }))}
        />
        <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-border p-3">
            <dt className="text-muted-foreground">Cadastros pelo link</dt>
            <dd className="mt-1 font-mono text-lg font-bold">{formatCount(metrics.linkSignups)}</dd>
          </div>
          <div className="rounded-xl border border-border p-3">
            <dt className="text-muted-foreground">Usos do cupom</dt>
            <dd className="mt-1 font-mono text-lg font-bold">
              {formatCount(metrics.couponRedemptions)}
            </dd>
          </div>
        </dl>
      </Panel>
    </PanelGrid>
  );
}

function ContractCard({
  contract,
  defaultCommission,
  onEdit,
}: {
  contract: InfluencerContract;
  defaultCommission: number;
  onEdit?: () => void;
}) {
  const now = todayIso();
  const done = contract.deliverables.filter((item) => item.status !== 'PENDING').length;
  return (
    <article className="flex flex-col rounded-2xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-label font-semibold">{contract.title}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {day(contract.startsOn)} a {contract.endsOn ? day(contract.endsOn) : 'sem data de fim'}
          </p>
        </div>
        <StatusBadge tone={CONTRACT_TONE[contract.status]} variant="solid">
          {INFLUENCER_CONTRACT_STATUS_LABELS[contract.status]}
        </StatusBadge>
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-xs">
        <div>
          <dt className="text-muted-foreground">Comissão</dt>
          <dd className="font-mono font-semibold">
            {formatDecimal(contract.commissionPercent ?? defaultCommission)}%
            {contract.commissionPercent === null ? (
              <span className="font-sans font-normal text-muted-foreground"> (padrão)</span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Cachê fixo</dt>
          <dd className="font-mono font-semibold">{money(contract.fixedFeeCents)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Entregas</dt>
          <dd className="font-mono font-semibold">
            {done}/{contract.deliverables.length}
          </dd>
        </div>
      </dl>
      {contract.paymentTerms ? (
        <p className="mt-3 text-xs text-muted-foreground">{contract.paymentTerms}</p>
      ) : null}
      {contract.deliverables.length ? (
        <ul className="mt-4 space-y-1.5">
          {contract.deliverables.map((item) => {
            const late = item.status === 'PENDING' && item.dueOn !== null && item.dueOn < now;
            return (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-lg bg-secondary/50 px-3 py-2 text-xs"
              >
                <span className="min-w-0">
                  <span className="font-semibold">{DELIVERABLE_KIND_LABELS[item.kind]}</span>
                  {' · '}
                  {item.description}
                  {item.url ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-1.5 inline-flex items-center gap-0.5 underline"
                    >
                      ver <ExternalLink aria-hidden="true" className="size-3" />
                    </a>
                  ) : null}
                </span>
                <span
                  className={cn(
                    'flex shrink-0 items-center gap-1 whitespace-nowrap',
                    late ? 'text-[#b4441f] dark:text-coral' : 'text-muted-foreground',
                  )}
                >
                  {late ? <AlertTriangle aria-hidden="true" className="size-3" /> : null}
                  {late ? 'Atrasada' : DELIVERABLE_STATUS_LABELS[item.status]}
                  {item.dueOn ? ` · ${day(item.dueOn)}` : ''}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        {contract.documentUrl ? (
          <a
            href={contract.documentUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-input px-3 text-xs font-medium hover:bg-accent"
          >
            <ExternalLink aria-hidden="true" className="size-3.5" /> Contrato assinado
          </a>
        ) : null}
        {onEdit ? (
          <Button type="button" variant="outline" className="h-9 text-xs" onClick={onEdit}>
            <Pencil aria-hidden="true" /> Editar contrato e entregas
          </Button>
        ) : null}
      </div>
    </article>
  );
}

function ProfileTab({ influencer }: { influencer: InfluencerDetail }) {
  const rows: Array<[string, string]> = [
    ['E-mail', influencer.email ?? '—'],
    ['Telefone / WhatsApp', influencer.phone ?? '—'],
    ['Código do link', influencer.referralCode],
    ['Comissão padrão', `${formatDecimal(influencer.defaultCommissionPercent)}%`],
    ['Nicho', influencer.niche ?? '—'],
    ['Cidade', influencer.city ?? '—'],
    ['Chave Pix', influencer.pixKey ?? '—'],
    ['CPF ou CNPJ', influencer.taxId ?? '—'],
  ];
  return (
    <PanelGrid>
      <Panel title="Cadastro">
        <dl className="divide-y divide-border text-xs">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title="Redes sociais e observações">
        {influencer.socialProfiles.length ? (
          <ul className="space-y-2 text-xs">
            {influencer.socialProfiles.map((profile) => (
              <li
                key={`${profile.network}-${profile.handle}`}
                className="flex justify-between gap-3 rounded-lg bg-secondary/50 px-3 py-2"
              >
                <span>
                  <span className="font-semibold">{SOCIAL_NETWORK_LABELS[profile.network]}</span>{' '}
                  {profile.handle}
                </span>
                <span className="font-mono text-muted-foreground">
                  {profile.followers ? `${formatCount(profile.followers)} seguidores` : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">Nenhuma rede cadastrada.</p>
        )}
        <p className="mt-4 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
          {influencer.notes ?? 'Sem observações.'}
        </p>
      </Panel>
    </PanelGrid>
  );
}
