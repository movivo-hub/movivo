'use client';

import type { TacoCatalogFood, TacoFoodInput, TacoFoodsResponse } from '@movivo/shared';
import { ChevronRight } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { createTacoFood, updateTacoFood } from '@/lib/control-center-api';
import { cn } from '@/lib/utils';

import { CONTROL_H, FOCUS_RING } from './control-center-table';

const MACRO_FIELDS = [
  { key: 'energyKcal', label: 'Energia', unit: 'kcal', max: 950, required: true },
  { key: 'proteinG', label: 'Proteína', unit: 'g', max: 100, required: true },
  { key: 'carbsG', label: 'Carboidrato', unit: 'g', max: 100, required: true },
  { key: 'fatG', label: 'Lipídeos', unit: 'g', max: 100, required: true },
  { key: 'fiberG', label: 'Fibra', unit: 'g', max: 100, required: false },
] as const;

const MICRO_FIELDS = [
  { key: 'calcium_mg', label: 'Cálcio' },
  { key: 'magnesium_mg', label: 'Magnésio' },
  { key: 'iron_mg', label: 'Ferro' },
  { key: 'sodium_mg', label: 'Sódio' },
  { key: 'potassium_mg', label: 'Potássio' },
  { key: 'zinc_mg', label: 'Zinco' },
  { key: 'vitamin_c_mg', label: 'Vitamina C' },
  { key: 'cholesterol_mg', label: 'Colesterol' },
] as const;

type Draft = Record<string, string>;

const INPUT = cn(
  'w-full rounded-md border border-input bg-background px-3 text-label tabular-nums',
  CONTROL_H,
  FOCUS_RING,
);

const toText = (value: number | null | undefined) =>
  value === null || value === undefined ? '' : String(value).replace('.', ',');

function toNumber(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (!clean) return null;
  return Number(clean);
}

function draftOf(food: TacoCatalogFood | null): Draft {
  const draft: Draft = { name: food?.name ?? '', category: food?.category ?? '' };
  for (const field of MACRO_FIELDS) {
    draft[field.key] = toText(food ? food.per100g[field.key] : null);
  }
  for (const field of MICRO_FIELDS) draft[field.key] = toText(food?.per100g.micros[field.key]);
  return draft;
}

function inputOf(draft: Draft): { input: TacoFoodInput } | { error: string } {
  const name = (draft.name ?? '').trim();
  const category = (draft.category ?? '').trim();
  if (name.length < 2) return { error: 'Informe o nome do alimento.' };
  if (category.length < 2) return { error: 'Informe a categoria.' };
  const values: Record<string, number | null> = {};
  for (const field of MACRO_FIELDS) {
    const value = toNumber(draft[field.key] ?? '');
    if (value === null && field.required) return { error: `Informe ${field.label.toLowerCase()}.` };
    if (value !== null && (Number.isNaN(value) || value < 0 || value > field.max)) {
      return { error: `${field.label}: use um número entre 0 e ${field.max} ${field.unit}.` };
    }
    values[field.key] = value;
  }
  const micros: Record<string, number> = {};
  for (const field of MICRO_FIELDS) {
    const value = toNumber(draft[field.key] ?? '');
    if (value === null) continue;
    if (Number.isNaN(value) || value < 0) return { error: `${field.label}: número inválido.` };
    micros[field.key] = value;
  }
  const protein = values.proteinG ?? 0;
  const carbs = values.carbsG ?? 0;
  const fat = values.fatG ?? 0;
  if (protein + carbs + fat > 105) {
    return { error: 'Proteína, carboidrato e lipídeos somam mais de 100 g em 100 g de alimento.' };
  }
  return {
    input: {
      name,
      category,
      per100g: {
        energyKcal: values.energyKcal ?? 0,
        proteinG: protein,
        carbsG: carbs,
        fatG: fat,
        fiberG: values.fiberG ?? null,
        micros,
      },
    },
  };
}

export function TacoFoodFormDialog({
  open,
  food,
  categories,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  food: TacoCatalogFood | null;
  categories: readonly string[];
  onOpenChange: (open: boolean) => void;
  onSaved: (response: TacoFoodsResponse) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>(() => draftOf(food));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: string, value: string) => setDraft((current) => ({ ...current, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const built = inputOf(draft);
    if ('error' in built) {
      setError(built.error);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = food
        ? await updateTacoFood(food.id, built.input)
        : await createTacoFood(built.input);
      onSaved(response);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar o alimento.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{food ? 'Editar alimento' : 'Novo alimento'}</DialogTitle>
          <DialogDescription>
            Valores por 100 g de parte comestível. Vale para as próximas refeições e planos; o que
            já foi entregue ao aluno não muda.
            {food && !food.origin
              ? ' Alimento da TACO: a reimportação da planilha não desfaz esta edição.'
              : ''}
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-5" onSubmit={(event) => void submit(event)} noValidate>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-muted-foreground sm:col-span-2">
              Nome
              <input
                value={draft.name}
                onChange={(event) => set('name', event.target.value)}
                maxLength={200}
                autoFocus
                placeholder="Ex.: Pão de queijo caseiro"
                className={cn(INPUT, 'mt-1 text-foreground')}
              />
            </label>
            <label className="block text-xs font-medium text-muted-foreground sm:col-span-2">
              Categoria
              <input
                value={draft.category}
                onChange={(event) => set('category', event.target.value)}
                maxLength={80}
                list={`${id}-categories`}
                placeholder="Escolha uma existente ou digite uma nova"
                className={cn(INPUT, 'mt-1 text-foreground')}
              />
              <datalist id={`${id}-categories`}>
                {categories.map((category) => (
                  <option key={category} value={category} />
                ))}
              </datalist>
            </label>
          </div>

          <fieldset>
            <legend className="text-label font-semibold">Composição por 100 g</legend>
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-5">
              {MACRO_FIELDS.map((field) => (
                <label key={field.key} className="block text-xs font-medium text-muted-foreground">
                  {field.label} ({field.unit})
                  {field.required ? null : <span className="sr-only"> (opcional)</span>}
                  <input
                    inputMode="decimal"
                    value={draft[field.key]}
                    onChange={(event) => set(field.key, event.target.value)}
                    placeholder={field.required ? '0' : 'opcional'}
                    className={cn(INPUT, 'mt-1 text-right text-foreground')}
                  />
                </label>
              ))}
            </div>
          </fieldset>

          <details className="group rounded-lg border border-border">
            <summary
              className={cn(
                'flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2.5 text-label font-medium [&::-webkit-details-marker]:hidden',
                FOCUS_RING,
              )}
            >
              <ChevronRight
                aria-hidden="true"
                className="size-4 text-muted-foreground transition-transform group-open:rotate-90"
              />
              Micronutrientes (mg, opcionais)
            </summary>
            <div className="grid grid-cols-2 gap-3 border-t border-border p-3 sm:grid-cols-4">
              {MICRO_FIELDS.map((field) => (
                <label key={field.key} className="block text-xs font-medium text-muted-foreground">
                  {field.label}
                  <input
                    inputMode="decimal"
                    value={draft[field.key]}
                    onChange={(event) => set(field.key, event.target.value)}
                    placeholder="—"
                    className={cn(INPUT, 'mt-1 text-right text-foreground')}
                  />
                </label>
              ))}
            </div>
          </details>

          {error ? (
            <p role="alert" className="text-label text-coral">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Salvando…' : food ? 'Salvar alterações' : 'Adicionar alimento'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
