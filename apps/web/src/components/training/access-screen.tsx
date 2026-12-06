'use client';

import {
  ArrowRight,
  CalendarCheck,
  ClipboardList,
  Dumbbell,
  LockKeyhole,
  TrendingUp,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import Image from 'next/image';
import type { ReactNode } from 'react';

export type AccessVariant = 'day' | 'check-in' | 'reassessment';

interface VariantCopy {
  icon: LucideIcon;
  title: string;
  lead: string;
  insideLabel: string;
  inside: ReadonlyArray<{ label: string; icon: LucideIcon }>;
  action: string;
}

const COPY: Record<AccessVariant, VariantCopy> = {
  day: {
    icon: LockKeyhole,
    title: 'Tudo pronto',
    lead: 'Seu dia em um só lugar. Link pessoal, sem login e sem senha.',
    insideLabel: 'No seu check-in',
    inside: [
      { label: 'Treino', icon: Dumbbell },
      { label: 'Alimentação', icon: Utensils },
      { label: 'Evolução', icon: TrendingUp },
    ],
    action: 'Abrir meu check-in',
  },
  'check-in': {
    icon: CalendarCheck,
    title: 'Check-in da semana',
    lead: 'Leva uns 3 minutos. Com o que você contar, a gente ajusta a sua próxima semana. Link pessoal, sem login e sem senha.',
    insideLabel: 'O que vamos perguntar',
    inside: [
      { label: 'Corpo', icon: Dumbbell },
      { label: 'Semana', icon: CalendarCheck },
      { label: 'Alimentação', icon: Utensils },
    ],
    action: 'Começar o check-in',
  },
  reassessment: {
    icon: ClipboardList,
    title: 'Reavaliação do ciclo',
    lead: 'Uns 5 minutos para montar o seu próximo ciclo de treino e de alimentação. Link pessoal, sem login e sem senha.',
    insideLabel: 'O que vamos revisar',
    inside: [
      { label: 'Resultados', icon: TrendingUp },
      { label: 'Treino', icon: Dumbbell },
      { label: 'Alimentação', icon: Utensils },
    ],
    action: 'Começar a reavaliação',
  },
};

export function AccessScreen({
  variant = 'day',
  firstName,
  busy,
  error,
  onOpen,
  children,
}: {
  variant?: AccessVariant;
  firstName: string;
  busy: boolean;
  error: string;
  onOpen: () => void;
  children?: ReactNode;
}) {
  const copy = COPY[variant];
  const Lead = copy.icon;
  const day = variant === 'day';
  const greeting = day ? `${copy.title}${firstName ? `, ${firstName}` : ''}.` : copy.title;
  const lead =
    !day && firstName
      ? `${firstName}, ${copy.lead.charAt(0).toLocaleLowerCase('pt-BR')}${copy.lead.slice(1)}`
      : copy.lead;
  return (
    <div className="onboarding-light flex min-h-dvh w-full flex-col overflow-x-hidden bg-white text-foreground">
      <header className="w-full bg-petroleo" aria-label="MOVIVO">
        <div className="mx-auto flex h-[72px] w-full max-w-[640px] items-center justify-center px-5 sm:h-20 sm:px-8">
          <Image
            src="/brand/movivo-logo-horizontal.svg"
            alt="MOVIVO"
            width={176}
            height={46}
            preload
            unoptimized
            className="h-auto w-[154px] sm:w-44"
          />
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-[640px] flex-1 flex-col px-5 pt-8 pb-6 sm:justify-center sm:px-8 sm:py-12">
        <section className="flex flex-1 flex-col items-center justify-center text-center sm:flex-none">
          <Lead aria-hidden="true" className="mx-auto mb-5 size-10 text-verde-pulso" />
          <h1 className="text-h1 font-extrabold tracking-tight text-balance text-foreground">
            {greeting}
          </h1>
          <p className="mt-3 max-w-md text-body leading-7 text-balance text-muted-foreground">
            {lead}
          </p>
          <ul
            aria-label={copy.insideLabel}
            className="mt-8 grid w-full max-w-sm grid-cols-3 gap-3 sm:mt-10"
          >
            {copy.inside.map(({ label, icon: Icon }) => (
              <li key={label} className="flex flex-col items-center gap-2">
                <span className="grid size-12 place-items-center rounded-full bg-verde-pulso/15 sm:size-14">
                  <Icon aria-hidden="true" className="size-6 text-petroleo" />
                </span>
                <span className="text-label font-bold text-foreground">{label}</span>
              </li>
            ))}
          </ul>
          {error ? (
            <p
              role="alert"
              className="mt-6 w-full rounded-xl border border-destructive bg-destructive/10 p-3 text-label text-petroleo"
            >
              {error}
            </p>
          ) : null}
          {children}
        </section>
        <button
          type="button"
          onClick={onOpen}
          disabled={busy}
          className="mt-8 flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-body font-semibold text-primary-foreground transition-colors hover:bg-primary/85 disabled:pointer-events-none disabled:bg-muted disabled:text-muted-foreground sm:mx-auto sm:mt-10 sm:max-w-sm"
        >
          {busy ? 'Abrindo...' : copy.action} <ArrowRight size={20} aria-hidden="true" />
        </button>
      </main>
    </div>
  );
}
