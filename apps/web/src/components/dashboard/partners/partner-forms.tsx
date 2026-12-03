'use client';

import { FileUp, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  COMPANY_DOCUMENT_CATEGORY_LABELS,
  COMPANY_DOCUMENT_EXTENSIONS,
  MAX_COMPANY_DOCUMENT_BYTES,
  TOTAL_SHARE_BASIS_POINTS,
  type CompanyDocumentCategory,
  type PartnerPerson,
  type PartnersDashboard,
} from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { replacePartners, updatePartnerPerson, uploadCompanyDocument } from '@/lib/partners-api';
import { maskCpf } from '@/lib/cpf-mask';
import { maskBrazilianPhone } from '@/lib/phone-mask';
import { cn } from '@/lib/utils';

import {
  FormDialog,
  FormField,
  FormGrid,
  INPUT_CLASS,
  parseDecimal,
  SelectInput,
  useAction,
} from '../marketing/form-ui';
import { shortDay } from '../finance/finance-ui';

const percentFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

export function share(basisPoints: number): string {
  return `${percentFormat.format(basisPoints / 100)}%`;
}

function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

interface Row {
  key: string;
  personId: string;
  name: string;
  percent: string;
}

const NEW = '__novo__';
let rowSeq = 0;
const nextKey = () => `linha-${++rowSeq}`;

