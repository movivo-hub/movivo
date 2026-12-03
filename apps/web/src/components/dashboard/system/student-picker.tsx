'use client';

import { Search, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { ControlCenterScriptTargetsResponse } from '@movivo/shared';

import { searchScriptTargets } from '@/lib/system-api';
import { cn } from '@/lib/utils';

import { StatusBadge } from '../control-center-table';
import { INPUT_CLASS } from '../marketing/form-ui';

export interface PickedStudent {
  id: string;
  name: string | null;
}

type Found = ControlCenterScriptTargetsResponse['data']['students'][number];

const MAX_SELECTED = 50;

export function StudentPicker({
  value,
  onChange,
  multiple = true,
  label = 'Alunos',
}: {
  value: readonly PickedStudent[];
  onChange: (next: PickedStudent[]) => void;
  multiple?: boolean;
  label?: string;
}) {
  const inputId = useId();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError('');
      searchScriptTargets(query, controller.signal)
        .then((response) => setFound(response.data.students))
        .catch((caught: unknown) => {
          if (caught instanceof DOMException && caught.name === 'AbortError') return;
          setError(caught instanceof Error ? caught.message : 'Não foi possível buscar os alunos.');
        })
        .finally(() => setLoading(false));
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const selected = new Set(value.map((student) => student.id));
  const toggle = (student: Found) => {
    if (!multiple)
      return onChange(selected.has(student.id) ? [] : [{ id: student.id, name: student.name }]);
    if (selected.has(student.id)) return onChange(value.filter((item) => item.id !== student.id));
    if (value.length >= MAX_SELECTED) return;
    onChange([...value, { id: student.id, name: student.name }]);
  };

  return (
    <div className="grid gap-2">
      <label htmlFor={inputId} className="text-xs font-semibold">
        {label}
      </label>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          id={inputId}
          type="search"
          className={cn(INPUT_CLASS, 'pl-9')}
          placeholder="Buscar pelo nome"
          value={query}
          maxLength={80}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {value.length ? (
        <ul aria-label="Alunos escolhidos" className="flex flex-wrap gap-1.5">
          {value.map((student) => (
            <li key={student.id}>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs"
                aria-label={`Tirar ${student.name ?? 'aluno sem nome'}`}
                onClick={() => onChange(value.filter((item) => item.id !== student.id))}
              >
                {student.name ?? 'Sem nome'}
                <X aria-hidden="true" className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="max-h-56 overflow-y-auto rounded-xl border border-border">
        {error ? (
          <p role="alert" className="p-3 text-xs text-[#b4441f] dark:text-coral">
            {error}
          </p>
        ) : loading && !found.length ? (
          <p className="p-3 text-xs text-muted-foreground">Buscando…</p>
        ) : !found.length ? (
          <p className="p-3 text-xs text-muted-foreground">Nenhum aluno encontrado.</p>
        ) : (
          <ul className="divide-y divide-border" aria-label="Resultado da busca">
            {found.map((student) => (
              <li key={student.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-secondary/50">
                  <input
                    type={multiple ? 'checkbox' : 'radio'}
                    name={multiple ? undefined : `${inputId}-single`}
                    className="size-4 accent-[#0a7d52]"
                    checked={selected.has(student.id)}
                    onChange={() => toggle(student)}
                  />
                  <span className="min-w-0 flex-1 truncate text-label">
                    {student.name ?? 'Sem nome'}
                    <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
                      #{student.id.slice(0, 8)}
                    </span>
                  </span>
                  <StatusBadge tone={student.eligible ? 'positive' : 'quiet'}>
                    {student.eligible ? 'Elegível' : 'Fora das regras'}
                  </StatusBadge>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      {multiple ? (
        <p className="text-xs text-muted-foreground">
          {value.length}/{MAX_SELECTED} escolhidos. Quem está fora das regras (sem plano ativo,
          assinatura ou consentimento) é ignorado pela varredura.
        </p>
      ) : null}
    </div>
  );
}
