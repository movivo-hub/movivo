'use client';

import type { ComponentState } from '@movivo/shared';

import { cn } from '@/lib/utils';

export const STATE_DOT: Record<ComponentState, string> = {
  OK: 'bg-[#0a7d52] dark:bg-verde-pulso',
  DEGRADED: 'bg-amber-500',
  DOWN: 'bg-coral',
  IDLE: 'bg-muted-foreground/60',
  NOT_CONFIGURED: 'bg-muted-foreground/40',
};

export function StateDot({ state, pulse = false }: { state: ComponentState; pulse?: boolean }) {
  return (
    <span aria-hidden="true" className="relative inline-flex size-2 shrink-0">
      {pulse && state === 'OK' ? (
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#0a7d52]/50 motion-reduce:hidden dark:bg-verde-pulso/50" />
      ) : null}
      <span className={cn('relative inline-flex size-2 rounded-full', STATE_DOT[state])} />
    </span>
  );
}

export function uptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days} d ${hours} h`;
  if (hours) return `${hours} h ${minutes} min`;
  return `${minutes} min`;
}

export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'nunca';
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000);
  if (seconds < -59) {
    const ahead = Math.round(-seconds / 60);
    if (ahead < 60) return `em ${ahead} min`;
    const hours = Math.round(ahead / 60);
    return hours < 48 ? `em ${hours} h` : `em ${Math.round(hours / 24)} dias`;
  }
  if (seconds < 60) return 'agora';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `há ${hours} h`;
  return `há ${Math.round(hours / 24)} dias`;
}

const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
export const num = (value: number | null | undefined) =>
  value === null || value === undefined ? '—' : integer.format(value);
export const ms = (value: number | null | undefined) =>
  value === null || value === undefined ? '—' : `${integer.format(value)} ms`;

export { auditActionLabel as actionLabel, auditEntityLabel as entityLabel } from '@movivo/shared';
