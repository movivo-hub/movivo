'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { LINK_DESTINATIONS, type LinkDestination } from '@movivo/shared';

import { AccessScreen, type AccessVariant } from '@/components/training/access-screen';

function variantOf(next: LinkDestination): AccessVariant {
  if (next === '/check-in') return 'check-in';
  if (next === '/reavaliacao') return 'reassessment';
  return 'day';
}

export function MagicAccess({ fixedNext }: { fixedNext?: '/check-in' | '/reavaliacao' }) {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [date, setDate] = useState('');
  const [next, setNext] = useState<LinkDestination>(fixedNext ?? '/hoje');
  const [firstName, setFirstName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resendNotice, setResendNotice] = useState('');
  const [resending, setResending] = useState(false);

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const value = hash.get('token') ?? '';
    const requestedDate = hash.get('date') ?? '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) setDate(requestedDate);
    const requestedNext = LINK_DESTINATIONS.find((path) => path === hash.get('next'));
    if (!fixedNext && requestedNext) setNext(requestedNext);
    if (value) {
      setToken(value);
      fetch(`/api/training/access/peek?token=${encodeURIComponent(value)}`, { cache: 'no-store' })
        .then((response) => response.json())
        .then((data: { firstName?: string | null }) => setFirstName(data.firstName ?? ''))
        .catch(() => {});
    }
    history.replaceState(null, '', window.location.pathname);
  }, [fixedNext]);

  async function hasActiveSession(): Promise<boolean> {
    const existing = await fetch('/api/training/day', { cache: 'no-store' });
    return existing.ok;
  }

  const workoutPath = date ? `${next}?date=${date}` : next;

  async function openWorkout() {
    if (!token) {
      if (await hasActiveSession()) return router.replace(workoutPath);
      setError(
        'Link incompleto ou antigo. Abra a mensagem mais recente do WhatsApp ou peça um novo por lá.',
      );
      return;
    }
    setBusy(true);
    setError('');
    const response = await fetch('/api/training/access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    if (response.ok) {
      router.replace(workoutPath);
      return;
    }
    if (await hasActiveSession()) return router.replace(workoutPath);
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    setError(body?.message ?? 'Não foi possível abrir este link.');
    setBusy(false);
  }

  async function resendLink() {
    setResending(true);
    setResendNotice('');
    try {
      const response = await fetch('/api/training/access/resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, next }),
      });
      const data = (await response.json().catch(() => null)) as { status?: string } | null;
      setResendNotice(
        response.ok && data?.status === 'SENT'
          ? 'Enviamos um novo link para o seu WhatsApp. Abra no navegador de sempre, fora da guia anônima.'
          : response.ok
            ? 'Você já pediu um novo link há pouco. Confira o seu WhatsApp.'
            : 'Não foi possível enviar um novo link agora. Tente de novo em instantes.',
      );
    } catch {
      setResendNotice('Não foi possível enviar um novo link agora. Tente de novo em instantes.');
    } finally {
      setResending(false);
    }
  }

  return (
    <AccessScreen
      variant={variantOf(next)}
      firstName={firstName}
      busy={busy}
      error={error}
      onOpen={openWorkout}
    >
      {error && token ? (
        <div className="mt-4 flex flex-col items-center gap-3">
          <p className="text-label text-muted-foreground">
            Cada link vale por dois dias e abre uma vez só. Receba um novo e abra no navegador de
            sempre, fora da guia anônima.
          </p>
          <button
            type="button"
            onClick={resendLink}
            disabled={resending}
            className="h-11 rounded-xl border border-primary px-5 text-label font-semibold text-primary disabled:opacity-60"
          >
            {resending ? 'Enviando...' : 'Receber novo link no WhatsApp'}
          </button>
          {resendNotice ? (
            <p role="status" className="text-label text-petroleo">
              {resendNotice}
            </p>
          ) : null}
        </div>
      ) : null}
    </AccessScreen>
  );
}
