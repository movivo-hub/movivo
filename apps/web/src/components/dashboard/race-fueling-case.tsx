'use client';

import {
  ERGOGENIC_LABELS,
  FUELING_STEP_PHASE_LABELS,
  FUELING_TRIAL_FOCUS_LABELS,
  fuelingProtocolSchema,
  RACE_READINESS_LABELS,
  type ExceptionDecision,
  type ExceptionDetail,
  type FuelingLimits,
  type FuelingProtocol,
  type FuelingStep,
  type FuelingStepPhase,
  type FuelingTrialPlan,
} from '@movivo/shared';
import { ArrowLeft, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useId, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
  approveException,
  getRaceFuelingByCase,
  regenerateRaceFueling,
  rejectException,
  saveRaceFueling,
  type RaceFuelingCaseView,
} from '@/lib/control-center-api';
import { decisionLine, reviewStatus } from '@/lib/protocol-case';
import { num, perHourText, rangeText, raceDateTime, TRIAL_SESSION_LABEL } from '@/lib/race-labels';
import { cn } from '@/lib/utils';

import { AnamnesisAnswersButton } from './anamnesis-answers';
import { ConfirmAction } from './confirm-action';
import { useControlCenterResource } from './control-center-ui';
import { NumField, TextInput } from './plan-fields';
import { ReviewUrgencyBadge, useNow } from './review-urgency';
import {
  ClassificationBadge,
  declaredGoalText,
  ergogenicLines,
  Fact,
  raceLine,
  recommendedGoalText,
  TrialsTable,
} from './student-races';

const FORBIDDEN = 'Só o nutricionista (CRN) revisa o protocolo de prova.';
const PHASES: readonly FuelingStepPhase[] = ['DAYS_BEFORE', 'RACE_MORNING', 'DURING', 'AFTER'];
const NOTE_BOX =
  'mt-1.5 min-h-24 w-full resize-none rounded-md border border-input bg-background p-2.5 text-label text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring';

