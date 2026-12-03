'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  COUPON_APPLIES_TO_LABELS,
  COUPON_DISCOUNT_TYPE_LABELS,
  DELIVERABLE_KIND_LABELS,
  DELIVERABLE_STATUS_LABELS,
  INFLUENCER_CONTRACT_STATUS_LABELS,
  INFLUENCER_EMAIL_TEMPLATES,
  INFLUENCER_STATUS_LABELS,
  SOCIAL_NETWORK_LABELS,
  SUBSCRIPTION_PLANS,
  type CouponAppliesTo,
  type CouponInput,
  type CouponDiscountType,
  type Deliverable,
  type DeliverableKind,
  type DeliverableStatus,
  type InfluencerContract,
  type InfluencerContractStatus,
  type InfluencerCoupon,
  type InfluencerDetail,
  type InfluencerDetailResponse,
  type InfluencerStatus,
  type SocialNetwork,
  type SocialProfile,
  type SubscriptionPlanId,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import {
  createContract,
  createInfluencer,
  createPayout,
  payPayout,
  sendInfluencerEmail,
  updateContract,
  updateInfluencer,
} from '@/lib/marketing-api';

import {
  centsToMoneyText,
  CheckboxCards,
  FormDialog,
  FormField,
  FormGrid,
  INPUT_CLASS,
  parseDecimal,
  parseMoneyToCents,
  SelectInput,
  useAction,
} from './form-ui';

const options = <T extends string>(labels: Record<T, string>) =>
  (Object.entries(labels) as Array<[T, string]>).map(([value, label]) => ({ value, label }));

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

