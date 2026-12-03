'use client';

import { Bell, Check, Eye } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useId, useState } from 'react';
import { humanizeCaseSummary, type ExceptionListItem, type ExceptionScope } from '@movivo/shared';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getExceptions, resolveException } from '@/lib/control-center-api';
import { ageLabel, alertTypeLabel, DOMAIN_LABEL, PRIORITY_LABEL } from '@/lib/exception-copy';
import { cn } from '@/lib/utils';

import { FOCUS_RING, ICON_BUTTON, StatusBadge } from './control-center-table';
import type { StatusTone } from './control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from './control-center-ui';
import { ProfessionalQueue } from './professional-queue';
import { ReviewUrgencyBadge } from './review-urgency';

type Status = 'OPEN' | 'IN_REVIEW' | 'RESOLVED';

const TABS: ReadonlyArray<{ status: Status; label: string }> = [
  { status: 'OPEN', label: 'Abertos' },
  { status: 'IN_REVIEW', label: 'Em análise' },
  { status: 'RESOLVED', label: 'Resolvidos' },
];

const TONE: Record<ExceptionListItem['priority'], StatusTone> = {
  URGENT: 'attention',
  HIGH: 'attention',
  NORMAL: 'neutral',
  LOW: 'quiet',
};

const ALERTS_COPY = {
  title: 'Alertas',
  basePath: '/dashboard/alertas',
  empty: 'Nenhum alerta no seu domínio.',
} as const;

export function ExceptionsQueue({ scope }: { scope: ExceptionScope }) {
  return scope === 'QUEUE' ? <ProfessionalQueue /> : <AlertsQueue />;
}

function AlertsQueue() {
  const copy = ALERTS_COPY;
  const [status, setStatus] = useState<Status>('OPEN');
  const load = useCallback(
    (signal?: AbortSignal) => getExceptions(status, 'ALERTS', signal),
    [status],
  );
  const { data, error, forbidden, loading, refresh, updatedAt } = useControlCenterResource(load);

  return (
    <section className="space-y-5" aria-label="Alertas">
      <SectorHeader
        title={copy.title}
        icon={Bell}
        updatedAt={updatedAt}
        refreshing={loading}
        onRefresh={() => void refresh()}
      />
      <div role="tablist" aria-label="Situação do caso" className="flex gap-2">
        {TABS.map((tab) => (
          <button
            key={tab.status}
            role="tab"
            type="button"
            aria-selected={status === tab.status}
            onClick={() => setStatus(tab.status)}
            className={cn(
              'rounded-full border px-4 py-1.5 text-label',
              status === tab.status
                ? 'border-transparent bg-accent text-accent-foreground'
                : 'border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <ResourceState
        loading={loading && !data}
        error={error}
        forbidden={forbidden}
        onRetry={() => void refresh()}
      />
      {data && data.length === 0 ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-card p-6 text-label text-muted-foreground"
        >
          {status === 'RESOLVED' ? 'Nenhum caso resolvido no seu domínio.' : copy.empty}
        </p>
      ) : null}
      {data && data.length > 0 ? (
        <CaseList items={data} basePath={copy.basePath} onChanged={() => void refresh()} />
      ) : null}
    </section>
  );
}

function CaseList({
  items,
  basePath,
  onChanged,
}: {
  items: ExceptionListItem[];
  basePath: string;
  onChanged: () => void;
}) {
  const [closing, setClosing] = useState<ExceptionListItem | null>(null);
  return (
    <>
      <ul className="space-y-3">
        {items.map((item) => {
          const type = alertTypeLabel(item);
          const student = item.studentName ?? 'Aluno sem nome';
          const canClose = item.canResolve && item.status !== 'RESOLVED';
          return (
            <li
              key={item.id}
              className="flex gap-3 rounded-xl border border-border bg-card p-4 sm:p-5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <StatusBadge tone={TONE[item.priority]}>
                    {PRIORITY_LABEL[item.priority]}
                  </StatusBadge>
                  <ReviewUrgencyBadge
                    reviewUrgency={item.reviewUrgency}
                    autoReleaseAt={item.autoReleaseAt}
                  />
                  <span className="text-label font-medium">{type}</span>
                  <span className="text-xs text-muted-foreground">{DOMAIN_LABEL[item.domain]}</span>
                  <span className="text-xs text-muted-foreground">
                    · {ageLabel(item.createdAt)}
                  </span>
                </div>
                <p className="mt-2 text-label">{student}</p>
                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                  {humanizeCaseSummary(item.summary)}
                </p>
                {!item.canResolve ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Somente leitura para o seu papel.
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-start gap-1">
                <Link
                  href={`${basePath}/${item.id}`}
                  aria-label={`Ver detalhes: ${type} de ${student}`}
                  title="Ver detalhes do caso"
                  className={cn(
                    ICON_BUTTON,
                    FOCUS_RING,
                    'grid place-items-center rounded-md text-muted-foreground transition-[color,background-color,transform] duration-150 hover:bg-secondary hover:text-foreground active:scale-[0.97]',
                  )}
                >
                  <Eye aria-hidden="true" className="size-4" />
                </Link>
                {canClose ? (
                  <button
                    type="button"
                    aria-label={`Encerrar caso: ${type} de ${student}`}
                    title="Encerrar caso"
                    onClick={() => setClosing(item)}
                    className={cn(
                      ICON_BUTTON,
                      FOCUS_RING,
                      'grid place-items-center rounded-md text-muted-foreground transition-[color,background-color,transform] duration-150 hover:bg-secondary hover:text-foreground active:scale-[0.97]',
                    )}
                  >
                    <Check aria-hidden="true" className="size-4" />
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <CloseCaseDialog
        item={closing}
        onOpenChange={(open) => {
          if (!open) setClosing(null);
        }}
        onClosed={() => {
          setClosing(null);
          onChanged();
        }}
      />
    </>
  );
}

function CloseCaseDialog({
  item,
  onOpenChange,
  onClosed,
}: {
  item: ExceptionListItem | null;
  onOpenChange: (open: boolean) => void;
  onClosed: () => void;
}) {
  const noteId = useId();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = note.trim().length >= 3;

  async function close() {
    if (!item || !ready) return;
    setBusy(true);
    setError(null);
    try {
      await resolveException(item.id, note.trim());
      setNote('');
      onClosed();
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message
          ? cause.message
          : 'Não foi possível encerrar o caso.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) {
          setNote('');
          setError(null);
        }
        onOpenChange(open);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Encerrar caso</DialogTitle>
          <DialogDescription>
            {item ? `${alertTypeLabel(item)} · ${item.studentName ?? 'Aluno sem nome'}` : null}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void close();
          }}
        >
          {item?.kind === 'SAFETY' ? (
            <p className="text-xs text-muted-foreground">
              O sinal de segurança também será encerrado.
            </p>
          ) : null}
          <div>
            <label htmlFor={noteId} className="text-xs font-medium text-muted-foreground">
              Nota (obrigatória, fica na trilha de decisões)
            </label>
            <textarea
              id={noteId}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              maxLength={1000}
              autoFocus
              placeholder="Ex.: conversei com o aluno, sem necessidade de ajuste."
              className="mt-1 w-full rounded-md border border-input bg-card p-2 text-label"
            />
          </div>
          {error ? (
            <p role="alert" className="text-label text-coral">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!ready || busy}>
              {busy ? 'Encerrando…' : 'Encerrar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