function Card({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-label={title}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-h3 font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function SubTitle({ children }: { children: ReactNode }) {
  return <h3 className="mt-4 text-label font-semibold first:mt-0">{children}</h3>;
}

export function RaceFuelingCase({
  detail,
  decisions,
  onChanged,
}: {
  detail: ExceptionDetail;
  decisions: readonly ExceptionDecision[] | null;
  onChanged: () => Promise<void>;
}) {
  const { case: item, proposal, student } = detail;
  const now = useNow();
  const load = useCallback(
    (signal?: AbortSignal) => getRaceFuelingByCase(item.id, signal),
    [item.id],
  );
  const resource = useControlCenterResource(load);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const [queued, setQueued] = useState(false);
  const open = item.status !== 'RESOLVED';
  const canAct = open && item.canResolve && proposal?.status === 'PENDING';
  const status = reviewStatus(item, now);
  const data = resource.data;

  return (
    <article className="mx-auto w-full max-w-[100rem] space-y-6">
      <nav
        className="flex flex-wrap items-center justify-between gap-3"
        aria-label="Navegação do caso"
      >
        <Link
          href="/dashboard/fila"
          className="inline-flex min-h-11 items-center gap-1.5 text-label text-muted-foreground hover:text-foreground lg:min-h-10"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Voltar para a Fila do Profissional
        </Link>
        <AnamnesisAnswersButton caseId={item.id} />
      </nav>

      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <ReviewUrgencyBadge
            reviewUrgency={item.reviewUrgency}
            autoReleaseAt={item.autoReleaseAt}
          />
        </div>
        <h1 className="text-h1 font-bold">Protocolo de suplementação da prova</h1>
        <p className="text-label text-muted-foreground">
          {student ? (
            <Link
              href={`/dashboard/alunos/${student.id}`}
              className="font-medium text-foreground underline-offset-4 hover:underline"
            >
              {student.name ?? 'Aluno sem nome'}
            </Link>
          ) : (
            'Aluno sem nome'
          )}
          {data?.race ? ` · ${data.race.name} · ${raceLine(data.race)}` : null}
        </p>
      </header>

      <section
        aria-label="Situação da revisão"
        className={cn(
          'rounded-xl border bg-card p-4 text-label',
          status.tone === 'attention' ? 'border-coral' : 'border-border',
        )}
      >
        <p className="font-semibold">{status.headline}</p>
        <p className="mt-1 text-muted-foreground">{status.detail}</p>
        {data?.protocol.clinical ? (
          <p className="mt-1">
            Caso clínico: o protocolo só chega ao aluno depois que você revisar e liberar.
          </p>
        ) : null}
        {open && item.reviewUrgency === 'OPTIONAL' && item.autoReleaseAt ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Liberação automática: {raceDateTime(item.autoReleaseAt)}
          </p>
        ) : null}
      </section>

      {queued ? (
        <p role="status" className="rounded-xl border border-border bg-card p-4 text-label">
          Pedido enviado. Os agentes refazem o protocolo com a sua orientação e o novo chega à Fila
          do Profissional como um caso novo.
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-label text-muted-foreground">
          {notice}
        </p>
      ) : null}

      {!data ? (
        resource.loading && !resource.error ? (
          <p role="status" className="text-label text-muted-foreground">
            Carregando o protocolo de prova…
          </p>
        ) : (
          <section role="alert" className="rounded-xl border border-coral bg-card p-4 sm:p-5">
            <p className="text-label">{resource.forbidden ? FORBIDDEN : resource.error}</p>
            {!resource.forbidden ? (
              <Button className="mt-3" variant="outline" onClick={() => void resource.refresh()}>
                Tentar novamente
              </Button>
            ) : null}
          </section>
        )
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
          <div className="min-w-0 space-y-6">
            <AssessmentCard data={data} />
            <LimitsCard limits={data.protocol.limits} />
            {editing ? (
              <ProtocolEditor
                key={data.protocol.id + data.protocol.version}
                protocolId={data.protocol.id}
                initial={data.protocol.protocol}
                limits={data.protocol.limits}
                onCancel={() => setEditing(false)}
                onSaved={(saved) => {
                  resource.setData({ ...data, protocol: saved });
                  setEditing(false);
                  setNotice('Protocolo salvo. Aprove para liberar ao aluno.');
                }}
              />
            ) : (
              <ProtocolView
                protocol={data.protocol.protocol}
                action={
                  canAct && !queued && data.protocol.status === 'PENDING_REVIEW' ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setNotice('');
                        setEditing(true);
                      }}
                    >
                      <Pencil aria-hidden="true" className="size-4" />
                      Editar protocolo
                    </Button>
                  ) : null
                }
              />
            )}
            <Card title="Testes nos treinos">
              <TrialsTable trials={data.trials} />
            </Card>
            <Card title="Trilha de decisões">
              {decisions && decisions.length > 0 ? (
                <ol className="space-y-2">
                  {decisions.map((row) => {
                    const line = decisionLine(row);
                    return (
                      <li key={row.proposalId} className="text-xs">
                        <span className="font-medium text-foreground">{line.action}</span>
                        <span className="block text-muted-foreground">
                          {line.outcome} · {raceDateTime(row.createdAt)}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="text-xs text-muted-foreground">Sem decisões registradas.</p>
              )}
            </Card>
          </div>
          <aside className="space-y-4 lg:sticky lg:top-20">
            {canAct && !editing && !queued ? (
              <DecisionCard
                caseId={item.id}
                protocolId={data.protocol.id}
                onQueued={async () => {
                  setQueued(true);
                  await onChanged();
                }}
                onDone={onChanged}
              />
            ) : null}
          </aside>
        </div>
      )}
    </article>
  );
}

function AssessmentCard({ data }: { data: RaceFuelingCaseView }) {
  const { assessment, race } = data;
  if (!assessment || !race) {
    return (
      <Card title="Avaliação da meta">
        <p className="text-label text-muted-foreground">A avaliação da meta ainda não foi feita.</p>
      </Card>
    );
  }
  return (
    <Card title="Avaliação da meta">
      <ClassificationBadge classification={assessment.classification} />
      <dl className="mt-2">
        <Fact label="Meta declarada pelo aluno">{declaredGoalText(race)}</Fact>
        <Fact label="Meta realista recomendada">{recommendedGoalText(assessment, race)}</Fact>
        <Fact label="Base para a distância">{RACE_READINESS_LABELS[assessment.readiness]}</Fact>
      </dl>
      {assessment.reasons.length > 0 ? (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-label">
          {assessment.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function LimitsCard({ limits }: { limits: FuelingLimits }) {
  return (
    <Card title="Limites calculados para este aluno">
      <p className="mb-2 text-xs text-muted-foreground">
        Calculados pelo código a partir da metodologia publicada. A edição fora deles é recusada.
      </p>
      <dl>
        <Fact label="Duração esperada da prova">{limits.expectedMinutes} min</Fact>
        <Fact label="Peso considerado">
          {limits.bodyMassKg !== null ? `${num(limits.bodyMassKg)} kg` : 'Não informado'}
        </Fact>
        <Fact label="Carboidrato por hora">{rangeText(limits.carbGPerHour, 'g/h')}</Fact>
        <Fact label="Líquido por hora">{rangeText(limits.fluidMlPerHour, 'ml/h')}</Fact>
        <Fact label="Sódio por hora">{rangeText(limits.sodiumMgPerHour, 'mg/h')}</Fact>
        <Fact label="Taxa de suor medida">
          {limits.sweatRateMlPerHour !== null
            ? `${num(limits.sweatRateMlPerHour, 0)} ml/h`
            : 'Ainda não medida'}
        </Fact>
        <Fact label="Carga de carboidrato">
          {limits.carbLoading
            ? `${rangeText(limits.carbLoading.gPerKgPerDay, 'g/kg por dia')}, por ${limits.carbLoading.days} ${limits.carbLoading.days === 1 ? 'dia' : 'dias'}`
            : 'Não indicada para esta prova'}
        </Fact>
        <Fact label="Refeição pré-prova">
          {rangeText(limits.preRaceMeal.carbGPerKg, 'g/kg')} de carboidrato,{' '}
          {rangeText(limits.preRaceMeal.hoursBefore, 'h')} antes da largada
        </Fact>
        <Fact label="Recursos ergogênicos liberados">
          {limits.ergogenics.length > 0
            ? limits.ergogenics
                .map((item) => `${ERGOGENIC_LABELS[item.kind]}: ${rangeText(item.dose, item.unit)}`)
                .join(' | ')
            : 'Nenhum'}
        </Fact>
        <Fact label="Testes exigidos nos treinos">
          {limits.trialsRequired} (o último até {limits.lastTrialDaysBefore} dias antes da prova)
        </Fact>
        <Fact label="Modo conservador">
          {limits.conservative
            ? 'Sim: a prova está perto demais para testar; só o que o aluno já usa'
            : 'Não'}
        </Fact>
      </dl>
    </Card>
  );
}

function ProtocolView({ protocol, action }: { protocol: FuelingProtocol; action: ReactNode }) {
  const ergogenics = ergogenicLines(protocol);
  return (
    <Card title="Protocolo proposto" action={action}>
      <p className="max-w-prose text-body">{protocol.summary}</p>
      <dl className="mt-3">
        <Fact label="Alvos por hora de prova">{perHourText(protocol.targets)}</Fact>
      </dl>
      {PHASES.map((phase) => {
        const steps = protocol.steps.filter((step) => step.phase === phase);
        if (steps.length === 0) return null;
        return (
          <div key={phase}>
            <SubTitle>{FUELING_STEP_PHASE_LABELS[phase]}</SubTitle>
            <ol className="mt-1 space-y-2 text-label">
              {steps.map((step, index) => (
                <li key={`${phase}-${index}`} className="border-l-2 border-border pl-3">
                  <span className="text-xs font-medium text-muted-foreground">{step.when}</span>
                  <span className="block">{step.instruction}</span>
                  {step.items.length > 0 ? (
                    <ul className="mt-0.5 text-xs text-muted-foreground">
                      {step.items.map((entry) => (
                        <li key={`${entry.name}-${entry.amount}`}>
                          {entry.name}: {entry.amount}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>
        );
      })}
      <SubTitle>Recursos ergogênicos</SubTitle>
      {ergogenics.length > 0 ? (
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-label">
          {ergogenics.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-label text-muted-foreground">Nenhum.</p>
      )}
      <SubTitle>Testes planejados</SubTitle>
      {protocol.trials.length > 0 ? (
        <ol className="mt-1 space-y-1.5 text-label">
          {protocol.trials.map((trial) => (
            <li key={trial.stage}>
              <span className="font-medium">
                Etapa {trial.stage} · {FUELING_TRIAL_FOCUS_LABELS[trial.focus]} ·{' '}
                {TRIAL_SESSION_LABEL[trial.session]}
              </span>
              <span className="block text-xs text-muted-foreground">
                {num(trial.carbGPerHour)} g/h · {num(trial.fluidMlPerHour)} ml/h ·{' '}
                {num(trial.sodiumMgPerHour)} mg/h
                {trial.ergogenic ? ` · ${ERGOGENIC_LABELS[trial.ergogenic]}` : ''}
              </span>
              <span className="block text-xs">{trial.instructions}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-1 text-label text-muted-foreground">Nenhum teste planejado.</p>
      )}
      {protocol.cautions.length > 0 ? (
        <>
          <SubTitle>Cuidados</SubTitle>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-label">
            {protocol.cautions.map((caution) => (
              <li key={caution}>{caution}</li>
            ))}
          </ul>
        </>
      ) : null}
      <SubTitle>Nota para o profissional</SubTitle>
      <p className="mt-1 text-label text-muted-foreground">{protocol.professionalNote}</p>
    </Card>
  );
}

function replaceAt<T>(list: readonly T[], index: number, change: (value: T) => T): T[] {
  return list.map((value, i) => (i === index ? change(value) : value));
}

function ProtocolEditor({
  protocolId,
  initial,
  limits,
  onCancel,
  onSaved,
}: {
  protocolId: string;
  initial: FuelingProtocol;
  limits: FuelingLimits;
  onCancel: () => void;
  onSaved: (saved: RaceFuelingCaseView['protocol']) => void;
}) {
  const [draft, setDraft] = useState<FuelingProtocol>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const patch = (change: (current: FuelingProtocol) => Partial<FuelingProtocol>) =>
    setDraft((current) => ({ ...current, ...change(current) }));
  const patchStep = (index: number, change: Partial<FuelingStep>) =>
    patch((current) => ({
      steps: replaceAt(current.steps, index, (step) => ({ ...step, ...change })),
    }));
  const patchItem = (
    index: number,
    itemIndex: number,
    change: Partial<FuelingStep['items'][number]>,
  ) =>
    patch((current) => ({
      steps: replaceAt(current.steps, index, (step) => ({
        ...step,
        items: replaceAt(step.items, itemIndex, (entry) => ({ ...entry, ...change })),
      })),
    }));
  const patchErgogenic = (index: number, change: Partial<FuelingProtocol['ergogenics'][number]>) =>
    patch((current) => ({
      ergogenics: replaceAt(current.ergogenics, index, (entry) => ({ ...entry, ...change })),
    }));
  const patchTrial = (index: number, change: Partial<FuelingTrialPlan>) =>
    patch((current) => ({
      trials: replaceAt(current.trials, index, (trial) => ({ ...trial, ...change })),
    }));

  async function save() {
    setError('');
    const parsed = fuelingProtocolSchema.safeParse(draft);
    if (!parsed.success) {
      setError('Há campos vazios ou fora do formato. Confira o protocolo antes de salvar.');
      return;
    }
    setSaving(true);
    try {
      onSaved(await saveRaceFueling(protocolId, parsed.data));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível salvar o protocolo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title="Editar protocolo">
      <div className="space-y-5">
        <TextInput
          label="Resumo para o aluno"
          value={draft.summary}
          maxLength={700}
          multiline
          onChange={(value) => patch(() => ({ summary: value }))}
        />

        <fieldset>
          <legend className="text-label font-semibold">Alvos por hora de prova</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <div>
              <NumField
                label="Carboidrato (g/h)"
                ariaLabel="Carboidrato por hora de prova (g/h)"
                value={draft.targets.carbGPerHour}
                min={0}
                max={150}
                onChange={(value) =>
                  patch((current) => ({
                    targets: { ...current.targets, carbGPerHour: value ?? 0 },
                  }))
                }
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Limite: {rangeText(limits.carbGPerHour, 'g/h')}
              </p>
            </div>
            <div>
              <NumField
                label="Líquido (ml/h)"
                ariaLabel="Líquido por hora de prova (ml/h)"
                value={draft.targets.fluidMlPerHour}
                min={0}
                max={1500}
                onChange={(value) =>
                  patch((current) => ({
                    targets: { ...current.targets, fluidMlPerHour: value ?? 0 },
                  }))
                }
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Limite: {rangeText(limits.fluidMlPerHour, 'ml/h')}
              </p>
            </div>
            <div>
              <NumField
                label="Sódio (mg/h)"
                ariaLabel="Sódio por hora de prova (mg/h)"
                value={draft.targets.sodiumMgPerHour}
                min={0}
                max={2000}
                onChange={(value) =>
                  patch((current) => ({
                    targets: { ...current.targets, sodiumMgPerHour: value ?? 0 },
                  }))
                }
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Limite: {rangeText(limits.sodiumMgPerHour, 'mg/h')}
              </p>
            </div>
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-label font-semibold">Passos</legend>
          {draft.steps.map((step, index) => (
            <div key={index} className="space-y-2 rounded-lg border border-border p-3">
              <p className="text-xs font-medium text-muted-foreground">
                Passo {index + 1} · {FUELING_STEP_PHASE_LABELS[step.phase]}
              </p>
              <div className="grid gap-2 sm:grid-cols-[12rem_minmax(0,1fr)]">
                <TextInput
                  label="Quando"
                  ariaLabel={`Quando (passo ${index + 1})`}
                  value={step.when}
                  maxLength={60}
                  onChange={(value) => patchStep(index, { when: value })}
                />
                <TextInput
                  label="Instrução"
                  ariaLabel={`Instrução (passo ${index + 1})`}
                  value={step.instruction}
                  maxLength={300}
                  onChange={(value) => patchStep(index, { instruction: value })}
                />
              </div>
              {step.items.map((entry, itemIndex) => (
                <div key={itemIndex} className="grid gap-2 sm:grid-cols-2">
                  <TextInput
                    label="Item"
                    ariaLabel={`Item ${itemIndex + 1} (passo ${index + 1})`}
                    value={entry.name}
                    maxLength={80}
                    onChange={(value) => patchItem(index, itemIndex, { name: value })}
                  />
                  <TextInput
                    label="Quantidade"
                    ariaLabel={`Quantidade do item ${itemIndex + 1} (passo ${index + 1})`}
                    value={entry.amount}
                    maxLength={60}
                    onChange={(value) => patchItem(index, itemIndex, { amount: value })}
                  />
                </div>
              ))}
            </div>
          ))}
        </fieldset>

        {draft.ergogenics.length > 0 ? (
          <fieldset className="space-y-3">
            <legend className="text-label font-semibold">Recursos ergogênicos</legend>
            {draft.ergogenics.map((entry, index) => {
              const name = ERGOGENIC_LABELS[entry.kind];
              return (
                <div key={entry.kind} className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
                  <TextInput
                    label={`${name}: dose`}
                    value={entry.dose}
                    maxLength={40}
                    onChange={(value) => patchErgogenic(index, { dose: value })}
                  />
                  <TextInput
                    label={`${name}: quando tomar`}
                    value={entry.timing}
                    maxLength={120}
                    onChange={(value) => patchErgogenic(index, { timing: value })}
                  />
                </div>
              );
            })}
          </fieldset>
        ) : null}

        {draft.trials.length > 0 ? (
          <fieldset className="space-y-3">
            <legend className="text-label font-semibold">Testes nos treinos</legend>
            {draft.trials.map((trial, index) => (
              <div key={trial.stage} className="space-y-2 rounded-lg border border-border p-3">
                <p className="text-xs font-medium text-muted-foreground">
                  Etapa {trial.stage} · {FUELING_TRIAL_FOCUS_LABELS[trial.focus]}
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <NumField
                    label="Carboidrato (g/h)"
                    ariaLabel={`Carboidrato do teste ${trial.stage} (g/h)`}
                    value={trial.carbGPerHour}
                    min={0}
                    max={150}
                    onChange={(value) => patchTrial(index, { carbGPerHour: value ?? 0 })}
                  />
                  <NumField
                    label="Líquido (ml/h)"
                    ariaLabel={`Líquido do teste ${trial.stage} (ml/h)`}
                    value={trial.fluidMlPerHour}
                    min={0}
                    max={1500}
                    onChange={(value) => patchTrial(index, { fluidMlPerHour: value ?? 0 })}
                  />
                  <NumField
                    label="Sódio (mg/h)"
                    ariaLabel={`Sódio do teste ${trial.stage} (mg/h)`}
                    value={trial.sodiumMgPerHour}
                    min={0}
                    max={2000}
                    onChange={(value) => patchTrial(index, { sodiumMgPerHour: value ?? 0 })}
                  />
                </div>
                <TextInput
                  label="Instruções do teste"
                  ariaLabel={`Instruções do teste ${trial.stage}`}
                  value={trial.instructions}
                  maxLength={500}
                  multiline
                  onChange={(value) => patchTrial(index, { instructions: value })}
                />
              </div>
            ))}
          </fieldset>
        ) : null}

        <fieldset className="space-y-2">
          <legend className="text-label font-semibold">Cuidados</legend>
          {draft.cautions.map((caution, index) => (
            <div key={index} className="flex items-end gap-2">
              <TextInput
                className="flex-1"
                label={`Cuidado ${index + 1}`}
                value={caution}
                maxLength={250}
                onChange={(value) =>
                  patch((current) => ({
                    cautions: replaceAt(current.cautions, index, () => value),
                  }))
                }
              />
              <Button
                type="button"
                variant="ghost"
                onClick={() =>
                  patch((current) => ({ cautions: current.cautions.filter((_, i) => i !== index) }))
                }
              >
                Remover
              </Button>
            </div>
          ))}
          {draft.cautions.length < 6 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => patch((current) => ({ cautions: [...current.cautions, ''] }))}
            >
              Adicionar cuidado
            </Button>
          ) : null}
        </fieldset>

        {error ? (
          <p role="alert" className="text-label text-destructive">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void save()} disabled={saving}>
            {saving ? 'Salvando…' : 'Salvar protocolo'}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function DecisionCard({
  caseId,
  protocolId,
  onQueued,
  onDone,
}: {
  caseId: string;
  protocolId: string;
  onQueued: () => Promise<void>;
  onDone: () => Promise<void>;
}) {
  const [instruction, setInstruction] = useState('');
  const [adjustError, setAdjustError] = useState('');
  const [sending, setSending] = useState(false);
  const [approveNote, setApproveNote] = useState('');
  const [rejectNote, setRejectNote] = useState('');
  const adjustId = useId();
  const approveId = useId();
  const rejectId = useId();

  async function requestAdjustment() {
    setAdjustError('');
    setSending(true);
    try {
      await regenerateRaceFueling(protocolId, instruction.trim());
      setInstruction('');
      await onQueued();
    } catch (caught) {
      setAdjustError(caught instanceof Error ? caught.message : 'Não foi possível pedir o ajuste.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Card title="Sua decisão">
      <div className="space-y-2">
        <ConfirmAction
          triggerLabel="Aprovar e liberar"
          triggerSize="default"
          triggerClassName="w-full"
          title="Aprovar e liberar ao aluno?"
          description="O protocolo de suplementação da prova é liberado agora e o aluno o recebe no WhatsApp."
          confirmLabel="Aprovar e liberar"
          onConfirm={async () => {
            await approveException(caseId, approveNote.trim() || undefined);
            setApproveNote('');
            await onDone();
          }}
        >
          <label htmlFor={approveId} className="mt-4 block text-label font-medium">
            Nota (opcional, fica na trilha de decisões)
          </label>
          <textarea
            id={approveId}
            value={approveNote}
            maxLength={1000}
            onChange={(event) => setApproveNote(event.target.value)}
            className={NOTE_BOX}
          />
        </ConfirmAction>
        <ConfirmAction
          triggerLabel="Recusar"
          triggerVariant="outline"
          triggerSize="default"
          triggerClassName="w-full"
          title="Recusar o protocolo?"
          description="Nada é enviado ao aluno e o caso é encerrado. A nota é obrigatória e fica na trilha de decisões."
          confirmLabel="Recusar"
          destructive
          confirmDisabled={rejectNote.trim().length < 3}
          onConfirm={async () => {
            await rejectException(caseId, rejectNote.trim());
            setRejectNote('');
            await onDone();
          }}
        >
          <label htmlFor={rejectId} className="mt-4 block text-label font-medium">
            Motivo da recusa
          </label>
          <textarea
            id={rejectId}
            value={rejectNote}
            maxLength={1000}
            onChange={(event) => setRejectNote(event.target.value)}
            className={NOTE_BOX}
          />
        </ConfirmAction>
      </div>
      <div className="mt-5 border-t border-border pt-4">
        <label htmlFor={adjustId} className="block text-label font-medium">
          Pedir ajuste aos agentes
        </label>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Os agentes refazem o protocolo com a sua orientação; o novo volta para a Fila como caso
          novo e este é substituído.
        </p>
        <textarea
          id={adjustId}
          value={instruction}
          maxLength={1000}
          placeholder="Ex.: o aluno não tolera gel; usar bebida esportiva e reduzir a cafeína"
          onChange={(event) => setInstruction(event.target.value)}
          className={NOTE_BOX}
        />
        {adjustError ? (
          <p role="alert" className="mt-1 text-xs text-destructive">
            {adjustError}
          </p>
        ) : null}
        <Button
          type="button"
          variant="outline"
          className="mt-2 w-full"
          disabled={sending || instruction.trim().length < 3}
          onClick={() => void requestAdjustment()}
        >
          {sending ? 'Enviando…' : 'Pedir ajuste aos agentes'}
        </Button>
      </div>
    </Card>
  );
}
