'use client';

import { Check, ChevronDown, Link2, Loader2 } from 'lucide-react';
import { useCallback, useId, useState, type FormEvent, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export const INPUT_CLASS =
  'min-h-11 w-full rounded-xl border border-input bg-background px-3 text-label text-foreground outline-none placeholder:text-muted-foreground transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-60';

export function FormField({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: ReactNode;
  children: (id: string) => ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn('row-span-3 grid min-w-0 grid-rows-subgrid gap-y-1.5', className)}>
      <label htmlFor={id} className="self-end text-xs font-semibold text-foreground">
        {label}
      </label>
      <div className="min-w-0">{children(id)}</div>
      <p className="text-xs text-muted-foreground empty:hidden">{hint}</p>
    </div>
  );
}

export function FormGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid gap-x-4 gap-y-4 sm:grid-cols-2', className)}>{children}</div>;
}

export function CheckboxCards<T extends string>({
  legend,
  options,
  selected,
  onChange,
  columns = 'grid-cols-2 sm:grid-cols-4',
}: {
  legend: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  selected: readonly T[];
  onChange: (next: T[]) => void;
  columns?: string;
}) {
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 text-xs font-semibold text-foreground">{legend}</legend>
      <div className={cn('grid gap-2', columns)}>
        {options.map((option) => {
          const checked = selected.includes(option.value);
          return (
            <label
              key={option.value}
              className={cn(
                'flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-label transition-colors',
                checked
                  ? 'border-verde-pulso bg-accent'
                  : 'border-border bg-card hover:bg-secondary',
              )}
            >
              <Checkbox
                checked={checked}
                onChange={() =>
                  onChange(
                    checked
                      ? selected.filter((value) => value !== option.value)
                      : [...selected, option.value],
                  )
                }
              />
              {option.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function SelectInput<T extends string>({
  id,
  value,
  onChange,
  options,
  disabled,
  className,
  ariaLabel,
}: {
  id: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <select
        id={id}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.value as T)}
        className={cn(INPUT_CLASS, 'cursor-pointer appearance-none truncate pr-10')}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}

export function parseMoneyToCents(text: string): number | null {
  const cleaned = text.replace(/[^\d,.-]/g, '').trim();
  if (!cleaned) return null;
  const normalized = cleaned.includes(',') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned;
  const value = Number(normalized);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

export function centsToMoneyText(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '';
  return (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
}

export function parseDecimal(text: string): number | null {
  const value = Number(text.replace(',', '.').trim());
  return text.trim() && Number.isFinite(value) ? value : null;
}

export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(async (action: () => Promise<unknown>): Promise<boolean> => {
    setPending(true);
    setError('');
    try {
      await action();
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível concluir a ação.');
      return false;
    } finally {
      setPending(false);
    }
  }, []);
  return { pending, error, setError, run };
}

export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  onSubmit,
  submitLabel,
  pending,
  error,
  wide = false,
  destructive = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  onSubmit: () => void;
  submitLabel: string;
  pending: boolean;
  error: string;
  wide?: boolean;
  destructive?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={wide ? 'max-w-3xl' : 'max-w-xl'}>
        <DialogHeader>
          <DialogTitle className="text-h3">{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          {children}
          {error ? (
            <p
              role="alert"
              className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant={destructive ? 'destructive' : 'default'}
              disabled={pending}
            >
              {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              {submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CopyButton({
  text,
  label = 'Copiar',
  iconOnly = false,
}: {
  text: string;
  label?: string;
  iconOnly?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };
  if (iconOnly) {
    return (
      <Button
        type="button"
        variant="ghost"
        className="size-9 shrink-0 p-0"
        aria-label={copied ? 'Copiado' : label}
        title={copied ? 'Copiado' : label}
        onClick={copy}
      >
        {copied ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
      </Button>
    );
  }
  return (
    <Button type="button" variant="outline" className="h-9 shrink-0" onClick={copy}>
      {copied ? 'Copiado' : label}
    </Button>
  );
}
