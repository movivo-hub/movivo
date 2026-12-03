'use client';

import type { CoachedModality } from '@movivo/shared';
import { Dumbbell, Footprints, Sparkles, Timer, Wrench } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState, type ComponentType } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { requestModalityProtocol, startManualProtocol } from '@/lib/control-center-api';
import { cn } from '@/lib/utils';

const MODALITIES: readonly {
  value: CoachedModality;
  label: string;
  hint: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}[] = [
  { value: 'STRENGTH', label: 'Musculação', hint: 'Força e hipertrofia', icon: Dumbbell },
  { value: 'RUNNING', label: 'Corrida', hint: 'Rua, esteira ou pista', icon: Footprints },
  { value: 'HYROX', label: 'HYROX', hint: 'Corrida e estações', icon: Timer },
];

export const MODALITY_LABEL: Readonly<Record<CoachedModality, string>> = {
  STRENGTH: 'Musculação',
  RUNNING: 'Corrida',
  HYROX: 'HYROX',
};

export function modalityList(modalities: readonly CoachedModality[]): string {
  const names = modalities.map((m) => MODALITY_LABEL[m]);
  return names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function ModalityProtocolDialog({
  open,
  onOpenChange,
  studentId,
  current,
  failureCaseId,
  onQueued,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentId: string;
  current: readonly CoachedModality[];
  failureCaseId?: string;
  onQueued?: () => void;
}) {
  const router = useRouter();
  const instructionId = useId();
  const [chosen, setChosen] = useState<CoachedModality[]>(() =>
    current.length > 0 ? [...current] : ['STRENGTH'],
  );
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState<'AI' | 'MANUAL' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);

  const toggle = (value: CoachedModality) =>
    setChosen((list) =>
      list.includes(value) ? list.filter((m) => m !== value) : [...list, value].slice(0, 3),
    );

  async function generate() {
    setBusy('AI');
    setError(null);
    try {
      await requestModalityProtocol(studentId, {
        modalities: chosen,
        ...(instruction.trim() ? { instruction: instruction.trim() } : {}),
      });
      setQueued(true);
      onQueued?.();
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível pedir o protocolo aos agentes.'));
    } finally {
      setBusy(null);
    }
  }

  async function buildManually() {
    setBusy('MANUAL');
    setError(null);
    try {
      const { exceptionCaseId } = await startManualProtocol(studentId, {
        kind: 'TRAINING',
        modalities: chosen,
        ...(failureCaseId ? { failureCaseId } : {}),
      });
      router.push(`/dashboard/fila/${exceptionCaseId}`);
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível montar o rascunho.'));
      setBusy(null);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setQueued(false);
          setError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Protocolo de treino</DialogTitle>
          <DialogDescription>
            Escolha as modalidades do aluno. Vale mesmo que ele tenha marcado outra na anamnese.
          </DialogDescription>
        </DialogHeader>

        {queued ? (
          <div role="status" className="space-y-3 rounded-lg border border-border p-4 text-label">
            <p className="font-medium">Pedido enviado aos agentes.</p>
            <p className="text-muted-foreground">
              O protocolo de {modalityList(chosen)} chega à Fila do Profissional em alguns minutos,
              como revisão opcional. Você pode revisar e editar antes de ele sair.
            </p>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Fechar
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            <fieldset>
              <legend className="mb-2 text-xs font-medium text-muted-foreground">
                Modalidades
              </legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {MODALITIES.map(({ value, label, hint, icon: Icon }) => {
                  const checked = chosen.includes(value);
                  return (
                    <label
                      key={value}
                      className={cn(
                        'flex cursor-pointer flex-col gap-1 rounded-lg border p-3 transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring',
                        checked
                          ? 'border-verde-pulso bg-verde-pulso/10'
                          : 'border-border hover:bg-secondary',
                      )}
                    >
                      <span className="flex items-center gap-2 text-label font-medium">
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={checked}
                          onChange={() => toggle(value)}
                        />
                        <Icon aria-hidden className="size-4" />
                        {label}
                      </span>
                      <span className="text-xs text-muted-foreground">{hint}</span>
                    </label>
                  );
                })}
              </div>
              {chosen.length > 1 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Prioridade na ordem em que foram marcadas: {modalityList(chosen)}.
                </p>
              ) : null}
            </fieldset>

            <div>
              <label htmlFor={instructionId} className="text-xs font-medium text-muted-foreground">
                Orientação para os agentes (opcional, só para “Gerar com IA”)
              </label>
              <textarea
                id={instructionId}
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                rows={3}
                maxLength={1000}
                placeholder="Ex.: corrida 2× por semana, uma delas longa no sábado."
                className="mt-1 w-full rounded-md border border-input bg-card p-2 text-label"
              />
            </div>

            {error ? (
              <p role="alert" className="text-label text-coral">
                {error}
              </p>
            ) : null}

            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                type="button"
                disabled={chosen.length === 0 || busy !== null}
                onClick={() => void generate()}
              >
                <Sparkles aria-hidden="true" className="size-4" />
                {busy === 'AI' ? 'Pedindo…' : 'Gerar com IA'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={chosen.length === 0 || busy !== null}
                onClick={() => void buildManually()}
              >
                <Wrench aria-hidden="true" className="size-4" />
                {busy === 'MANUAL' ? 'Abrindo o editor…' : 'Montar do zero'}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Gerar com IA: os agentes montam o protocolo completo e ele entra na Fila. Montar do
              zero: abre o editor com uma sessão de exemplo por modalidade; o aluno só recebe depois
              que você aprovar.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function useNutritionDraftFromFailure(studentId: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async (failureCaseId: string) => {
    setBusy(true);
    setError(null);
    try {
      const { exceptionCaseId } = await startManualProtocol(studentId, {
        kind: 'NUTRITION',
        failureCaseId,
      });
      router.push(`/dashboard/fila/${exceptionCaseId}`);
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível abrir o rascunho do plano alimentar.'));
      setBusy(false);
    }
  };
  return { start, busy, error };
}
