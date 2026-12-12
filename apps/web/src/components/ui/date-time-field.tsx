'use client';

import { CalendarDays, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

import { cn } from '@/lib/utils';

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const;
const HOURS = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'));
const MINUTES = Array.from({ length: 12 }, (_, step) => String(step * 5).padStart(2, '0'));
const DEFAULT_TIME = '12:00';

type Align = 'start' | 'end';

const pad = (value: number) => String(value).padStart(2, '0');

export function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

export function todayIso(): string {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function isValidIso(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = new Date(year, month, day);
  return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day;
}

export function isoToBr(value: string): string {
  if (!isValidIso(value)) return '';
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

function maskDate(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
}

function maskTime(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
}

function inBounds(iso: string, min?: string, max?: string): boolean {
  return (!min || iso >= min) && (!max || iso <= max);
}

function brToIso(text: string, min?: string, max?: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  return isValidIso(iso) && inBounds(iso, min, max) ? iso : null;
}

function isValidTime(text: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
}

function useDismiss(open: boolean, close: () => void, rootRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, close, rootRef]);
}

function useSyncedText(value: string, format: (value: string) => string) {
  const [text, setText] = useState(() => format(value));
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    setText(format(value));
  }
  return { text, setText, synced, setSynced };
}

interface FieldShellProps {
  rootRef: RefObject<HTMLDivElement | null>;
  bare: boolean;
  disabled: boolean;
  invalid: boolean;
  className?: string;
  children: ReactNode;
  popover: ReactNode;
}

function FieldShell({
  rootRef,
  bare,
  disabled,
  invalid,
  className,
  children,
  popover,
}: FieldShellProps) {
  return (
    <div ref={rootRef} className="relative w-full min-w-0">
      <div
        className={cn(
          bare
            ? 'flex w-full min-w-0 items-center gap-1'
            : 'flex min-h-11 w-full min-w-0 items-center rounded-xl border border-input bg-background text-label text-foreground transition-colors focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring',
          invalid && 'border-destructive',
          disabled && 'opacity-60',
          className,
        )}
      >
        {children}
      </div>
      {popover}
    </div>
  );
}

function inputClass(bare: boolean, extra?: string) {
  return cn(
    'w-full min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed',
    bare ? 'h-full' : 'min-h-11 pl-3',
    extra,
  );
}

function triggerClass(bare: boolean) {
  return cn(
    'flex shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none',
    bare ? 'size-7' : 'size-11',
  );
}

function popoverClass(align: Align, width: string) {
  return cn(
    'absolute top-full z-50 mt-2 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg',
    width,
    align === 'end' ? 'right-0' : 'left-0',
  );
}

interface CommonProps {
  id?: string;
  disabled?: boolean;
  required?: boolean;
  'aria-label'?: string;
  className?: string;
  inputClassName?: string;
  align?: Align;
  bare?: boolean;
}

