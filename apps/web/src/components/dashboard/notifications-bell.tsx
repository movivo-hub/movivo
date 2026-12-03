'use client';

import { humanizeCaseSummary, type ExceptionListItem } from '@movivo/shared';
import { Bell, CheckCheck, ChevronRight, ClipboardCheck, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { getExceptions, markNotificationsRead } from '@/lib/control-center-api';
import { ageLabel, alertTypeLabel } from '@/lib/exception-copy';
import { toQueueLine } from '@/lib/professional-queue';
import { cn } from '@/lib/utils';

import { useExceptionsSummary, useExceptionsSummaryActions } from './exceptions-summary';

const PER_SECTION = 5;

interface Notification {
  id: string;
  href: string;
  title: string;
  detail: string;
  createdAt: string;
  urgent: boolean;
}

const time = (iso: string) => new Date(iso).getTime();
const newestFirst = (a: ExceptionListItem, b: ExceptionListItem) =>
  time(b.createdAt) - time(a.createdAt);
const isUrgent = (item: ExceptionListItem) =>
  item.priority === 'URGENT' || item.priority === 'HIGH';

function queueNotification(item: ExceptionListItem): Notification {
  const line = toQueueLine(item);
  const student = item.studentName ?? 'aluno sem nome';
  return {
    id: item.id,
    href: `/dashboard/fila/${item.id}`,
    title: `${line.title} de ${student}`,
    detail: line.mandatory ? 'Revisão obrigatória' : 'Revisão opcional',
    createdAt: item.createdAt,
    urgent: isUrgent(item),
  };
}

function alertNotification(item: ExceptionListItem): Notification {
  return {
    id: item.id,
    href: `/dashboard/alertas/${item.id}`,
    title: `${alertTypeLabel(item)} · ${item.studentName ?? 'aluno sem nome'}`,
    detail: humanizeCaseSummary(item.summary),
    createdAt: item.createdAt,
    urgent: isUrgent(item),
  };
}

type Lists = { queue: ExceptionListItem[]; alerts: ExceptionListItem[] };

export function NotificationsBell() {
  const summary = useExceptionsSummary();
  const { refresh, replace } = useExceptionsSummaryActions();
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<Lists | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const titleId = useId();
  const unread = summary.unread;

  const load = useCallback(async () => {
    setError(null);
    try {
      const [queue, alerts] = await Promise.all([
        getExceptions(undefined, 'QUEUE'),
        getExceptions(undefined, 'ALERTS'),
      ]);
      setLists({ queue: [...queue].sort(newestFirst), alerts: [...alerts].sort(newestFirst) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível carregar.');
    }
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    void load();
    void refresh();
  }, [open, load, refresh]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') close();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close]);

  async function markAll() {
    setMarking(true);
    setError(null);
    try {
      replace(await markNotificationsRead());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível marcar como lidas.');
    } finally {
      setMarking(false);
    }
  }

  const readAt = summary.readAt ? time(summary.readAt) : null;
  const isNew = (createdAt: string) => readAt === null || time(createdAt) > readAt;
  const fresh = lists
    ? {
        queue: lists.queue.filter((item) => isNew(item.createdAt)),
        alerts: lists.alerts.filter((item) => isNew(item.createdAt)),
      }
    : null;
  const nothingNew = fresh !== null && fresh.queue.length === 0 && fresh.alerts.length === 0;
  const label =
    unread === 0
      ? 'Notificações, nenhuma nova'
      : `Notificações, ${unread} nova${unread === 1 ? '' : 's'}`;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'relative flex size-11 items-center justify-center rounded-lg text-foreground transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-secondary active:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-verde-pulso focus-visible:outline-none lg:size-10',
          open && 'bg-secondary',
        )}
      >
        <Bell aria-hidden="true" className="size-5" />
        {unread > 0 ? (
          <span
            aria-hidden="true"
            className={cn(
              'absolute top-1 right-1 min-w-5 rounded-full px-1 text-center text-xs font-semibold tabular-nums',
              summary.urgent > 0 ? 'bg-coral text-white' : 'bg-accent text-accent-foreground',
            )}
          >
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-labelledby={titleId}
          className={cn(
            'absolute top-[calc(100%+0.5rem)] right-0 z-40 flex max-h-[min(80dvh,40rem)] w-[min(26rem,calc(100vw-1.5rem))] origin-top-right flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-xl',
            'motion-safe:animate-[notifications-in_160ms_cubic-bezier(0.23,1,0.32,1)]',
          )}
        >
          <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <h2 id={titleId} className="text-body font-semibold">
                Notificações
              </h2>
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {unread === 0 ? 'Tudo lido' : `${unread} nova${unread === 1 ? '' : 's'}`}
              </p>
            </div>
            <button
              type="button"
              disabled={unread === 0 || marking}
              onClick={() => void markAll()}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-label font-medium text-foreground transition-[background-color,transform] duration-150 hover:bg-secondary active:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
            >
              <CheckCheck aria-hidden="true" className="size-4" />
              {marking ? 'Marcando…' : 'Marcar todas como lidas'}
            </button>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {error ? (
              <p role="alert" className="px-4 py-3 text-label text-coral">
                {error}
              </p>
            ) : null}
            {!lists && !error ? (
              <div role="status" aria-label="Carregando notificações" className="space-y-3 p-4">
                {[0, 1, 2].map((row) => (
                  <div key={row} className="space-y-1.5">
                    <div className="h-3 w-3/4 animate-pulse rounded bg-muted" />
                    <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
                  </div>
                ))}
              </div>
            ) : null}
            {nothingNew ? (
              <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                <span className="flex size-10 items-center justify-center rounded-full bg-secondary">
                  <CheckCheck aria-hidden="true" className="size-5 text-muted-foreground" />
                </span>
                <p className="text-label font-semibold">Nenhuma notificação nova</p>
                <p className="text-xs text-muted-foreground">
                  Os casos abertos continuam na fila e nos alertas.
                </p>
                <div className="mt-1 flex gap-4">
                  <Link
                    href="/dashboard/fila"
                    onClick={() => setOpen(false)}
                    className="inline-flex items-center gap-0.5 rounded-sm text-xs font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
                  >
                    Ver fila
                    <ChevronRight aria-hidden="true" className="size-3.5" />
                  </Link>
                  <Link
                    href="/dashboard/alertas"
                    onClick={() => setOpen(false)}
                    className="inline-flex items-center gap-0.5 rounded-sm text-xs font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
                  >
                    Ver alertas
                    <ChevronRight aria-hidden="true" className="size-3.5" />
                  </Link>
                </div>
              </div>
            ) : fresh ? (
              <>
                <Section
                  title="Fila do Profissional"
                  icon={ClipboardCheck}
                  href="/dashboard/fila"
                  linkLabel="Ver fila"
                  total={fresh.queue.length}
                  items={fresh.queue.slice(0, PER_SECTION).map(queueNotification)}
                  empty="Nada novo na fila."
                  isNew={isNew}
                  onNavigate={() => setOpen(false)}
                />
                <Section
                  title="Alertas"
                  icon={Bell}
                  href="/dashboard/alertas"
                  linkLabel="Ver alertas"
                  total={fresh.alerts.length}
                  items={fresh.alerts.slice(0, PER_SECTION).map(alertNotification)}
                  empty="Nenhum alerta novo."
                  isNew={isNew}
                  onNavigate={() => setOpen(false)}
                />
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Section({
  title,
  icon: Icon,
  href,
  linkLabel,
  total,
  items,
  empty,
  isNew,
  onNavigate,
}: {
  title: string;
  icon: LucideIcon;
  href: string;
  linkLabel: string;
  total: number;
  items: Notification[];
  empty: string;
  isNew: (createdAt: string) => boolean;
  onNavigate: () => void;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="border-b border-border last:border-b-0">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-card/95 px-4 pt-3 pb-2 backdrop-blur">
        <h3
          id={headingId}
          className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
        >
          <Icon aria-hidden="true" className="size-3.5" />
          {title}
          <span className="font-mono tabular-nums">{total}</span>
        </h3>
        <Link
          href={href}
          onClick={onNavigate}
          className="inline-flex items-center gap-0.5 rounded-sm text-xs font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
        >
          {linkLabel}
          <ChevronRight aria-hidden="true" className="size-3.5" />
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="px-4 pb-4 text-label text-muted-foreground">{empty}</p>
      ) : (
        <ul className="pb-2">
          {items.map((item) => {
            const fresh = isNew(item.createdAt);
            return (
              <li key={item.id}>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  className="group flex gap-3 px-4 py-2.5 transition-colors hover:bg-secondary/70 focus-visible:bg-secondary/70 focus-visible:outline-none"
                >
                  <span aria-hidden="true" className="mt-1.5 flex size-2 shrink-0">
                    {fresh ? <span className="size-2 rounded-full bg-verde-pulso" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        'block truncate text-label',
                        fresh ? 'font-semibold text-foreground' : 'text-foreground/80',
                      )}
                    >
                      {fresh ? <span className="sr-only">Nova: </span> : null}
                      {item.title}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      {item.urgent ? (
                        <span className="inline-flex items-center gap-1 font-medium text-coral">
                          <span aria-hidden="true" className="size-1.5 rounded-full bg-coral" />
                          Urgente
                          <span aria-hidden="true">·</span>
                        </span>
                      ) : null}
                      <span className="min-w-0 truncate">{item.detail}</span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">{ageLabel(item.createdAt)}</span>
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
          {total > items.length ? (
            <li className="px-4 pt-1 pb-1">
              <Link
                href={href}
                onClick={onNavigate}
                className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                e mais {total - items.length}
              </Link>
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}
