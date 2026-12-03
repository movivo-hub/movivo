'use client';

import {
  Download,
  FileUp,
  Handshake,
  Pencil,
  Search,
  Trash2,
  UserMinus,
  Users,
} from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import {
  COMPANY_DOCUMENT_CATEGORY_LABELS,
  type CompanyDocument,
  type CompanyDocumentCategory,
  type PartnerPerson,
  type PartnersDashboard as PartnersData,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { getPartnerDistribution } from '@/lib/control-center-api';
import { companyDocumentDownloadUrl, deleteCompanyDocument } from '@/lib/partners-api';
import { cn } from '@/lib/utils';

import { StatusBadge } from '../control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from '../control-center-ui';
import {
  FormDialog,
  INPUT_CLASS,
  parseMoneyToCents,
  SelectInput,
  useAction,
} from '../marketing/form-ui';
import {
  BarList,
  KpiStrip,
  MarketingSkeleton,
  Notice,
  Panel,
  PanelGrid,
  PanelTabs,
} from '../marketing/marketing-ui';
import { count, DataTable, money, shortDay, type Column } from '../finance/finance-ui';
import {
  CompositionDialog,
  DocumentDialog,
  formatBytes,
  PersonDialog,
  share,
} from './partner-forms';

const DAY = 86_400_000;

function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / DAY);
}

export function PartnersDashboard({ canWrite = false }: { canWrite?: boolean }) {
  const load = useCallback((signal?: AbortSignal) => getPartnerDistribution(signal), []);
  const state = useControlCenterResource(load);
  const [composition, setComposition] = useState<{ open: boolean; remove: string | null }>({
    open: false,
    remove: null,
  });
  const [editing, setEditing] = useState<PartnerPerson | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<CompanyDocument | null>(null);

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
  const refresh = () => void state.refresh();
  const current = data.people.filter((person) => person.shareBasisPoints > 0);

  return (
    <div>
      <SectorHeader
        title="Sócios"
        icon={Handshake}
        meta={meta}
        refreshing={state.loading}
        onRefresh={refresh}
      />
      {state.error ? (
        <Notice tone="warning" title="A última atualização falhou">
          {state.error}
        </Notice>
      ) : null}

      <Summary data={data} />

      <PanelGrid>
        <Panel
          title="Composição atual"
          description={
            data.currentValidFrom
              ? `Vale desde ${shortDay(data.currentValidFrom)}. A soma é sempre 100%.`
              : 'Nenhuma composição cadastrada.'
          }
          actions={
            canWrite ? (
              <Button
                type="button"
                className="h-9"
                onClick={() => setComposition({ open: true, remove: null })}
              >
                <Users aria-hidden="true" /> Alterar composição
              </Button>
            ) : undefined
          }
        >
          <BarList
            valueLabel="Participação"
            emptyText="Nenhum sócio cadastrado."
            max={10_000}
            format={(value) => share(value ?? 0)}
            rows={current.map((person) => ({
              key: person.id,
              label: person.name,
              value: person.shareBasisPoints,
              secondary: person.role ?? undefined,
            }))}
          />
          <p className="mt-3 flex items-center justify-between border-t border-border pt-3 text-xs">
            <span className="font-semibold">Total</span>
            <span
              className={cn(
                'font-mono font-semibold',
                data.totalBasisPoints === 10_000 ? 'text-foreground' : 'text-[#b4441f]',
              )}
            >
              {share(data.totalBasisPoints)}
            </span>
          </p>
        </Panel>
        <Simulator data={data} />
      </PanelGrid>

      <Panel
        className="mt-4"
        title="Quem são os sócios"
        description="Função, contato, documento e quanto da participação cada um já conquistou."
      >
        <PeopleTable
          people={current}
          canWrite={canWrite}
          onEdit={setEditing}
          onRemove={(person) => setComposition({ open: true, remove: person.id })}
        />
        {data.people.length > current.length ? (
          <FormerPartners
            people={data.people.filter((person) => person.shareBasisPoints === 0)}
            canWrite={canWrite}
            onEdit={setEditing}
          />
        ) : null}
      </Panel>

      <PanelGrid>
        <Vesting people={current} />
        <History history={data.history} />
      </PanelGrid>

      <Documents
        data={data}
        canWrite={canWrite}
        onUpload={() => setUploading(true)}
        onDelete={setDeleting}
      />

      <CompositionDialog
        open={composition.open}
        removePersonId={composition.remove}
        onOpenChange={(open) => setComposition((value) => ({ ...value, open }))}
        data={data}
        onSaved={refresh}
      />
      <PersonDialog
        person={editing}
        onOpenChange={(open) => (open ? null : setEditing(null))}
        onSaved={refresh}
      />
      <DocumentDialog
        open={uploading}
        onOpenChange={setUploading}
        people={data.people}
        onSaved={refresh}
      />
      <DeleteDocumentDialog
        document={deleting}
        onClose={() => setDeleting(null)}
        onSaved={refresh}
      />
    </div>
  );
}

