'use client';

import type { ControlCenterScript } from '@movivo/shared';
import { useState } from 'react';

import { CopyButton, FormDialog, FormField, INPUT_CLASS, SelectInput } from '../marketing/form-ui';
import { StudentPicker, type PickedStudent } from './student-picker';

type Param = NonNullable<ControlCenterScript['params']>[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE: Record<Param['kind'], RegExp | null> = {
  STUDENT: UUID,
  ACTOR: UUID,
  UUID,
  PHONE: /^\d{12,15}$/,
  EMAIL: /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/,
  TEXT: /^[\w.\-/:]{1,200}$/,
  CHOICE: null,
  FLAG: null,
};

const KIND_ERROR: Partial<Record<Param['kind'], string>> = {
  UUID: 'Use um id no formato UUID.',
  PHONE: 'Só números, com DDI e DDD (ex.: 5511912345678).',
  EMAIL: 'E-mail inválido.',
  TEXT: 'Use só letras, números, ponto, hífen, barra e dois-pontos.',
};

export function buildCommand(
  command: string,
  params: readonly Param[],
  values: Readonly<Record<string, string>>,
): { command: string; errors: Record<string, string> } {
  let result = command;
  const errors: Record<string, string> = {};
  for (const param of params) {
    const raw = (values[param.token] ?? '').trim();
    let piece = '';
    if (param.kind === 'FLAG') {
      piece = raw === 'on' ? (param.template ?? '') : '';
    } else if (!raw) {
      if (param.required) errors[param.token] = 'Obrigatório.';
    } else if (param.kind === 'CHOICE') {
      if (!param.options?.includes(raw)) errors[param.token] = 'Escolha uma opção.';
      else piece = param.template ? param.template.replace('{}', raw) : raw;
    } else if (!SAFE[param.kind]?.test(raw)) {
      errors[param.token] = KIND_ERROR[param.kind] ?? 'Valor inválido.';
    } else {
      piece = param.template ? param.template.replace('{}', raw) : raw;
    }
    result = result.replace(param.token, piece);
  }
  return { command: result.replace(/ {2,}/g, ' ').trim(), errors };
}

export function CommandBuilderDialog({
  script,
  actorId,
  onClose,
}: {
  script: ControlCenterScript | null;
  actorId: string | undefined;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [students, setStudents] = useState<Record<string, PickedStudent[]>>({});
  const params = script?.params ?? [];

  const effective: Record<string, string> = { ...values };
  for (const param of params) {
    if (param.kind === 'ACTOR' && actorId) effective[param.token] = actorId;
    if (param.kind === 'STUDENT') effective[param.token] = students[param.token]?.[0]?.id ?? '';
  }
  const built = script ? buildCommand(script.command ?? '', params, effective) : null;
  const ready = built !== null && Object.keys(built.errors).length === 0;

  const close = () => {
    setValues({});
    setStudents({});
    onClose();
  };

  return (
    <FormDialog
      open={script !== null}
      onOpenChange={(open) => (open ? null : close())}
      title={script ? `Montar comando: ${script.name}` : ''}
      description="O painel não roda scripts de terminal. Preencha e copie o comando pronto."
      submitLabel="Fechar"
      onSubmit={close}
      pending={false}
      error=""
    >
      <div className="grid gap-3">
        {params.map((param) =>
          param.kind === 'ACTOR' ? (
            <p key={param.token} className="text-xs text-muted-foreground">
              {param.label}: sua conta, preenchida automaticamente.
            </p>
          ) : param.kind === 'STUDENT' ? (
            <StudentPicker
              key={param.token}
              label={`${param.label}${param.required ? '' : ' (opcional)'}`}
              multiple={false}
              value={students[param.token] ?? []}
              onChange={(next) => setStudents((current) => ({ ...current, [param.token]: next }))}
            />
          ) : param.kind === 'FLAG' ? (
            <label key={param.token} className="flex items-center gap-2 text-label">
              <input
                type="checkbox"
                className="size-4 accent-[#0a7d52]"
                checked={values[param.token] === 'on'}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [param.token]: event.target.checked ? 'on' : '',
                  }))
                }
              />
              {param.label}
            </label>
          ) : param.kind === 'CHOICE' ? (
            <FormField
              key={param.token}
              label={`${param.label}${param.required ? '' : ' (opcional)'}`}
              hint={param.hint}
            >
              {(id) => (
                <SelectInput<string>
                  id={id}
                  value={values[param.token] ?? ''}
                  onChange={(value) =>
                    setValues((current) => ({ ...current, [param.token]: value }))
                  }
                  options={[
                    { value: '', label: param.required ? 'Escolha' : 'Nenhum' },
                    ...(param.options ?? []).map((option) => ({ value: option, label: option })),
                  ]}
                />
              )}
            </FormField>
          ) : (
            <FormField
              key={param.token}
              label={`${param.label}${param.required ? '' : ' (opcional)'}`}
              hint={
                built?.errors[param.token] && values[param.token]
                  ? built.errors[param.token]
                  : param.hint
              }
            >
              {(id) => (
                <input
                  id={id}
                  className={INPUT_CLASS}
                  inputMode={param.kind === 'PHONE' ? 'numeric' : undefined}
                  value={values[param.token] ?? ''}
                  maxLength={200}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      [param.token]:
                        param.kind === 'PHONE'
                          ? event.target.value.replace(/\D/g, '')
                          : event.target.value,
                    }))
                  }
                />
              )}
            </FormField>
          ),
        )}

        <div className="grid gap-1.5">
          <span className="text-xs font-semibold">Comando</span>
          <div className="flex items-start gap-2">
            <code
              aria-label="Comando montado"
              className="min-w-0 flex-1 rounded-lg bg-secondary px-3 py-2 font-mono text-[11px] break-all"
            >
              {built?.command}
            </code>
            {ready && built ? <CopyButton text={built.command} /> : null}
          </div>
          {!ready ? (
            <p className="text-xs text-muted-foreground">
              Preencha os campos obrigatórios para copiar.
            </p>
          ) : null}
        </div>
      </div>
    </FormDialog>
  );
}