export function CompositionDialog({
  open,
  onOpenChange,
  data,
  removePersonId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: PartnersDashboard;
  removePersonId?: string | null;
  onSaved: () => void;
}) {
  const [mode, setMode] = useState<'CHANGE' | 'CORRECTION'>('CHANGE');
  const [validFrom, setValidFrom] = useState(today());
  const [reason, setReason] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const action = useAction();

  useEffect(() => {
    if (!open) return;
    setMode('CHANGE');
    setValidFrom(today());
    setReason(removePersonId ? 'Saída de sócio' : '');
    action.setError('');
    setRows(
      data.partners
        .filter((partner) => partner.personId !== removePersonId)
        .map((partner) => ({
          key: nextKey(),
          personId: partner.personId ?? NEW,
          name: partner.name,
          percent: percentFormat.format(partner.shareBasisPoints / 100),
        })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, removePersonId, data.partners]);

  const total = useMemo(
    () => rows.reduce((sum, row) => sum + Math.round((parseDecimal(row.percent) ?? 0) * 100), 0),
    [rows],
  );
  const closed = total === TOTAL_SHARE_BASIS_POINTS;
  const used = new Set(rows.map((row) => row.personId).filter((id) => id !== NEW));
  const set = (key: string, patch: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const submit = async () => {
    if (!closed)
      return action.setError(`As participações somam ${share(total)}. Precisam somar 100%.`);
    if (reason.trim().length < 3) return action.setError('Explique o motivo da mudança.');
    if (rows.some((row) => row.personId === NEW && !row.name.trim())) {
      return action.setError('Informe o nome do novo sócio.');
    }
    if (rows.some((row) => (parseDecimal(row.percent) ?? 0) <= 0)) {
      return action.setError('Toda participação precisa ser maior que zero. Remova quem sai.');
    }
    if (mode === 'CHANGE' && data.currentValidFrom && validFrom <= data.currentValidFrom) {
      return action.setError(
        `A nova composição precisa começar depois de ${shortDay(data.currentValidFrom)}.`,
      );
    }
    const ok = await action.run(() =>
      replacePartners({
        mode,
        validFrom: mode === 'CORRECTION' ? (data.currentValidFrom ?? today()) : validFrom,
        reason: reason.trim(),
        partners: rows.map((row) => ({
          personId: row.personId === NEW ? null : row.personId,
          name:
            row.personId === NEW
              ? row.name.trim()
              : (data.people.find((person) => person.id === row.personId)?.name ?? row.name),
          shareBasisPoints: Math.round((parseDecimal(row.percent) ?? 0) * 100),
        })),
      }),
    );
    if (ok) {
      onOpenChange(false);
      onSaved();
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={removePersonId ? 'Remover sócio da sociedade' : 'Alterar composição'}
      description="A composição é sempre a lista inteira de sócios e precisa somar 100%. Quem sai é removido da lista e a participação dele é redistribuída."
      submitLabel="Salvar composição"
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
      wide
    >
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-1.5 text-xs font-semibold">O que aconteceu?</legend>
        {(
          [
            {
              value: 'CHANGE',
              title: 'Mudança na sociedade',
              text: 'Entrada, saída ou nova divisão. A composição atual vai para o histórico.',
            },
            {
              value: 'CORRECTION',
              title: 'Corrigir a composição atual',
              text: 'O cadastro estava errado. Corrige sem criar uma nova data.',
            },
          ] as const
        ).map((option) => (
          <label
            key={option.value}
            className={cn(
              'flex cursor-pointer flex-col gap-1 rounded-xl border p-3 transition-colors',
              mode === option.value
                ? 'border-[#0a7d52] bg-emerald-500/5 dark:border-verde-pulso'
                : 'border-border hover:bg-muted/40',
            )}
          >
            <span className="flex items-center gap-2 text-label font-semibold">
              <input
                type="radio"
                name="modo-composicao"
                className="accent-[#0a7d52]"
                checked={mode === option.value}
                onChange={() => setMode(option.value)}
              />
              {option.title}
            </span>
            <span className="text-xs text-muted-foreground">{option.text}</span>
          </label>
        ))}
      </fieldset>

      <FormGrid>
        <FormField
          label="Vale a partir de"
          hint={
            mode === 'CORRECTION'
              ? `Mantém a data atual (${data.currentValidFrom ? shortDay(data.currentValidFrom) : 'sem composição'}).`
              : 'Data em que a nova divisão passa a valer.'
          }
        >
          {(id) => (
            <input
              id={id}
              type="date"
              className={INPUT_CLASS}
              disabled={mode === 'CORRECTION'}
              value={mode === 'CORRECTION' ? (data.currentValidFrom ?? '') : validFrom}
              onChange={(event) => setValidFrom(event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Motivo" hint="Fica registrado no histórico.">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              placeholder="Ex.: entrada de novo sócio"
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </FormField>
      </FormGrid>

      <div className="grid gap-2">
        <div className="hidden grid-cols-[1fr_8rem_2.5rem] gap-2 px-1 text-xs font-semibold sm:grid">
          <span>Sócio</span>
          <span>Participação (%)</span>
          <span className="sr-only">Remover</span>
        </div>
        {rows.map((row, index) => (
          <div key={row.key} className="grid gap-2 sm:grid-cols-[1fr_8rem_2.5rem]">
            <div className="grid gap-2">
              <SelectInput<string>
                id={`socio-${row.key}`}
                ariaLabel={`Sócio da linha ${index + 1}`}
                value={row.personId}
                onChange={(value) =>
                  set(row.key, {
                    personId: value,
                    name:
                      value === NEW
                        ? ''
                        : (data.people.find((person) => person.id === value)?.name ?? ''),
                  })
                }
                options={[
                  ...data.people
                    .filter((person) => person.id === row.personId || !used.has(person.id))
                    .map((person) => ({
                      value: person.id,
                      label:
                        person.shareBasisPoints > 0 ? person.name : `${person.name} (ex-sócio)`,
                    })),
                  { value: NEW, label: 'Novo sócio…' },
                ]}
              />
              {row.personId === NEW ? (
                <input
                  aria-label={`Nome do novo sócio da linha ${index + 1}`}
                  className={INPUT_CLASS}
                  placeholder="Nome completo"
                  maxLength={160}
                  value={row.name}
                  onChange={(event) => set(row.key, { name: event.target.value })}
                />
              ) : null}
            </div>
            <input
              aria-label={`Participação de ${row.name || 'novo sócio'} em porcentagem`}
              inputMode="decimal"
              className={cn(INPUT_CLASS, 'text-right font-mono')}
              value={row.percent}
              onChange={(event) => set(row.key, { percent: event.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              className="h-11 w-full px-0 text-muted-foreground hover:text-[#b4441f]"
              aria-label={`Remover ${row.name || 'esta linha'} da composição`}
              disabled={rows.length === 1}
              onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <Button
            type="button"
            variant="outline"
            className="h-9"
            onClick={() =>
              setRows((current) => [
                ...current,
                { key: nextKey(), personId: NEW, name: '', percent: '' },
              ])
            }
          >
            <Plus aria-hidden="true" /> Adicionar sócio
          </Button>
          <p
            role="status"
            className={cn(
              'rounded-lg px-3 py-1.5 font-mono text-xs font-semibold',
              closed
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'bg-coral/12 text-[#b4441f] dark:text-coral',
            )}
          >
            Total {share(total)}
            {closed
              ? ' ✓'
              : total < TOTAL_SHARE_BASIS_POINTS
                ? ` · faltam ${share(TOTAL_SHARE_BASIS_POINTS - total)}`
                : ` · passou ${share(total - TOTAL_SHARE_BASIS_POINTS)}`}
          </p>
        </div>
      </div>
    </FormDialog>
  );
}

type VestingChoice = 'NONE' | 'YES';

export function PersonDialog({
  person,
  onOpenChange,
  onSaved,
}: {
  person: PartnerPerson | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(() => emptyPerson(person));
  const [clearDocument, setClearDocument] = useState(false);
  const action = useAction();

  useEffect(() => {
    setForm(emptyPerson(person));
    setClearDocument(false);
    action.setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = async () => {
    if (!person) return;
    if (!form.name.trim()) return action.setError('Informe o nome.');
    const digits = form.document.replace(/\D/g, '');
    if (digits && digits.length !== 11) return action.setError('O CPF precisa ter 11 dígitos.');
    const cliff = form.vesting === 'YES' ? Number(form.cliff) : null;
    const totalMonths = form.vesting === 'YES' ? Number(form.total) : null;
    if (form.vesting === 'YES') {
      if (!form.vestingStart) return action.setError('Informe o início do vesting.');
      if (!Number.isInteger(totalMonths) || !totalMonths || totalMonths < 1) {
        return action.setError('Informe o prazo total do vesting em meses.');
      }
      if (!Number.isInteger(cliff) || cliff === null || cliff < 0 || cliff > totalMonths) {
        return action.setError('A carência precisa ser de 0 até o prazo total.');
      }
    }
    const ok = await action.run(() =>
      updatePartnerPerson(person.id, {
        name: form.name.trim(),
        role: form.role,
        email: form.email.trim(),
        phone: form.phone,
        ...(clearDocument ? { document: null } : digits ? { document: digits } : {}),
        joinedOn: form.joinedOn || null,
        vestingStart: form.vesting === 'YES' ? form.vestingStart : null,
        vestingCliffMonths: cliff,
        vestingTotalMonths: totalMonths,
        notes: form.notes,
      }),
    );
    if (ok) {
      onOpenChange(false);
      onSaved();
    }
  };

  return (
    <FormDialog
      open={person !== null}
      onOpenChange={onOpenChange}
      title="Dados do sócio"
      description="Contato, documento e vesting. Para mudar a participação, use “Alterar composição”."
      submitLabel="Salvar"
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
      wide
    >
      <FormGrid>
        <FormField label="Nome completo">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              maxLength={160}
              value={form.name}
              onChange={(event) => set('name', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Função na empresa" hint="Ex.: Produto e tecnologia, Marketing.">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              maxLength={160}
              value={form.role}
              onChange={(event) => set('role', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="E-mail">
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
        <FormField label="Telefone">
          {(id) => (
            <input
              id={id}
              inputMode="tel"
              className={INPUT_CLASS}
              placeholder="(11) 90000-0000"
              autoComplete="tel"
              maxLength={15}
              value={form.phone}
              onChange={(event) => set('phone', maskBrazilianPhone(event.target.value))}
            />
          )}
        </FormField>
        <FormField
          label="CPF"
          hint={
            clearDocument ? (
              'O CPF guardado será apagado ao salvar.'
            ) : person?.documentLast4 ? (
              <>
                Guardado: •••.•••.•{person.documentLast4.slice(0, 2)}-
                {person.documentLast4.slice(2)}. Deixe em branco para manter.{' '}
                <button
                  type="button"
                  className="font-semibold text-foreground underline"
                  onClick={() => setClearDocument(true)}
                >
                  Apagar CPF
                </button>
              </>
            ) : (
              'Guardado de forma cifrada; a tela mostra só o final.'
            )
          }
        >
          {(id) => (
            <input
              id={id}
              inputMode="numeric"
              autoComplete="off"
              className={INPUT_CLASS}
              placeholder="000.000.000-00"
              maxLength={14}
              disabled={clearDocument}
              value={form.document}
              onChange={(event) => set('document', maskCpf(event.target.value))}
            />
          )}
        </FormField>
        <FormField label="Na sociedade desde">
          {(id) => (
            <input
              id={id}
              type="date"
              className={INPUT_CLASS}
              value={form.joinedOn}
              onChange={(event) => set('joinedOn', event.target.value)}
            />
          )}
        </FormField>
      </FormGrid>

      <div className="rounded-xl border border-border p-4">
        <p className="text-label font-semibold">Vesting</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          A participação é conquistada aos poucos: nada antes da carência, depois um pouco por mês
          até o prazo total. O mais comum é 12 meses de carência e 48 meses no total.
        </p>
        <FormGrid className="mt-4">
          <FormField label="Tem vesting?">
            {(id) => (
              <SelectInput<VestingChoice>
                id={id}
                value={form.vesting}
                onChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    vesting: value,
                    vestingStart: current.vestingStart || current.joinedOn || today(),
                    cliff: current.cliff || '12',
                    total: current.total || '48',
                  }))
                }
                options={[
                  { value: 'NONE', label: 'Não, participação já é integral' },
                  { value: 'YES', label: 'Sim, conquistada com o tempo' },
                ]}
              />
            )}
          </FormField>
          <FormField label="Início do vesting">
            {(id) => (
              <input
                id={id}
                type="date"
                className={INPUT_CLASS}
                disabled={form.vesting === 'NONE'}
                value={form.vestingStart}
                onChange={(event) => set('vestingStart', event.target.value)}
              />
            )}
          </FormField>
          <FormField label="Carência (meses)" hint="Antes disso, nada é conquistado.">
            {(id) => (
              <input
                id={id}
                inputMode="numeric"
                className={INPUT_CLASS}
                disabled={form.vesting === 'NONE'}
                value={form.cliff}
                onChange={(event) => set('cliff', event.target.value.replace(/\D/g, ''))}
              />
            )}
          </FormField>
          <FormField label="Prazo total (meses)" hint="Ao fim, a participação é integral.">
            {(id) => (
              <input
                id={id}
                inputMode="numeric"
                className={INPUT_CLASS}
                disabled={form.vesting === 'NONE'}
                value={form.total}
                onChange={(event) => set('total', event.target.value.replace(/\D/g, ''))}
              />
            )}
          </FormField>
        </FormGrid>
      </div>

      <FormField label="Observações">
        {(id) => (
          <textarea
            id={id}
            className={`${INPUT_CLASS} min-h-20 py-2`}
            maxLength={1000}
            value={form.notes}
            onChange={(event) => set('notes', event.target.value)}
          />
        )}
      </FormField>
    </FormDialog>
  );
}

function emptyPerson(person: PartnerPerson | null) {
  return {
    name: person?.name ?? '',
    role: person?.role ?? '',
    email: person?.email ?? '',
    phone: maskBrazilianPhone(person?.phone ?? ''),
    document: '',
    joinedOn: person?.joinedOn ?? '',
    vesting: (person?.vestingStart ? 'YES' : 'NONE') as VestingChoice,
    vestingStart: person?.vestingStart ?? '',
    cliff: person?.vestingCliffMonths != null ? String(person.vestingCliffMonths) : '',
    total: person?.vestingTotalMonths != null ? String(person.vestingTotalMonths) : '',
    notes: person?.notes ?? '',
  };
}

const ACCEPT = COMPANY_DOCUMENT_EXTENSIONS.map((extension) => `.${extension}`).join(',');

export function DocumentDialog({
  open,
  onOpenChange,
  people,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  people: readonly PartnerPerson[];
  onSaved: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    title: '',
    category: 'CONTRATO_SOCIAL' as CompanyDocumentCategory,
    personId: '',
    documentDate: '',
    expiresOn: '',
    description: '',
  });
  const action = useAction();
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setForm({
      title: '',
      category: 'CONTRATO_SOCIAL',
      personId: '',
      documentDate: '',
      expiresOn: '',
      description: '',
    });
    action.setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = (picked: File | null) => {
    setFile(picked);
    if (picked && !form.title) set('title', picked.name.replace(/\.[^.]+$/, ''));
  };

  const submit = async () => {
    if (!file) return action.setError('Escolha o arquivo.');
    if (file.size > MAX_COMPANY_DOCUMENT_BYTES) return action.setError('O arquivo passa de 20 MB.');
    if (!form.title.trim()) return action.setError('Dê um nome ao documento.');
    const body = new FormData();
    body.set('file', file);
    body.set('title', form.title.trim());
    body.set('category', form.category);
    if (form.personId) body.set('personId', form.personId);
    if (form.documentDate) body.set('documentDate', form.documentDate);
    if (form.expiresOn) body.set('expiresOn', form.expiresOn);
    if (form.description.trim()) body.set('description', form.description.trim());
    const ok = await action.run(() => uploadCompanyDocument(body));
    if (ok) {
      onOpenChange(false);
      onSaved();
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Enviar documento"
      description="O arquivo fica guardado de forma cifrada e só quem administra a empresa consegue baixar."
      submitLabel="Guardar documento"
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
      wide
    >
      <label
        className={cn(
          'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-6 text-center transition-colors hover:bg-muted/40',
          file && 'border-[#0a7d52] dark:border-verde-pulso',
        )}
      >
        <FileUp aria-hidden="true" className="size-5 text-muted-foreground" />
        <span className="text-label font-semibold">{file ? file.name : 'Escolher arquivo'}</span>
        <span className="text-xs text-muted-foreground">
          {file
            ? `${formatBytes(file.size)} · clique para trocar`
            : 'PDF, Word, Excel, imagem, texto ou ZIP, até 20 MB'}
        </span>
        <input
          type="file"
          className="sr-only"
          aria-label="Arquivo do documento"
          accept={ACCEPT}
          onChange={(event) => pick(event.target.files?.[0] ?? null)}
        />
      </label>
      <FormGrid>
        <FormField label="Nome do documento">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              maxLength={200}
              placeholder="Ex.: Contrato social consolidado"
              value={form.title}
              onChange={(event) => set('title', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Categoria">
          {(id) => (
            <SelectInput<CompanyDocumentCategory>
              id={id}
              value={form.category}
              onChange={(value) => set('category', value)}
              options={(
                Object.entries(COMPANY_DOCUMENT_CATEGORY_LABELS) as Array<
                  [CompanyDocumentCategory, string]
                >
              ).map(([value, label]) => ({ value, label }))}
            />
          )}
        </FormField>
        <FormField label="Data do documento" hint="Data de assinatura ou emissão.">
          {(id) => (
            <input
              id={id}
              type="date"
              className={INPUT_CLASS}
              value={form.documentDate}
              onChange={(event) => set('documentDate', event.target.value)}
            />
          )}
        </FormField>
        <FormField
          label="Vence em (opcional)"
          hint="Certidões e contratos: avisamos antes de vencer."
        >
          {(id) => (
            <input
              id={id}
              type="date"
              className={INPUT_CLASS}
              value={form.expiresOn}
              onChange={(event) => set('expiresOn', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="É de um sócio? (opcional)">
          {(id) => (
            <SelectInput<string>
              id={id}
              value={form.personId}
              onChange={(value) => set('personId', value)}
              options={[
                { value: '', label: 'Não, é da empresa' },
                ...people.map((person) => ({ value: person.id, label: person.name })),
              ]}
            />
          )}
        </FormField>
        <FormField label="Descrição (opcional)">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              maxLength={1000}
              value={form.description}
              onChange={(event) => set('description', event.target.value)}
            />
          )}
        </FormField>
      </FormGrid>
    </FormDialog>
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${percentFormat.format(bytes / 1024)} KB`;
  return `${percentFormat.format(bytes / (1024 * 1024))} MB`;
}
