'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { staffPasswordSchema } from '@movivo/shared';

import { Button } from '@/components/ui/button';
import { publicEnv } from '@/lib/env';

import { INPUT_CLASS } from '../marketing/form-ui';

type Info = { name: string | null; email: string; role: string };

export function InviteForm({ token }: { token: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [state, setState] = useState<'loading' | 'invalid' | 'form' | 'done'>('loading');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const base = publicEnv.apiUrl.replace(/\/+$/, '');

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${base}/auth/invite/${encodeURIComponent(token)}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('invalid');
        setInfo((await response.json()) as Info);
        setState('form');
      })
      .catch((cause: unknown) => {
        if ((cause as { name?: string })?.name !== 'AbortError') setState('invalid');
      });
    return () => controller.abort();
  }, [base, token]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    const parsed = staffPasswordSchema.safeParse(password);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Senha inválida.');
    if (password !== confirm) return setError('As senhas não conferem.');
    setPending(true);
    try {
      const response = await fetch(`${base}/auth/invite/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
        throw new Error(
          typeof body?.message === 'string' ? body.message : 'Não foi possível criar a senha.',
        );
      }
      setPassword('');
      setConfirm('');
      setState('done');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível criar a senha.');
    } finally {
      setPending(false);
    }
  };

  if (state === 'loading')
    return <p className="mt-4 text-label text-muted-foreground">Carregando convite…</p>;
  if (state === 'invalid') {
    return (
      <p className="mt-4 text-label text-muted-foreground">
        Este convite é inválido ou expirou (vale 72 horas). Peça um novo a quem convidou você.
      </p>
    );
  }
  if (state === 'done') {
    return (
      <div className="mt-4 grid gap-4">
        <p className="text-label">
          Senha criada. No primeiro acesso você vai cadastrar o aplicativo autenticador.
        </p>
        <Button asChild className="h-11">
          <Link href="/entrar">Entrar na plataforma</Link>
        </Button>
      </div>
    );
  }
  return (
    <form className="mt-4 grid gap-4" onSubmit={(event) => void submit(event)}>
      <p className="text-label text-muted-foreground">
        Olá{info?.name ? `, ${info.name.split(' ')[0]}` : ''}! Você entra como{' '}
        <strong>{info?.role}</strong> com o e-mail <strong>{info?.email}</strong>. Crie sua senha:
      </p>
      <label className="grid gap-1.5 text-xs font-semibold">
        Senha
        <input
          type="password"
          autoComplete="new-password"
          className={INPUT_CLASS}
          value={password}
          maxLength={128}
          onChange={(event) => setPassword(event.target.value)}
        />
        <span className="font-normal text-muted-foreground">
          12 ou mais caracteres, com letras e números.
        </span>
      </label>
      <label className="grid gap-1.5 text-xs font-semibold">
        Repita a senha
        <input
          type="password"
          autoComplete="new-password"
          className={INPUT_CLASS}
          value={confirm}
          maxLength={128}
          onChange={(event) => setConfirm(event.target.value)}
        />
      </label>
      {error ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? 'Criando…' : 'Criar senha'}
      </Button>
    </form>
  );
}
