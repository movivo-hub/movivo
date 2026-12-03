import type { Metadata } from 'next';
import Image from 'next/image';

import { LoginForm } from '@/components/dashboard/login-form';
import { safeNextPath } from '@/lib/safe-next-path';

export const metadata: Metadata = {
  title: { absolute: 'Movivo - Plataforma Interna' },
  description: 'Acesso restrito à operação interna da MOVIVO.',
  robots: { index: false, follow: false, nocache: true },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; next?: string }>;
}) {
  const { erro, next } = await searchParams;
  const initialError =
    erro === 'sem-permissao'
      ? 'Esta conta não tem permissão para acessar o Control Center.'
      : erro === 'sessao-expirada'
        ? 'Sua sessão expirou. Entre novamente.'
        : '';
  return (
    <main className="login-fixed grid min-h-dvh place-items-center bg-background px-4 py-10 text-foreground">
      <section
        aria-labelledby="login-title"
        className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-sm"
      >
        <h1 id="login-title" className="sr-only">
          Entrar no MOVIVO Control Center
        </h1>
        <div className="flex flex-col items-center justify-center gap-2 bg-petroleo px-6 py-8">
          <Image
            src="/brand/movivo-logo-horizontal.svg"
            alt="MOVIVO"
            width={176}
            height={46}
            unoptimized
            className="h-auto w-44"
          />
        </div>
        <div className="p-6 sm:p-8">
          <LoginForm initialError={initialError} next={safeNextPath(next)} />
        </div>
      </section>
    </main>
  );
}