export function suggestReferralCode(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

type OnSaved = (response: InfluencerDetailResponse) => void;

export function InfluencerFormDialog({
  open,
  onOpenChange,
  influencer,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  influencer?: InfluencerDetail;
  onSaved: OnSaved;
}) {
  const action = useAction();
  const blank = {
    name: '',
    email: '',
    phone: '',
    status: 'PROSPECT' as InfluencerStatus,
    referralCode: '',
    commission: '10',
    niche: '',
    city: '',
    pixKey: '',
    taxId: '',
    notes: '',
    profiles: [{ network: 'INSTAGRAM' as SocialNetwork, handle: '', followers: '' }],
  };
  const [form, setForm] = useState(blank);
  const [codeTouched, setCodeTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    action.setError('');
    setCodeTouched(Boolean(influencer));
    setForm(
      influencer
        ? {
            name: influencer.name,
            email: influencer.email ?? '',
            phone: influencer.phone ?? '',
            status: influencer.status,
            referralCode: influencer.referralCode,
            commission: String(influencer.defaultCommissionPercent).replace('.', ','),
            niche: influencer.niche ?? '',
            city: influencer.city ?? '',
            pixKey: influencer.pixKey ?? '',
            taxId: influencer.taxId ?? '',
            notes: influencer.notes ?? '',
            profiles: influencer.socialProfiles.length
              ? influencer.socialProfiles.map((profile) => ({
                  network: profile.network,
                  handle: profile.handle,
                  followers: profile.followers ? String(profile.followers) : '',
                }))
              : blank.profiles,
          }
        : blank,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, influencer]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      wide
      title={influencer ? 'Editar influenciador' : 'Novo influenciador'}
      description="O código do link vira o endereço de afiliado (movivo.com.br/?ref=codigo). Tudo que chegar por ele fica no nome do influenciador."
      submitLabel={influencer ? 'Salvar' : 'Cadastrar'}
      pending={action.pending}
      error={action.error}
      onSubmit={() => {
        const commission = parseDecimal(form.commission);
        if (commission === null) {
          action.setError('Informe a comissão em porcentagem.');
          return;
        }
        const socialProfiles: SocialProfile[] = form.profiles
          .filter((profile) => profile.handle.trim())
          .map((profile) => ({
            network: profile.network,
            handle: profile.handle.trim(),
            followers: profile.followers ? Number(profile.followers.replace(/\D/g, '')) : null,
          }));
        const input = {
          name: form.name,
          email: form.email.trim() || null,
          phone: form.phone,
          status: form.status,
          referralCode: form.referralCode,
          defaultCommissionPercent: commission,
          socialProfiles,
          niche: form.niche,
          city: form.city,
          pixKey: form.pixKey,
          taxId: form.taxId,
          notes: form.notes,
        };
        void action
          .run(async () => {
            const response = influencer
              ? await updateInfluencer(influencer.id, input)
              : await createInfluencer(input);
            onSaved(response);
          })
          .then((ok) => ok && onOpenChange(false));
      }}
    >
      <FormGrid>
        <FormField label="Nome">
          {(id) => (
            <input
              id={id}
              required
              className={INPUT_CLASS}
              value={form.name}
              onChange={(event) => {
                const name = event.target.value;
                setForm((current) => ({
                  ...current,
                  name,
                  referralCode: codeTouched ? current.referralCode : suggestReferralCode(name),
                }));
              }}
            />
          )}
        </FormField>
        <FormField label="Situação">
          {(id) => (
            <SelectInput
              id={id}
              value={form.status}
              onChange={(status) => set('status', status)}
              options={options(INFLUENCER_STATUS_LABELS)}
            />
          )}
        </FormField>
        <FormField label="E-mail" hint="Para enviar propostas e relatórios pela plataforma.">
          {(id) => (
            <input
              id={id}
              type="email"
              className={INPUT_CLASS}
              value={form.email}
              onChange={(event) => set('email', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Telefone / WhatsApp">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              value={form.phone}
              onChange={(event) => set('phone', event.target.value)}
            />
          )}
        </FormField>
        <FormField
          label="Código do link de afiliado"
          hint={`Link: …/?ref=${form.referralCode || 'codigo'}`}
        >
          {(id) => (
            <input
              id={id}
              required
              className={INPUT_CLASS}
              value={form.referralCode}
              onChange={(event) => {
                setCodeTouched(true);
                set('referralCode', event.target.value.toLowerCase());
              }}
            />
          )}
        </FormField>
        <FormField label="Comissão padrão (%)" hint="Usada quando o contrato não define outra.">
          {(id) => (
            <input
              id={id}
              inputMode="decimal"
              className={INPUT_CLASS}
              value={form.commission}
              onChange={(event) => set('commission', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Nicho">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              value={form.niche}
              placeholder="Ex.: corrida, hipertrofia, emagrecimento"
              onChange={(event) => set('niche', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Cidade">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              value={form.city}
              onChange={(event) => set('city', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Chave Pix" hint="Para pagar a comissão.">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              value={form.pixKey}
              onChange={(event) => set('pixKey', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="CPF ou CNPJ" hint="Para o recibo ou nota da comissão.">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              value={form.taxId}
              onChange={(event) => set('taxId', event.target.value)}
            />
          )}
        </FormField>
      </FormGrid>

      <fieldset className="grid gap-2">
        <legend className="text-xs font-semibold">Redes sociais</legend>
        {form.profiles.map((profile, index) => (
          <div
            key={index}
            className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)_auto]"
          >
            <SelectInput
              id={`rede-${index}`}
              value={profile.network}
              onChange={(network) =>
                set(
                  'profiles',
                  form.profiles.map((item, i) => (i === index ? { ...item, network } : item)),
                )
              }
              options={options(SOCIAL_NETWORK_LABELS)}
            />
            <input
              aria-label="Perfil"
              className={INPUT_CLASS}
              placeholder="@perfil"
              value={profile.handle}
              onChange={(event) =>
                set(
                  'profiles',
                  form.profiles.map((item, i) =>
                    i === index ? { ...item, handle: event.target.value } : item,
                  ),
                )
              }
            />
            <input
              aria-label="Seguidores"
              inputMode="numeric"
              className={INPUT_CLASS}
              placeholder="Seguidores"
              value={profile.followers}
              onChange={(event) =>
                set(
                  'profiles',
                  form.profiles.map((item, i) =>
                    i === index ? { ...item, followers: event.target.value } : item,
                  ),
                )
              }
            />
            <Button
              type="button"
              variant="ghost"
              className="size-11 justify-self-end sm:justify-self-auto"
              aria-label="Remover rede"
              onClick={() =>
                set(
                  'profiles',
                  form.profiles.filter((_, i) => i !== index),
                )
              }
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ))}
        {form.profiles.length < 6 ? (
          <Button
            type="button"
            variant="outline"
            className="h-9 w-fit"
            onClick={() =>
              set('profiles', [
                ...form.profiles,
                { network: 'INSTAGRAM', handle: '', followers: '' },
              ])
            }
          >
            <Plus aria-hidden="true" /> Adicionar rede
          </Button>
        ) : null}
      </fieldset>

      <FormField label="Observações">
        {(id) => (
          <textarea
            id={id}
            className={`${INPUT_CLASS} min-h-20 py-2`}
            value={form.notes}
            onChange={(event) => set('notes', event.target.value)}
          />
        )}
      </FormField>
    </FormDialog>
  );
}

export function CouponFormDialog({
  open,
  onOpenChange,
  coupon,
  owners,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  coupon?: InfluencerCoupon & {
    influencerId?: string | null;
    influencerName?: string | null;
    influencerArchived?: boolean;
  };
  owners?: ReadonlyArray<{ id: string; name: string }>;
  onSubmit: (input: CouponInput) => Promise<void>;
}) {
  const action = useAction();
  const [form, setForm] = useState({
    owner: '',
    label: '',
    code: '',
    discountType: 'PERCENT' as CouponDiscountType,
    value: '10',
    appliesTo: 'FULL_CONTRACT' as CouponAppliesTo,
    plans: [] as SubscriptionPlanId[],
    startsOn: '',
    endsOn: '',
    maxRedemptions: '',
    active: true,
  });

  useEffect(() => {
    if (!open) return;
    action.setError('');
    setForm(
      coupon
        ? {
            owner: coupon.influencerId ?? '',
            label: coupon.label ?? '',
            code: coupon.code,
            discountType: coupon.discountType,
            value:
              coupon.discountType === 'PERCENT'
                ? String(coupon.discountValue).replace('.', ',')
                : centsToMoneyText(coupon.discountValue),
            appliesTo: coupon.appliesTo,
            plans: coupon.plans ?? [],
            startsOn: coupon.startsOn ?? '',
            endsOn: coupon.endsOn ?? '',
            maxRedemptions: coupon.maxRedemptions ? String(coupon.maxRedemptions) : '',
            active: coupon.active,
          }
        : {
            owner: '',
            label: '',
            code: '',
            discountType: 'PERCENT',
            value: '10',
            appliesTo: 'FULL_CONTRACT',
            plans: [],
            startsOn: '',
            endsOn: '',
            maxRedemptions: '',
            active: true,
          },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, coupon]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={coupon ? `Editar cupom ${coupon.code}` : 'Novo cupom'}
      description="O aluno digita o cupom no pagamento ou chega por um link com ?cupom=CODIGO. Nenhuma cobrança fica abaixo de R$ 5,00."
      submitLabel={coupon ? 'Salvar' : 'Criar cupom'}
      pending={action.pending}
      error={action.error}
      onSubmit={() => {
        const discountValue =
          form.discountType === 'PERCENT'
            ? parseDecimal(form.value)
            : parseMoneyToCents(form.value);
        if (!discountValue || discountValue <= 0) {
          action.setError('Informe o valor do desconto.');
          return;
        }
        const input: CouponInput = {
          ...(owners ? { influencerId: form.owner || null } : {}),
          label: form.label,
          code: form.code,
          discountType: form.discountType,
          discountValue,
          appliesTo: form.appliesTo,
          plans: form.plans.length ? form.plans : null,
          startsOn: form.startsOn || null,
          endsOn: form.endsOn || null,
          maxRedemptions: form.maxRedemptions ? Number(form.maxRedemptions) : null,
          active: form.active,
        };
        void action.run(() => onSubmit(input)).then((ok) => ok && onOpenChange(false));
      }}
    >
      <FormGrid>
        {owners ? (
          <FormField
            label="De quem é o cupom"
            hint="Cupom da marca é para campanhas e promoções da própria MOVIVO."
          >
            {(id) => (
              <SelectInput
                id={id}
                value={form.owner}
                onChange={(owner) => set('owner', owner)}
                options={[
                  { value: '', label: 'Movivo' },
                  ...owners.map((owner) => ({ value: owner.id, label: owner.name })),
                  ...(coupon?.influencerId &&
                  !owners.some((owner) => owner.id === coupon.influencerId)
                    ? [
                        {
                          value: coupon.influencerId,
                          label: `${coupon.influencerName ?? 'Influenciador'} (excluído)`,
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </FormField>
        ) : null}
        <FormField
          label="Nome interno (opcional)"
          hint="Para a equipe reconhecer. Ex.: Black Friday 2026"
          className={owners ? undefined : 'sm:col-span-2'}
        >
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              value={form.label}
              maxLength={120}
              onChange={(event) => set('label', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Código" hint="Letras e números, sem espaço. Ex.: BLACK20">
          {(id) => (
            <input
              id={id}
              required
              className={`${INPUT_CLASS} font-mono uppercase`}
              value={form.code}
              onChange={(event) => set('code', event.target.value.toUpperCase())}
            />
          )}
        </FormField>
        <FormField label="Tipo de desconto">
          {(id) => (
            <SelectInput
              id={id}
              value={form.discountType}
              onChange={(discountType) => set('discountType', discountType)}
              options={options(COUPON_DISCOUNT_TYPE_LABELS)}
            />
          )}
        </FormField>
        <FormField label={form.discountType === 'PERCENT' ? 'Desconto (%)' : 'Desconto (R$)'}>
          {(id) => (
            <input
              id={id}
              inputMode="decimal"
              className={INPUT_CLASS}
              value={form.value}
              onChange={(event) => set('value', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Vale para">
          {(id) => (
            <SelectInput
              id={id}
              value={form.appliesTo}
              onChange={(appliesTo) => set('appliesTo', appliesTo)}
              options={options(COUPON_APPLIES_TO_LABELS)}
            />
          )}
        </FormField>
        <FormField label="Começa em (opcional)">
          {(id) => (
            <input
              id={id}
              type="date"
              className={INPUT_CLASS}
              value={form.startsOn}
              onChange={(event) => set('startsOn', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Termina em (opcional)">
          {(id) => (
            <input
              id={id}
              type="date"
              className={INPUT_CLASS}
              value={form.endsOn}
              onChange={(event) => set('endsOn', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Limite de usos (opcional)">
          {(id) => (
            <input
              id={id}
              inputMode="numeric"
              className={INPUT_CLASS}
              value={form.maxRedemptions}
              placeholder="Sem limite"
              onChange={(event) => set('maxRedemptions', event.target.value.replace(/\D/g, ''))}
            />
          )}
        </FormField>
        <FormField label="Situação">
          {(id) => (
            <SelectInput
              id={id}
              value={form.active ? 'on' : 'off'}
              onChange={(value) => set('active', value === 'on')}
              options={[
                { value: 'on', label: 'Ativo' },
                { value: 'off', label: 'Desativado' },
              ]}
            />
          )}
        </FormField>
      </FormGrid>
      <CheckboxCards
        legend="Planos (nenhum marcado = todos)"
        options={SUBSCRIPTION_PLANS.map((plan) => ({ value: plan.id, label: plan.label }))}
        selected={form.plans}
        onChange={(plans) => set('plans', plans)}
      />
    </FormDialog>
  );
}

function newDeliverable(): Deliverable {
  return {
    id: crypto.randomUUID(),
    kind: 'REEL',
    description: '',
    dueOn: null,
    status: 'PENDING',
    url: null,
  };
}

export function ContractFormDialog({
  open,
  onOpenChange,
  influencerId,
  contract,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  influencerId: string;
  contract?: InfluencerContract;
  onSaved: OnSaved;
}) {
  const action = useAction();
  const [form, setForm] = useState({
    title: '',
    status: 'DRAFT' as InfluencerContractStatus,
    startsOn: todayIso(),
    endsOn: '',
    commission: '',
    fixedFee: '',
    paymentTerms: '',
    documentUrl: '',
    notes: '',
    deliverables: [] as Deliverable[],
  });

  useEffect(() => {
    if (!open) return;
    action.setError('');
    setForm(
      contract
        ? {
            title: contract.title,
            status: contract.status,
            startsOn: contract.startsOn,
            endsOn: contract.endsOn ?? '',
            commission:
              contract.commissionPercent === null
                ? ''
                : String(contract.commissionPercent).replace('.', ','),
            fixedFee: contract.fixedFeeCents ? centsToMoneyText(contract.fixedFeeCents) : '',
            paymentTerms: contract.paymentTerms ?? '',
            documentUrl: contract.documentUrl ?? '',
            notes: contract.notes ?? '',
            deliverables: contract.deliverables,
          }
        : {
            title: '',
            status: 'DRAFT',
            startsOn: todayIso(),
            endsOn: '',
            commission: '',
            fixedFee: '',
            paymentTerms: '',
            documentUrl: '',
            notes: '',
            deliverables: [newDeliverable()],
          },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, contract]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const setItem = (index: number, patch: Partial<Deliverable>) =>
    set(
      'deliverables',
      form.deliverables.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      wide
      title={contract ? 'Editar contrato' : 'Novo contrato'}
      description="Só contratos vigentes ou encerrados geram comissão, sobre pagamentos feitos dentro do período do contrato."
      submitLabel={contract ? 'Salvar' : 'Criar contrato'}
      pending={action.pending}
      error={action.error}
      onSubmit={() => {
        const commission = form.commission.trim() ? parseDecimal(form.commission) : null;
        if (form.commission.trim() && commission === null) {
          action.setError('Comissão inválida.');
          return;
        }
        const input = {
          title: form.title,
          status: form.status,
          startsOn: form.startsOn,
          endsOn: form.endsOn || null,
          commissionPercent: commission,
          fixedFeeCents: parseMoneyToCents(form.fixedFee) ?? 0,
          paymentTerms: form.paymentTerms,
          documentUrl: form.documentUrl.trim() || null,
          notes: form.notes,
          deliverables: form.deliverables
            .filter((item) => item.description.trim())
            .map((item) => ({ ...item, url: item.url?.trim() || null })),
        };
        void action
          .run(async () =>
            onSaved(
              contract
                ? await updateContract(contract.id, input)
                : await createContract(influencerId, input),
            ),
          )
          .then((ok) => ok && onOpenChange(false));
      }}
    >
      <FormGrid>
        <FormField label="Nome do contrato" className="sm:col-span-2">
          {(id) => (
            <input
              id={id}
              required
              className={INPUT_CLASS}
              value={form.title}
              placeholder="Ex.: Parceria trimestral 2027"
              onChange={(event) => set('title', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Situação">
          {(id) => (
            <SelectInput
              id={id}
              value={form.status}
              onChange={(status) => set('status', status)}
              options={options(INFLUENCER_CONTRACT_STATUS_LABELS)}
            />
          )}
        </FormField>
        <FormField label="Comissão (%)" hint="Vazio = comissão padrão do influenciador.">
          {(id) => (
            <input
              id={id}
              inputMode="decimal"
              className={INPUT_CLASS}
              value={form.commission}
              onChange={(event) => set('commission', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Início">
          {(id) => (
            <input
              id={id}
              type="date"
              required
              className={INPUT_CLASS}
              value={form.startsOn}
              onChange={(event) => set('startsOn', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Fim (opcional)">
          {(id) => (
            <input
              id={id}
              type="date"
              className={INPUT_CLASS}
              value={form.endsOn}
              onChange={(event) => set('endsOn', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Cachê fixo (R$)" hint="Valor combinado além da comissão.">
          {(id) => (
            <input
              id={id}
              inputMode="decimal"
              className={INPUT_CLASS}
              value={form.fixedFee}
              placeholder="0,00"
              onChange={(event) => set('fixedFee', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Link do contrato assinado" hint="Clicksign, DocuSign, Google Drive…">
          {(id) => (
            <input
              id={id}
              type="url"
              className={INPUT_CLASS}
              value={form.documentUrl}
              placeholder="https://"
              onChange={(event) => set('documentUrl', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Condições de pagamento" className="sm:col-span-2">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              value={form.paymentTerms}
              placeholder="Ex.: comissão paga todo dia 10, via Pix, sobre o mês anterior"
              onChange={(event) => set('paymentTerms', event.target.value)}
            />
          )}
        </FormField>
      </FormGrid>

      <fieldset className="grid gap-2">
        <legend className="text-xs font-semibold">Entregas combinadas</legend>
        {form.deliverables.map((item, index) => (
          <div
            key={item.id}
            className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
          >
            <SelectInput
              id={`tipo-${item.id}`}
              value={item.kind}
              onChange={(kind: DeliverableKind) => setItem(index, { kind })}
              options={options(DELIVERABLE_KIND_LABELS)}
            />
            <input
              aria-label="Descrição da entrega"
              className={INPUT_CLASS}
              value={item.description}
              placeholder="Ex.: 3 stories com o link na semana do lançamento"
              onChange={(event) => setItem(index, { description: event.target.value })}
            />
            <input
              aria-label="Prazo"
              type="date"
              className={INPUT_CLASS}
              value={item.dueOn ?? ''}
              onChange={(event) => setItem(index, { dueOn: event.target.value || null })}
            />
            <SelectInput
              id={`status-${item.id}`}
              value={item.status}
              onChange={(status: DeliverableStatus) => setItem(index, { status })}
              options={options(DELIVERABLE_STATUS_LABELS)}
            />
            <Button
              type="button"
              variant="ghost"
              className="size-11"
              aria-label="Remover entrega"
              onClick={() =>
                set(
                  'deliverables',
                  form.deliverables.filter((_, i) => i !== index),
                )
              }
            >
              <Trash2 aria-hidden="true" />
            </Button>
            <input
              aria-label="Link da publicação"
              type="url"
              className={`${INPUT_CLASS} sm:col-span-5`}
              value={item.url ?? ''}
              placeholder="Link da publicação (quando entregue)"
              onChange={(event) => setItem(index, { url: event.target.value })}
            />
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="h-9 w-fit"
          onClick={() => set('deliverables', [...form.deliverables, newDeliverable()])}
        >
          <Plus aria-hidden="true" /> Adicionar entrega
        </Button>
      </fieldset>

      <FormField label="Observações">
        {(id) => (
          <textarea
            id={id}
            className={`${INPUT_CLASS} min-h-20 py-2`}
            value={form.notes}
            onChange={(event) => set('notes', event.target.value)}
          />
        )}
      </FormField>
    </FormDialog>
  );
}

export function PayoutFormDialog({
  open,
  onOpenChange,
  influencerId,
  suggestedCents,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  influencerId: string;
  suggestedCents: number;
  onSaved: OnSaved;
}) {
  const action = useAction();
  const [form, setForm] = useState({ periodStart: '', periodEnd: '', amount: '', notes: '' });
  useEffect(() => {
    if (!open) return;
    action.setError('');
    const end = todayIso();
    setForm({
      periodStart: `${end.slice(0, 8)}01`,
      periodEnd: end,
      amount: suggestedCents > 0 ? centsToMoneyText(suggestedCents) : '',
      notes: '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, suggestedCents]);
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Registrar comissão a pagar"
      description="O valor sugerido é o saldo de comissão ainda não paga. Ajuste se o combinado for outro."
      submitLabel="Registrar"
      pending={action.pending}
      error={action.error}
      onSubmit={() => {
        const amountCents = parseMoneyToCents(form.amount);
        if (!amountCents || amountCents <= 0) {
          action.setError('Informe o valor.');
          return;
        }
        void action
          .run(async () =>
            onSaved(
              await createPayout(influencerId, {
                periodStart: form.periodStart,
                periodEnd: form.periodEnd,
                amountCents,
                notes: form.notes,
              }),
            ),
          )
          .then((ok) => ok && onOpenChange(false));
      }}
    >
      <FormGrid className="sm:grid-cols-3">
        <FormField label="De">
          {(id) => (
            <input
              id={id}
              type="date"
              required
              className={INPUT_CLASS}
              value={form.periodStart}
              onChange={(event) => setForm((c) => ({ ...c, periodStart: event.target.value }))}
            />
          )}
        </FormField>
        <FormField label="Até">
          {(id) => (
            <input
              id={id}
              type="date"
              required
              className={INPUT_CLASS}
              value={form.periodEnd}
              onChange={(event) => setForm((c) => ({ ...c, periodEnd: event.target.value }))}
            />
          )}
        </FormField>
        <FormField label="Valor (R$)">
          {(id) => (
            <input
              id={id}
              inputMode="decimal"
              required
              className={INPUT_CLASS}
              value={form.amount}
              onChange={(event) => setForm((c) => ({ ...c, amount: event.target.value }))}
            />
          )}
        </FormField>
      </FormGrid>
      <FormField label="Observação (opcional)">
        {(id) => (
          <input
            id={id}
            className={INPUT_CLASS}
            value={form.notes}
            onChange={(event) => setForm((c) => ({ ...c, notes: event.target.value }))}
          />
        )}
      </FormField>
    </FormDialog>
  );
}

export function PayDialog({
  payoutId,
  onOpenChange,
  onSaved,
}: {
  payoutId: string | null;
  onOpenChange: (open: boolean) => void;
  onSaved: OnSaved;
}) {
  const action = useAction();
  const [paidOn, setPaidOn] = useState(todayIso());
  const [reference, setReference] = useState('');
  return (
    <FormDialog
      open={payoutId !== null}
      onOpenChange={onOpenChange}
      title="Marcar comissão como paga"
      submitLabel="Confirmar pagamento"
      pending={action.pending}
      error={action.error}
      onSubmit={() => {
        if (!payoutId) return;
        void action
          .run(async () => onSaved(await payPayout(payoutId, { paidOn, reference })))
          .then((ok) => ok && onOpenChange(false));
      }}
    >
      <FormGrid>
        <FormField label="Pago em">
          {(id) => (
            <input
              id={id}
              type="date"
              required
              className={INPUT_CLASS}
              value={paidOn}
              onChange={(event) => setPaidOn(event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Comprovante (opcional)" hint="Ex.: id do Pix">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
          )}
        </FormField>
      </FormGrid>
    </FormDialog>
  );
}

export function fillTemplate(text: string, influencer: InfluencerDetail, siteUrl: string): string {
  const firstName = influencer.name.split(/\s+/)[0] ?? influencer.name;
  const link = `${siteUrl.replace(/\/+$/, '')}/?ref=${influencer.referralCode}`;
  const coupon = influencer.activeCoupons[0] ?? '(cupom a definir)';
  const commission = `${String(influencer.defaultCommissionPercent).replace('.', ',')}%`;
  return text
    .replace(/\{\{nome\}\}/g, firstName)
    .replace(/\{\{link\}\}/g, link)
    .replace(/\{\{cupom\}\}/g, coupon)
    .replace(/\{\{comissao\}\}/g, commission);
}

export function EmailComposerDialog({
  open,
  onOpenChange,
  influencer,
  siteUrl,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  influencer: InfluencerDetail;
  siteUrl: string;
  onSaved: OnSaved;
}) {
  const action = useAction();
  const [template, setTemplate] = useState<string>(INFLUENCER_EMAIL_TEMPLATES[0].id);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  useEffect(() => {
    if (!open) return;
    action.setError('');
    const chosen = INFLUENCER_EMAIL_TEMPLATES.find((item) => item.id === template);
    if (chosen) {
      setSubject(fillTemplate(chosen.subject, influencer, siteUrl));
      setBody(fillTemplate(chosen.body, influencer, siteUrl));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, template]);
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      wide
      title={`E-mail para ${influencer.name}`}
      description={`Vai para ${influencer.email ?? '—'}. Revise o texto antes de enviar.`}
      submitLabel="Enviar e-mail"
      pending={action.pending}
      error={action.error}
      onSubmit={() => {
        void action
          .run(async () => onSaved(await sendInfluencerEmail(influencer.id, { subject, body })))
          .then((ok) => ok && onOpenChange(false));
      }}
    >
      <FormField label="Modelo">
        {(id) => (
          <SelectInput
            id={id}
            value={template}
            onChange={setTemplate}
            options={INFLUENCER_EMAIL_TEMPLATES.map((item) => ({
              value: item.id,
              label: item.label,
            }))}
          />
        )}
      </FormField>
      <FormField label="Assunto">
        {(id) => (
          <input
            id={id}
            required
            className={INPUT_CLASS}
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
          />
        )}
      </FormField>
      <FormField label="Mensagem">
        {(id) => (
          <textarea
            id={id}
            required
            className={`${INPUT_CLASS} min-h-64 py-2 leading-relaxed`}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        )}
      </FormField>
    </FormDialog>
  );
}
