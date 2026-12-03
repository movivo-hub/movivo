'use client';

import { ShieldCheck } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';

import { confirmIdentity, isStepUpRequired } from '@/lib/step-up';

import { FormDialog, FormField, INPUT_CLASS, useAction } from '../marketing/form-ui';

export function useStepUp() {
  const [open, setOpen] = useState(false);
  const pending = useRef<{ resolve: (ok: boolean) => void } | null>(null);

  const ask = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        pending.current = { resolve };
        setOpen(true);
      }),
    [],
  );

  const guard = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T> => {
      try {
        return await action();
      } catch (error) {
        if (!isStepUpRequired(error)) throw error;
        if (!(await ask())) {
          throw new Error('Ação cancelada: a confirmação não foi feita.', { cause: error });
        }
        return action();
      }
    },
    [ask],
  );

  const dialog = (
    <StepUpDialog
      open={open}
      onDone={(ok) => {
        setOpen(false);
        pending.current?.resolve(ok);
        pending.current = null;
      }}
    />
  );

  return { guard, ask, dialog };
}

export function StepUpDialog({ open, onDone }: { open: boolean; onDone: (ok: boolean) => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const action = useAction();

  const close = (ok: boolean) => {
    setPassword('');
    setCode('');
    action.setError('');
    onDone(ok);
  };

  const submit = async () => {
    if (!password) return action.setError('Informe a senha.');
    const ok = await action.run(() => confirmIdentity(password, code.replace(/\s/g, '')));
    if (ok) close(true);
    else setCode('');
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => (next ? null : close(false))}
      title="Confirme que é você"
      description="Ações críticas pedem a senha e o código do aplicativo autenticador. A confirmação vale 5 minutos nesta sessão."
      submitLabel="Confirmar"
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
    >
      <div className="flex items-center gap-2 rounded-xl bg-secondary/60 p-3 text-xs text-muted-foreground">
        <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
        Fica registrado na trilha de auditoria.
      </div>
      <FormField label="Senha">
        {(id) => (
          <input
            id={id}
            type="password"
            autoComplete="current-password"
            className={INPUT_CLASS}
            value={password}
            maxLength={256}
            onChange={(event) => setPassword(event.target.value)}
          />
        )}
      </FormField>
      <FormField
        label="Código do autenticador"
        hint="6 dígitos do aplicativo (Google Authenticator, 1Password...)."
      >
        {(id) => (
          <input
            id={id}
            inputMode="numeric"
            autoComplete="one-time-code"
            className={INPUT_CLASS}
            value={code}
            maxLength={8}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
          />
        )}
      </FormField>
    </FormDialog>
  );
}
