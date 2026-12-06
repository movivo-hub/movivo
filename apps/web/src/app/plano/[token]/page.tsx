import type { Metadata } from 'next';

import { planReadSchema, type PlanRead } from '@movivo/shared';

import { PlanView } from '@/components/plano/plan-view';
import { publicEnv } from '@/lib/env';

export const metadata: Metadata = {
  title: 'Seu plano',
  robots: { index: false },
};

async function fetchPlan(token: string): Promise<PlanRead | null> {
  let res: Response;
  try {
    res = await fetch(
      `${(process.env.MOVIVO_API_URL?.trim() || publicEnv.apiUrl).replace(/\/$/, '')}/plans/by-token/${encodeURIComponent(token)}`,
      { cache: 'no-store', headers: { Accept: 'application/json' } },
    );
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const parsed = planReadSchema.safeParse(await res.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="protocolo-light flex min-h-dvh w-full flex-col bg-white text-foreground">
      <header className="w-full bg-petroleo" aria-label="MOVIVO">
        <div className="mx-auto flex h-[72px] w-full max-w-4xl items-center justify-center px-5 sm:h-24 sm:px-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/movivo-logo-horizontal.svg"
            alt="MOVIVO"
            className="h-auto w-[154px] sm:w-48"
          />
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-10 px-5 py-8 sm:px-8 sm:py-12">
        {children}
      </div>
    </div>
  );
}

export default async function PlanoPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const plan = await fetchPlan(token);
  if (!plan) {
    return (
      <Shell>
        <main id="conteudo" className="flex flex-1 flex-col justify-center gap-4">
          <p className="font-mono text-label uppercase tracking-[0.14em] text-petroleo">
            Link indisponível
          </p>
          <h1 className="text-h1 font-bold text-petroleo">Não encontramos este plano</h1>
          <p className="max-w-prose text-body text-muted-foreground">
            O link pode ter expirado ou estar incorreto. Abra o link mais recente enviado no seu
            WhatsApp, ou fale com a gente por lá.
          </p>
        </main>
      </Shell>
    );
  }
  return (
    <Shell>
      <PlanView
        plan={plan}
        pdfBaseUrl={`${publicEnv.apiUrl.replace(/\/$/, '')}/plans/by-token/${encodeURIComponent(token)}/pdf`}
      />
    </Shell>
  );
}