function Summary({ data }: { data: PartnersData }) {
  const current = data.people.filter((person) => person.shareBasisPoints > 0);
  const top = current[0];
  const withVesting = current.filter((person) => person.vesting).length;
  const expiring = data.documents.filter(
    (doc) => doc.expiresOn && daysUntil(doc.expiresOn, data.today) <= 30,
  ).length;
  return (
    <KpiStrip
      label="Resumo da sociedade"
      items={[
        {
          id: 'partners',
          label: 'Sócios',
          value: count(current.length),
          hint: data.currentValidFrom
            ? `Composição desde ${shortDay(data.currentValidFrom)}`
            : 'Nenhuma composição',
        },
        {
          id: 'top',
          label: 'Maior participação',
          value: top ? share(top.shareBasisPoints) : '—',
          hint: top?.name ?? 'Sem sócios',
        },
        {
          id: 'vesting',
          label: 'Com vesting',
          value: `${count(withVesting)} de ${count(current.length)}`,
          hint: withVesting
            ? 'Participação conquistada com o tempo'
            : 'Nenhum sócio com vesting cadastrado',
        },
        {
          id: 'documents',
          label: 'Documentos guardados',
          value: count(data.documents.length),
          hint: expiring
            ? `${count(expiring)} vencido(s) ou vencendo em 30 dias`
            : 'Nenhum vencendo nos próximos 30 dias',
        },
      ]}
    />
  );
}

type Base = 'lastMonth' | 'yearToDate' | 'last12Months' | 'custom';

function Simulator({ data }: { data: PartnersData }) {
  const [base, setBase] = useState<Base>('lastMonth');
  const [custom, setCustom] = useState('');
  const [reserve, setReserve] = useState('30');
  const current = data.people.filter((person) => person.shareBasisPoints > 0);

  const reference =
    base === 'custom'
      ? { label: 'valor informado', resultCents: parseMoneyToCents(custom) ?? 0 }
      : data.results[base];
  const reservePercent = Math.min(100, Math.max(0, Number(reserve.replace(',', '.')) || 0));
  const distributable = Math.max(0, Math.round(reference.resultCents * (1 - reservePercent / 100)));

  return (
    <Panel
      title="Simulador de distribuição"
      description="Quanto caberia a cada sócio se parte do resultado fosse distribuída. É uma conta de referência."
    >
      <div className="-mx-5 -mt-1 mb-4 border-b border-border px-4 pb-3">
        <PanelTabs<Base>
          label="Base do cálculo"
          value={base}
          onChange={setBase}
          tabs={[
            { id: 'lastMonth', label: 'Mês passado' },
            { id: 'yearToDate', label: 'No ano' },
            { id: 'last12Months', label: '12 meses' },
            { id: 'custom', label: 'Outro valor' },
          ]}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {base === 'custom' ? (
          <label className="grid gap-1.5 text-xs font-semibold">
            Valor a considerar (R$)
            <input
              className={INPUT_CLASS}
              inputMode="decimal"
              placeholder="0,00"
              value={custom}
              onChange={(event) => setCustom(event.target.value)}
            />
          </label>
        ) : (
          <div className="grid gap-1.5">
            <span className="text-xs font-semibold">Resultado de {reference.label}</span>
            <span
              className={cn(
                'flex min-h-11 items-center rounded-xl bg-secondary/60 px-3 font-mono text-sm font-semibold',
                reference.resultCents < 0 && 'text-[#b4441f] dark:text-coral',
              )}
            >
              {money(reference.resultCents)}
            </span>
          </div>
        )}
        <label className="grid gap-1.5 text-xs font-semibold">
          Guardar para o caixa (%)
          <input
            className={INPUT_CLASS}
            inputMode="decimal"
            value={reserve}
            onChange={(event) => setReserve(event.target.value)}
          />
        </label>
      </div>

      {reference.resultCents <= 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
          Não há lucro para distribuir nesse período.
        </p>
      ) : (
        <div className="mt-4 divide-y divide-border rounded-xl border border-border">
          <div className="flex items-baseline justify-between gap-3 px-3 py-2.5 text-xs">
            <span className="font-semibold">Para distribuir</span>
            <span className="font-mono text-sm font-bold">{money(distributable)}</span>
          </div>
          {current.map((person) => (
            <div
              key={person.id}
              className="flex items-baseline justify-between gap-3 px-3 py-2 text-xs"
            >
              <span className="min-w-0 truncate">
                {person.name}
                <span className="ml-1 text-muted-foreground">
                  ({share(person.shareBasisPoints)})
                </span>
              </span>
              <span className="shrink-0 font-mono">
                {money(Math.round((distributable * person.shareBasisPoints) / 10_000))}
              </span>
            </div>
          ))}
        </div>
      )}
      <ul className="mt-3 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-muted-foreground">
        {data.caveats.map((caveat) => (
          <li key={caveat}>{caveat}</li>
        ))}
      </ul>
    </Panel>
  );
}

