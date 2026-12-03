'use client';

import { useState } from 'react';
import {
  EXPENSE_CATEGORY_HINTS,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_RECURRENCE_LABELS,
  ExpenseCategory,
  type ExpenseItem,
  type ExpenseRecurrencePeriod,
} from '@movivo/shared';

import { createExpense, reverseExpense } from '@/lib/finance-api';

import {
  FormDialog,
  FormField,
  FormGrid,
  INPUT_CLASS,
  parseMoneyToCents,
  SelectInput,
  useAction,
} from '../marketing/form-ui';
import { money, shortDay } from './finance-ui';

type Repeat = 'NONE' | ExpenseRecurrencePeriod;

function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

const EMPTY = {
  occurredOn: '',
  amount: '',
  category: ExpenseCategory.INFRA as ExpenseCategory,
  supplier: '',
  description: '',
  repeat: 'NONE' as Repeat,
  receiptRef: '',
};

export function ExpenseFormDialog({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(() => ({ ...EMPTY, occurredOn: today() }));
  const action = useAction();
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const close = (next: boolean) => {
    if (!next) {
      setForm({ ...EMPTY, occurredOn: today() });
      action.setError('');
    }
    onOpenChange(next);
  };

  const submit = async () => {
    const amountCents = parseMoneyToCents(form.amount);
    if (!form.occurredOn) return action.setError('Informe a data da despesa.');
    if (!amountCents || amountCents <= 0)
      return action.setError('Informe um valor maior que zero.');
    if (!form.supplier.trim()) return action.setError('Informe para quem foi pago.');
    if (!form.description.trim()) return action.setError('Descreva o que foi pago.');
    const ok = await action.run(() =>
      createExpense({
        occurredOn: form.occurredOn,
        amountCents,
        category: form.category,
        supplier: form.supplier.trim(),
        description: form.description.trim(),
        isRecurring: form.repeat !== 'NONE',
        recurrencePeriod: form.repeat === 'NONE' ? null : form.repeat,
        receiptRef: form.receiptRef.trim() || null,
      }),
    );
    if (ok) {
      close(false);
      onSaved();
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={close}
      title="Nova despesa"
      description="Tudo o que a empresa paga para funcionar. Entra no mês da data informada."
      submitLabel="Lançar despesa"
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
      wide
    >
      <FormGrid>
        <FormField label="Data da despesa" hint="Data da nota ou do pagamento.">
          {(id) => (
            <input
              id={id}
              type="date"
              className={INPUT_CLASS}
              value={form.occurredOn}
              max={today()}
              onChange={(event) => set('occurredOn', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Valor (R$)" hint="Exemplo: 249,90">
          {(id) => (
            <input
              id={id}
              inputMode="decimal"
              className={INPUT_CLASS}
              placeholder="0,00"
              value={form.amount}
              onChange={(event) => set('amount', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Categoria" hint={EXPENSE_CATEGORY_HINTS[form.category]}>
          {(id) => (
            <SelectInput<ExpenseCategory>
              id={id}
              value={form.category}
              onChange={(value) => set('category', value)}
              options={(
                Object.entries(EXPENSE_CATEGORY_LABELS) as Array<[ExpenseCategory, string]>
              ).map(([value, label]) => ({ value, label }))}
            />
          )}
        </FormField>
        <FormField
          label="Repete?"
          hint={
            form.repeat === 'NONE'
              ? 'Gasto único.'
              : 'O sistema lança sozinho nos próximos períodos, com o mesmo valor.'
          }
        >
          {(id) => (
            <SelectInput<Repeat>
              id={id}
              value={form.repeat}
              onChange={(value) => set('repeat', value)}
              options={[
                { value: 'NONE', label: 'Não, é um gasto único' },
                ...(
                  Object.entries(EXPENSE_RECURRENCE_LABELS) as Array<
                    [ExpenseRecurrencePeriod, string]
                  >
                ).map(([value, label]) => ({ value, label })),
              ]}
            />
          )}
        </FormField>
        <FormField label="Pago a" hint="Empresa ou pessoa que recebeu.">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              placeholder="Ex.: Hostinger"
              maxLength={160}
              value={form.supplier}
              onChange={(event) => set('supplier', event.target.value)}
            />
          )}
        </FormField>
        <FormField label="Comprovante (opcional)" hint="Link do arquivo ou número da nota fiscal.">
          {(id) => (
            <input
              id={id}
              className={INPUT_CLASS}
              placeholder="Ex.: NF 1234"
              maxLength={500}
              value={form.receiptRef}
              onChange={(event) => set('receiptRef', event.target.value)}
            />
          )}
        </FormField>
      </FormGrid>
      <FormField label="O que foi pago">
        {(id) => (
          <textarea
            id={id}
            className={`${INPUT_CLASS} min-h-20 py-2`}
            placeholder="Ex.: Servidor VPS de novembro"
            maxLength={500}
            value={form.description}
            onChange={(event) => set('description', event.target.value)}
          />
        )}
      </FormField>
    </FormDialog>
  );
}

export function ReverseExpenseDialog({
  expense,
  onOpenChange,
  onSaved,
}: {
  expense: ExpenseItem | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState('');
  const action = useAction();

  const close = (next: boolean) => {
    if (!next) {
      setReason('');
      action.setError('');
    }
    onOpenChange(next);
  };

  const submit = async () => {
    if (!expense) return;
    if (reason.trim().length < 3) return action.setError('Explique em poucas palavras o motivo.');
    const ok = await action.run(() => reverseExpense(expense.id, reason.trim()));
    if (ok) {
      close(false);
      onSaved();
    }
  };

  return (
    <FormDialog
      open={expense !== null}
      onOpenChange={close}
      title="Estornar despesa"
      description="O lançamento continua no histórico e entra um estorno de mesmo valor, negativo, que o anula. Se o valor estava errado, lance a despesa certa depois."
      submitLabel="Estornar"
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
      destructive
    >
      {expense ? (
        <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border p-4 text-xs">
          <div>
            <dt className="text-muted-foreground">Pago a</dt>
            <dd className="mt-0.5 font-medium">{expense.supplier}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Valor</dt>
            <dd className="mt-0.5 font-mono font-medium">{money(expense.amountCents)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Data</dt>
            <dd className="mt-0.5 font-medium">{shortDay(expense.occurredOn)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Categoria</dt>
            <dd className="mt-0.5 font-medium">
              {EXPENSE_CATEGORY_LABELS[expense.category as ExpenseCategory] ?? 'Outros'}
            </dd>
          </div>
        </dl>
      ) : null}
      <FormField label="Motivo do estorno" hint="Ex.: valor digitado errado, despesa duplicada.">
        {(id) => (
          <textarea
            id={id}
            className={`${INPUT_CLASS} min-h-20 py-2`}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </FormField>
    </FormDialog>
  );
}
