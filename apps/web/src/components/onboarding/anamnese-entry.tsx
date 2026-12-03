'use client';

import * as React from 'react';

import { subscriptionPlanIdSchema } from '@movivo/shared';

import {
  AnamnesisApiError,
  describeAnamnesisError,
  getSession,
  startAnamnesis,
  type SessionEntry,
} from '@/lib/anamnesis-api';
import { captureFirstTouch } from '@/lib/first-touch';

import { OnboardingShell } from './onboarding-shell';
import { OnboardingWizard } from './onboarding-wizard';

async function resolveEntry(planParam: string | null): Promise<SessionEntry> {
  if (planParam) return startAnamnesis(subscriptionPlanIdSchema.catch('MONTHLY').parse(planParam));
  try {
    const resumed = await getSession();
    if (resumed.session.status !== 'EXPIRED') return resumed;
  } catch (error) {
    if (!(error instanceof AnamnesisApiError) || error.status === 0 || error.status >= 500) {
      throw error;
    }
  }
  return startAnamnesis('MONTHLY');
}

const START_FAILED_MESSAGE =
  'Tente novamente em instantes, ou fale com a gente pelo WhatsApp da MOVIVO.';

export function AnamneseEntry() {
  const [state, setState] = React.useState<SessionEntry | { error: string } | null>(null);
  const pending = React.useRef<Promise<SessionEntry> | null>(null);

  React.useEffect(() => {
    captureFirstTouch();
    let cancelled = false;
    pending.current ??= resolveEntry(new URLSearchParams(window.location.search).get('plano'));
    pending.current
      .then((entry) => {
        if (cancelled) return;
        window.history.replaceState(null, '', window.location.pathname);
        setState(entry);
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ error: describeAnamnesisError(error, START_FAILED_MESSAGE) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state && 'session' in state) {
    return (
      <OnboardingShell>
        <OnboardingWizard sessionRef={state.ref} initial={state.session} />
      </OnboardingShell>
    );
  }

  return (
    <OnboardingShell>
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
        {state ? (
          <>
            <h1 className="text-h2 font-semibold">Não conseguimos começar agora</h1>
            <p className="text-body text-muted-foreground">{state.error}</p>
          </>
        ) : (
          <p className="text-body text-muted-foreground" role="status">
            Preparando seu cadastro…
          </p>
        )}
      </div>
    </OnboardingShell>
  );
}