function cpf(last4: string | null): string {
  return last4 ? `•••.•••.•${last4.slice(0, 2)}-${last4.slice(2)}` : 'Não informado';
}

function VestingBar({ person }: { person: PartnerPerson }) {
  if (!person.vesting) return <span className="text-xs text-muted-foreground">Integral</span>;
  const { vestedPercent, status } = person.vesting;
  const label =
    status === 'NOT_STARTED'
      ? 'Ainda não começou'
      : status === 'IN_CLIFF'
        ? 'Em carência'
        : status === 'FULLY_VESTED'
          ? 'Conquistado'
          : `${vestedPercent.toLocaleString('pt-BR')}% conquistado`;
  return (
    <div className="grid gap-1">
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`Vesting de ${person.name}: ${label}`}
      >
        <div
          className="h-full rounded-full bg-[#0a7d52] dark:bg-verde-pulso"
          style={{ width: `${Math.min(100, vestedPercent)}%` }}
        />
      </div>
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </div>
  );
}

function PeopleTable({
  people,
  canWrite,
  onEdit,
  onRemove,
}: {
  people: readonly PartnerPerson[];
  canWrite: boolean;
  onEdit: (person: PartnerPerson) => void;
  onRemove: (person: PartnerPerson) => void;
}) {
  const columns: Column<PartnerPerson>[] = [
    {
      key: 'name',
      label: 'Sócio',
      width: '24%',
      render: (person) => (
        <>
          <span className="block truncate font-medium">{person.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {person.role ?? 'Função não informada'}
          </span>
        </>
      ),
    },
    {
      key: 'share',
      label: 'Participação',
      width: '11%',
      align: 'right',
      render: (person) => share(person.shareBasisPoints),
    },
    {
      key: 'contact',
      label: 'Contato',
      width: '21%',
      render: (person) => (
        <span className="block text-xs">
          <span className="block truncate">{person.email ?? 'Sem e-mail'}</span>
          <span className="block truncate text-muted-foreground">
            {person.phone ?? 'Sem telefone'}
          </span>
        </span>
      ),
    },
    {
      key: 'document',
      label: 'CPF',
      width: '13%',
      render: (person) => <span className="font-mono text-xs">{cpf(person.documentLast4)}</span>,
    },
    {
      key: 'since',
      label: 'Desde',
      width: '10%',
      render: (person) => <span className="text-xs">{shortDay(person.joinedOn)}</span>,
    },
    {
      key: 'vesting',
      label: 'Vesting',
      width: '12%',
      render: (person) => <VestingBar person={person} />,
    },
    {
      key: 'actions',
      label: 'Ações',
      width: '9%',
      align: 'center',
      render: (person) =>
        canWrite ? (
          <div className="flex items-center justify-center gap-1">
            <Button
              type="button"
              variant="ghost"
              className="size-8 p-0"
              aria-label={`Editar dados de ${person.name}`}
              title="Editar dados"
              onClick={() => onEdit(person)}
            >
              <Pencil aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="size-8 p-0 text-[#b4441f] dark:text-coral"
              aria-label={`Remover ${person.name} da sociedade`}
              title="Remover da sociedade"
              onClick={() => onRemove(person)}
            >
              <UserMinus aria-hidden="true" />
            </Button>
          </div>
        ) : (
          '—'
        ),
    },
  ];
  return (
    <DataTable
      label="Sócios atuais"
      columns={columns}
      rows={people}
      rowKey={(person) => person.id}
      empty="Nenhum sócio na composição atual."
      minWidth="min-w-[56rem]"
    />
  );
}

function FormerPartners({
  people,
  canWrite,
  onEdit,
}: {
  people: readonly PartnerPerson[];
  canWrite: boolean;
  onEdit: (person: PartnerPerson) => void;
}) {
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs font-semibold text-muted-foreground">Ex-sócios</p>
      <ul className="flex flex-wrap gap-2">
        {people.map((person) => (
          <li key={person.id}>
            <button
              type="button"
              disabled={!canWrite}
              onClick={() => onEdit(person)}
              className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors enabled:hover:bg-muted/50"
            >
              {person.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Vesting({ people }: { people: readonly PartnerPerson[] }) {
  const configured = people.filter((person) => person.vesting);
  return (
    <Panel
      title="Vesting"
      description="Quanto da participação cada sócio já conquistou com o tempo."
    >
      {configured.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">
          Nenhum sócio com vesting cadastrado. Para definir, edite o sócio e informe início,
          carência e prazo total.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {configured.map((person) => {
            const vesting = person.vesting;
            if (!vesting) return null;
            return (
              <li key={person.id} className="grid gap-2 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-label font-medium">{person.name}</span>
                  <span className="shrink-0 font-mono text-xs">
                    {share(vesting.vestedBasisPoints)} de {share(person.shareBasisPoints)}
                  </span>
                </div>
                <VestingBar person={person} />
                <p className="text-[11px] text-muted-foreground">
                  Carência até {shortDay(vesting.cliffDate)} · integral em{' '}
                  {shortDay(vesting.fullDate)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function History({ history }: { history: PartnersData['history'] }) {
  return (
    <Panel
      title="Histórico de mudanças"
      description="Cada composição, quando valeu, quem mudou e por quê."
    >
      <ol className="relative space-y-4 border-l border-border pl-5">
        {history.map((entry, index) => {
          const previous = history[index + 1];
          const before = new Map(
            (previous?.partners ?? []).map((item) => [
              item.personId ?? item.name,
              item.shareBasisPoints,
            ]),
          );
          return (
            <li key={entry.validFrom} className="relative">
              <span
                aria-hidden="true"
                className={cn(
                  'absolute -left-[1.6rem] top-1 size-2.5 rounded-full border-2 border-card',
                  entry.validTo ? 'bg-muted-foreground' : 'bg-[#0a7d52] dark:bg-verde-pulso',
                )}
              />
              <p className="flex flex-wrap items-center gap-2 text-label font-semibold">
                {shortDay(entry.validFrom)}
                {entry.validTo ? (
                  <span className="text-xs font-normal text-muted-foreground">
                    até {shortDay(entry.validTo)}
                  </span>
                ) : (
                  <StatusBadge tone="positive">Atual</StatusBadge>
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                {entry.reason ?? 'Sem motivo registrado'}
                {entry.createdByName ? ` · por ${entry.createdByName}` : ''}
              </p>
              <ul className="mt-1.5 grid gap-0.5 text-xs">
                {entry.partners.map((item) => {
                  const old = before.get(item.personId ?? item.name);
                  return (
                    <li
                      key={`${item.personId}-${item.name}`}
                      className="flex justify-between gap-3"
                    >
                      <span className="truncate">{item.name}</span>
                      <span className="shrink-0 font-mono">
                        {previous && old !== item.shareBasisPoints
                          ? `${old === undefined ? 'entrou' : share(old)} → `
                          : ''}
                        {share(item.shareBasisPoints)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

type CategoryFilter = 'ALL' | CompanyDocumentCategory;

function Documents({
  data,
  canWrite,
  onUpload,
  onDelete,
}: {
  data: PartnersData;
  canWrite: boolean;
  onUpload: () => void;
  onDelete: (document: CompanyDocument) => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('ALL');
  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    return data.documents.filter(
      (doc) =>
        (category === 'ALL' || doc.category === category) &&
        (!text ||
          doc.title.toLowerCase().includes(text) ||
          doc.fileName.toLowerCase().includes(text) ||
          (doc.description ?? '').toLowerCase().includes(text)),
    );
  }, [data.documents, query, category]);

  const expiry = (doc: CompanyDocument) => {
    if (!doc.expiresOn) return <span className="text-xs text-muted-foreground">Não vence</span>;
    const days = daysUntil(doc.expiresOn, data.today);
    return (
      <span className="grid gap-0.5 text-xs">
        {shortDay(doc.expiresOn)}
        {days < 0 ? (
          <StatusBadge tone="attention">Vencido</StatusBadge>
        ) : days <= 30 ? (
          <StatusBadge tone="neutral">
            {days === 0 ? 'Vence hoje' : `Vence em ${days} dias`}
          </StatusBadge>
        ) : null}
      </span>
    );
  };

  const columns: Column<CompanyDocument>[] = [
    {
      key: 'title',
      label: 'Documento',
      width: '27%',
      render: (doc) => (
        <>
          <span className="block truncate font-medium" title={doc.title}>
            {doc.title}
          </span>
          <span className="block truncate text-xs text-muted-foreground" title={doc.fileName}>
            {doc.fileName} · {formatBytes(doc.sizeBytes)}
          </span>
        </>
      ),
    },
    {
      key: 'category',
      label: 'Categoria',
      width: '17%',
      render: (doc) => (
        <span className="text-xs">{COMPANY_DOCUMENT_CATEGORY_LABELS[doc.category]}</span>
      ),
    },
    {
      key: 'owner',
      label: 'De quem',
      width: '14%',
      render: (doc) => (
        <span className="block truncate text-xs">{doc.personName ?? 'Empresa'}</span>
      ),
    },
    {
      key: 'date',
      label: 'Data',
      width: '10%',
      render: (doc) => <span className="text-xs">{shortDay(doc.documentDate)}</span>,
    },
    { key: 'expires', label: 'Validade', width: '13%', render: expiry },
    {
      key: 'actions',
      label: 'Ações',
      width: '19%',
      align: 'center',
      render: (doc) => (
        <div className="flex flex-wrap items-center justify-center gap-1">
          <Button asChild variant="ghost" className="h-8 px-2 text-xs">
            <a href={companyDocumentDownloadUrl(doc.id)} download={doc.fileName}>
              <Download aria-hidden="true" /> Baixar
            </a>
          </Button>
          {canWrite ? (
            <Button
              type="button"
              variant="ghost"
              className="size-8 p-0 text-[#b4441f] dark:text-coral"
              aria-label={`Excluir documento ${doc.title}`}
              title="Excluir"
              onClick={() => onDelete(doc)}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <Panel
      className="mt-4"
      title="Documentos da empresa"
      description="Contrato social, acordo de sócios, certidões, contratos e documentos dos sócios, guardados num só lugar e cifrados."
      actions={
        canWrite ? (
          <Button type="button" className="h-9" onClick={onUpload}>
            <FileUp aria-hidden="true" /> Enviar documento
          </Button>
        ) : undefined
      }
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_16rem]">
        <label className="relative">
          <span className="sr-only">Buscar documento</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            className={cn(INPUT_CLASS, 'pl-9')}
            placeholder="Buscar por nome ou arquivo"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <SelectInput<CategoryFilter>
          id="filtro-categoria-documento"
          ariaLabel="Categoria do documento"
          value={category}
          onChange={setCategory}
          options={[
            { value: 'ALL', label: 'Todas as categorias' },
            ...(
              Object.entries(COMPANY_DOCUMENT_CATEGORY_LABELS) as Array<
                [CompanyDocumentCategory, string]
              >
            ).map(([value, label]) => ({ value, label })),
          ]}
        />
      </div>
      <DataTable
        label="Documentos da empresa"
        columns={columns}
        rows={filtered}
        rowKey={(doc) => doc.id}
        empty={
          data.documents.length
            ? 'Nenhum documento com esse filtro.'
            : 'Nenhum documento guardado ainda. Comece pelo contrato social e pelo acordo de sócios.'
        }
        minWidth="min-w-[52rem]"
      />
    </Panel>
  );
}

function DeleteDocumentDialog({
  document,
  onClose,
  onSaved,
}: {
  document: CompanyDocument | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  return (
    <FormDialog
      open={document !== null}
      onOpenChange={(open) => (open ? null : onClose())}
      title="Excluir documento"
      description={`O arquivo “${document?.title ?? ''}” será apagado e não poderá ser baixado de novo. O registro de quem enviou e excluiu fica no histórico de auditoria.`}
      submitLabel="Excluir"
      destructive
      pending={action.pending}
      error={action.error}
      onSubmit={() =>
        void action
          .run(() => deleteCompanyDocument(document?.id ?? ''))
          .then((ok) => {
            if (ok) {
              onClose();
              onSaved();
            }
          })
      }
    >
      {null}
    </FormDialog>
  );
}