export function DateField({
  id,
  value,
  onChange,
  min,
  max,
  disabled = false,
  required,
  'aria-label': ariaLabel,
  className,
  inputClassName,
  align = 'start',
  bare = false,
}: CommonProps & {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState({ year: 0, month: 0 });
  const { text, setText, synced, setSynced } = useSyncedText(value, isoToBr);
  const today = todayIso();
  const invalid = text.length === 10 && !brToIso(text, min, max);

  const close = useCallback(() => {
    setOpen(false);
    inputRef.current?.focus();
  }, []);
  useDismiss(open, close, rootRef);

  useEffect(() => {
    if (open) popoverRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open]);

  function emit(next: string) {
    setSynced(next);
    if (next !== synced) onChange(next);
  }

  function openCalendar() {
    if (disabled || open) return;
    const base = isValidIso(value) ? value : max && today > max ? max : today;
    setView({ year: Number(base.slice(0, 4)), month: Number(base.slice(5, 7)) - 1 });
    setOpen(true);
  }

  function choose(iso: string) {
    setText(isoToBr(iso));
    emit(iso);
    close();
  }

  function changeMonth(offset: number) {
    const next = new Date(view.year, view.month + offset, 1);
    setView({ year: next.getFullYear(), month: next.getMonth() });
  }

  const firstWeekday = new Date(view.year, view.month, 1).getDay();
  const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
  const cells = Array.from({ length: firstWeekday + daysInMonth }, (_, index) =>
    index < firstWeekday ? null : index - firstWeekday + 1,
  );
  const firstOfView = toIsoDate(view.year, view.month, 1);
  const lastOfView = toIsoDate(view.year, view.month, daysInMonth);

  return (
    <FieldShell
      rootRef={rootRef}
      bare={bare}
      disabled={disabled}
      invalid={invalid}
      className={className}
      popover={
        open ? (
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Escolher data"
            className={popoverClass(align, 'w-72')}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Mês anterior"
                disabled={Boolean(min && firstOfView <= min)}
                onClick={() => changeMonth(-1)}
                className="flex size-9 items-center justify-center rounded-lg text-foreground outline-none transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
              </button>
              <p aria-live="polite" className="text-label font-semibold first-letter:uppercase">
                {MONTHS[view.month]} de {view.year}
              </p>
              <button
                type="button"
                aria-label="Próximo mês"
                disabled={Boolean(max && lastOfView >= max)}
                onClick={() => changeMonth(1)}
                className="flex size-9 items-center justify-center rounded-lg text-foreground outline-none transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
              >
                <ChevronRight aria-hidden="true" className="size-4" />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-7 text-center" aria-hidden="true">
              {WEEKDAYS.map((weekday, index) => (
                <span key={index} className="py-1 text-xs font-semibold text-muted-foreground">
                  {weekday}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-0.5">
              {cells.map((day, index) => {
                if (day === null) return <span key={`vazio-${index}`} aria-hidden="true" />;
                const iso = toIsoDate(view.year, view.month, day);
                const selected = iso === value;
                return (
                  <button
                    key={iso}
                    type="button"
                    aria-label={`${day} de ${MONTHS[view.month]} de ${view.year}`}
                    aria-pressed={selected}
                    aria-current={iso === today ? 'date' : undefined}
                    disabled={!inBounds(iso, min, max)}
                    onClick={() => choose(iso)}
                    className={cn(
                      'flex aspect-square w-full items-center justify-center rounded-lg text-label outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30',
                      iso === today && 'font-semibold ring-1 ring-inset ring-verde-pulso',
                      selected &&
                        'bg-primary font-bold text-primary-foreground hover:bg-primary hover:text-primary-foreground',
                    )}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
              <button
                type="button"
                disabled={!inBounds(today, min, max)}
                onClick={() => choose(today)}
                className="rounded-lg px-2 py-1.5 text-xs font-semibold text-foreground outline-none transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
              >
                Hoje
              </button>
              {value && !required ? (
                <button
                  type="button"
                  onClick={() => {
                    setText('');
                    emit('');
                    close();
                  }}
                  className="rounded-lg px-2 py-1.5 text-xs font-semibold text-muted-foreground outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Limpar
                </button>
              ) : null}
            </div>
          </div>
        ) : null
      }
    >
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/aaaa"
        maxLength={10}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        value={text}
        onClick={openCalendar}
        onChange={(event) => {
          const masked = maskDate(event.target.value);
          setText(masked);
          emit(brToIso(masked, min, max) ?? '');
        }}
        onBlur={() => {
          if (text.length < 10) setText(isoToBr(value));
        }}
        className={inputClass(bare, inputClassName)}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Abrir calendário"
        disabled={disabled}
        onClick={() => (open ? close() : openCalendar())}
        className={triggerClass(bare)}
      >
        <CalendarDays aria-hidden="true" className="size-4" />
      </button>
    </FieldShell>
  );
}

export function TimeField({
  id,
  value,
  onChange,
  disabled = false,
  required,
  'aria-label': ariaLabel,
  className,
  inputClassName,
  align = 'start',
  bare = false,
}: CommonProps & { value: string; onChange: (value: string) => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const identity = useCallback((time: string) => (isValidTime(time) ? time : ''), []);
  const { text, setText, synced, setSynced } = useSyncedText(value, identity);
  const invalid = text.length === 5 && !isValidTime(text);
  const [hour, minute] = isValidTime(value) ? value.split(':') : ['', ''];

  const close = useCallback(() => {
    setOpen(false);
    inputRef.current?.focus();
  }, []);
  useDismiss(open, close, rootRef);

  useEffect(() => {
    if (!open) return;
    popoverRef.current?.scrollIntoView?.({ block: 'nearest' });
    for (const selected of popoverRef.current?.querySelectorAll('[aria-pressed="true"]') ?? []) {
      selected.scrollIntoView?.({ block: 'center' });
    }
  }, [open]);

  function emit(next: string) {
    setSynced(next);
    if (next !== synced) onChange(next);
  }

  function pick(next: string, done: boolean) {
    setText(next);
    emit(next);
    if (done) close();
  }

  const columnClass =
    'grid max-h-56 gap-0.5 overflow-y-auto pr-1 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]';
  const optionClass = (selected: boolean) =>
    cn(
      'rounded-lg px-2 py-1.5 font-mono text-label outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring',
      selected &&
        'bg-primary font-bold text-primary-foreground hover:bg-primary hover:text-primary-foreground',
    );

  return (
    <FieldShell
      rootRef={rootRef}
      bare={bare}
      disabled={disabled}
      invalid={invalid}
      className={className}
      popover={
        open ? (
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Escolher horário"
            className={popoverClass(align, 'w-48')}
          >
            <div className="grid grid-cols-2 gap-2">
              <div role="group" aria-label="Hora">
                <p className="pb-1 text-center text-xs font-semibold text-muted-foreground">Hora</p>
                <div className={columnClass}>
                  {HOURS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-label={`${option} h`}
                      aria-pressed={option === hour}
                      onClick={() => pick(`${option}:${minute || '00'}`, false)}
                      className={optionClass(option === hour)}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </div>
              <div role="group" aria-label="Minuto">
                <p className="pb-1 text-center text-xs font-semibold text-muted-foreground">Min</p>
                <div className={columnClass}>
                  {MINUTES.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-label={`${option} min`}
                      aria-pressed={option === minute}
                      onClick={() => pick(`${hour || DEFAULT_TIME.slice(0, 2)}:${option}`, true)}
                      className={optionClass(option === minute)}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : null
      }
    >
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="hh:mm"
        maxLength={5}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        value={text}
        onClick={() => {
          if (!disabled) setOpen(true);
        }}
        onChange={(event) => {
          const masked = maskTime(event.target.value);
          setText(masked);
          emit(isValidTime(masked) ? masked : '');
        }}
        onBlur={() => {
          if (text.length < 5) setText(identity(value));
        }}
        className={inputClass(bare, cn('font-mono', inputClassName))}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Abrir horários"
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
        className={triggerClass(bare)}
      >
        <Clock aria-hidden="true" className="size-4" />
      </button>
    </FieldShell>
  );
}

export function DateTimeField({
  id,
  value,
  onChange,
  min,
  max,
  disabled,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
}) {
  const date = value.slice(0, 10);
  const timeOf = (next: string) => next.slice(11, 16) || DEFAULT_TIME;
  const [time, setTime] = useState(() => timeOf(value));
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    if (value) setTime(timeOf(value));
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,8.5rem)] gap-2">
      <DateField
        id={id}
        value={date}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(next) => onChange(next ? `${next}T${time || DEFAULT_TIME}` : '')}
      />
      <TimeField
        aria-label="Horário"
        value={time}
        align="end"
        disabled={disabled}
        onChange={(next) => {
          setTime(next);
          if (date && next) onChange(`${date}T${next}`);
        }}
      />
    </div>
  );
}
