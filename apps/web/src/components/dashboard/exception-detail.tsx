'use client';

import {
  exceptionScopeOf,
  humanizeCaseSummary,
  SAFETY_SCOPE_NAMES,
  SAFETY_SEVERITY_NAMES,
  safetySignalName,
  splitAgentFailure,
  type ExceptionDetail,
} from '@movivo/shared';
import { ArrowLeft, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
  approveException,
  claimException,
  getException,
  getExceptionDecisions,
  rejectException,
  resolveException,
} from '@/lib/control-center-api';
import {
  ageLabel,
  alertTypeLabel,
  describeAction,
  DOMAIN_LABEL,
  goalLabel,
  OUTCOME_LABEL,
  PRIORITY_LABEL,
  UNCERTAINTY_LABEL,
} from '@/lib/exception-copy';
import { humanizeReason } from '@/lib/professional-queue';
import { decisionLine, protocolKindOf } from '@/lib/protocol-case';

import { AnamnesisAnswersButton } from './anamnesis-answers';
import { ConfirmAction } from './confirm-action';
import { StatusBadge } from './control-center-table';
import { ResourceState, UpdatedAt, useControlCenterResource } from './control-center-ui';
import { ExamReview } from './exam-review';
import { ProtocolCase } from './protocol-case';
import { RaceFuelingCase } from './race-fueling-case';
import { SwapGapResolution } from './swap-gap-resolution';
import { CaseConversation, SwapRequestContext } from './swap-case';
import { ReviewUrgencyBadge, ReviewUrgencyNotice } from './review-urgency';
import { useReviewHold } from './use-review-hold';

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

function swapExerciseName(
  data: Pick<ExceptionDetail, 'proposal' | 'case' | 'exerciseNames'>,
  side: 'from' | 'to',
): string | null {
  const action = record(data.proposal?.action);
  const id =
    action.type === 'SUBSTITUTE_EXERCISE'
      ? String(side === 'from' ? action.fromExerciseId : action.toExerciseId)
      : side === 'from'
        ? data.case.subject?.fromExerciseId
        : undefined;
  if (!id) return null;
  return data.exerciseNames?.[id] ?? id;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function NoteField({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <label className="mt-3 block text-xs font-medium text-muted-foreground">
      {label}
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        maxLength={1000}
        className="mt-1 w-full rounded-md border border-input bg-card p-2 text-label text-foreground"
      />
    </label>
  );
}

export function ExceptionDetail({ id }: { id: string }) {
  const load = useCallback((signal?: AbortSignal) => getException(id, signal), [id]);
  const loadDecisions = useCallback(
    (signal?: AbortSignal) => getExceptionDecisions(id, signal),
    [id],
  );
  const { data, error, forbidden, loading, refresh, updatedAt } = useControlCenterResource(load);
  const decisions = useControlCenterResource(loadDecisions);
  const [note, setNote] = useState('');
  useReviewHold(
    id,
    data?.case.reviewUrgency === 'OPTIONAL' &&
      data.case.status !== 'RESOLVED' &&
      data.case.canResolve,
  );

  if (!data) {
    return (
      <ResourceState
        loading={loading}
        error={error}
        forbidden={forbidden}
        onRetry={() => void refresh()}
      />
    );
  }

  if (data.proposal?.action.type === 'PUBLISH_RACE_FUELING') {
    return (
      <RaceFuelingCase
        detail={data}
        decisions={decisions.data ?? null}
        onChanged={async () => {
          await Promise.all([refresh(), decisions.refresh()]);
        }}
      />
    );
  }

  const protocolKind = protocolKindOf(data);
  if (protocolKind) {
    return (
      <ProtocolCase
        detail={data}
        kind={protocolKind}
        decisions={decisions.data ?? null}
        onChanged={async () => {
          await Promise.all([refresh(), decisions.refresh()]);
        }}
      />
    );
  }

  const { case: item, proposal, safety, student, state } = data;
  const goals = record(state.goals);
  const adherence = record(state.adherence);
  const open = item.status !== 'RESOLVED';
  const inQueue = exceptionScopeOf(item.kind) === 'QUEUE';
  const regenerable = item.kind === 'DECISION_FAILURE';
  const canAct = open && item.canResolve;
  const failure = regenerable ? splitAgentFailure(item.summary) : null;
  const goal = goalLabel(record(goals.declared).primary);
  const strategy = record(record(goals.strategy)).title;
  const editTraining = item.domain === 'TRAINING' || item.domain === 'GENERAL';
  const editNutrition = item.domain === 'NUTRITION' || item.domain === 'GENERAL';
  const done = async (action: () => Promise<unknown>) => {
    await action();
    setNote('');
    await Promise.all([refresh(), decisions.refresh()]);
  };

  return (
    <article className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={inQueue ? '/dashboard/fila' : '/dashboard/alertas'}
          className="inline-flex items-center gap-1.5 text-label text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {inQueue ? 'Voltar para a Fila do Profissional' : 'Voltar para os Alertas'}
        </Link>
        <AnamnesisAnswersButton caseId={item.id} />
      </div>

      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            tone={item.priority === 'URGENT' || item.priority === 'HIGH' ? 'attention' : 'neutral'}
          >
            {PRIORITY_LABEL[item.priority]}
          </StatusBadge>
          <ReviewUrgencyBadge
            reviewUrgency={item.reviewUrgency}
            autoReleaseAt={item.autoReleaseAt}
          />
          <span className="text-xs text-muted-foreground">
            {DOMAIN_LABEL[item.domain]} · aberto {ageLabel(item.createdAt)}
          </span>
        </div>
        <h1 className="text-h1 font-bold">{caseTitle(item)}</h1>
        <p className="flex flex-wrap items-center gap-x-2 text-label text-muted-foreground">
          {student ? (
            <Link
              href={`/dashboard/alunos/${student.id}`}
              className="font-medium text-foreground underline-offset-4 hover:underline"
            >
              {student.name ?? 'Aluno sem nome'}
            </Link>
          ) : (
            <span>Aluno sem nome</span>
          )}
          {goal ? <span>· {goal}</span> : null}
        </p>
        <UpdatedAt at={updatedAt} className="mt-0" />
      </header>

      {open ? (
        <ReviewUrgencyNotice
          reviewUrgency={item.reviewUrgency}
          autoReleaseAt={item.autoReleaseAt}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="min-w-0 space-y-6">
          <Card title="O que aconteceu" label="O que aconteceu">
            {failure ? (
              <div className="space-y-3">
                <p className="text-body">{failure.headline}</p>
                {failure.problems.length > 0 ? (
                  <ol className="divide-y divide-border rounded-lg border border-border">
                    {failure.problems.map((problem, index) => {
                      const cut = problem.indexOf(': ');
                      const where = cut > 0 ? problem.slice(0, cut) : null;
                      const what = cut > 0 ? problem.slice(cut + 2) : problem;
                      return (
                        <li key={problem} className="flex gap-3 p-3 text-label">
                          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold tabular-nums">
                            {index + 1}
                          </span>
                          <span className="min-w-0">
                            {where ? (
                              <span className="block text-xs font-medium text-muted-foreground">
                                {where}
                              </span>
                            ) : null}
                            <span className="block">{what}</span>
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  Nada foi enviado ao aluno. Edite o protocolo à mão ou peça aos agentes para tentar
                  de novo.
                </p>
              </div>
            ) : (
              <p className="max-w-prose text-body">{humanizeCaseSummary(item.summary)}</p>
            )}
          </Card>

          {safety ? (
            <Card title="Sinal de segurança" label="Sinal de segurança">
              <dl className="grid gap-x-6 gap-y-2 text-label sm:grid-cols-3">
                <Fact label="Sinal">{safetySignalName(safety.kind)}</Fact>
                <Fact label="Gravidade">
                  {capitalize(SAFETY_SEVERITY_NAMES[safety.severity] ?? 'atenção')}
                </Fact>
                <Fact label="Suspende">
                  {capitalize(SAFETY_SCOPE_NAMES[safety.scope] ?? 'treino e alimentação')}
                </Fact>
              </dl>
              <blockquote className="mt-3 border-l-2 border-border pl-3 text-label text-muted-foreground">
                “{safety.evidence}”
              </blockquote>
              {!safety.canResolve && safety.status === 'ACTIVE' ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Este sinal só pode ser encerrado pelo profissional do domínio dele.
                </p>
              ) : null}
            </Card>
          ) : null}

          {data.exam ? <ExamReview caseId={item.id} exam={data.exam} /> : null}

          {proposal ? (
            <Card title="O que o sistema propôs" label="Proposta do sistema">
              <p className="text-body font-medium">
                {describeAction(proposal.action, data.exerciseNames ?? {})}
              </p>
              {proposal.rationale.length > 0 ? (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-label text-muted-foreground">
                  {proposal.rationale.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : null}
              {proposal.assumptions.length > 0 ? (
                <div className="mt-4">
                  <p className="text-xs font-medium">Hipóteses (não confirmadas)</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-label text-muted-foreground">
                    {proposal.assumptions.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <dl className="mt-4 grid gap-x-6 gap-y-2 border-t border-border pt-3 text-label sm:grid-cols-2">
                <Fact label="Incerteza">{UNCERTAINTY_LABEL[proposal.uncertainty]}</Fact>
                <Fact label="Como saber se funcionou">{proposal.expectedOutcome}</Fact>
              </dl>
              {data.decision ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  {inQueue ? 'Por que veio para a fila:' : 'Por que pede um profissional:'}{' '}
                  {data.decision.reasons.map((reason) => humanizeReason(reason).text).join(' ')}
                </p>
              ) : null}
            </Card>
          ) : null}

          {data.swapContext || data.conversation ? (
            <SwapRequestContext
              from={swapExerciseName(data, 'from')}
              to={swapExerciseName(data, 'to')}
              context={data.swapContext ?? null}
              requestedByStudent={
                proposal?.rationale.some((line) => line.includes('O aluno pediu esse exercício')) ??
                false
              }
            />
          ) : null}

          {data.conversation ? (
            <CaseConversation
              conversation={data.conversation}
              studentName={student?.name ?? null}
            />
          ) : null}

          {item.subject?.source === 'SWAP_GAP' && open ? (
            <SwapGapResolution
              caseId={item.id}
              canAct={canAct}
              onChanged={async () => {
                await Promise.all([refresh(), decisions.refresh()]);
              }}
            />
          ) : null}

          <DecisionTrail rows={decisions.data ?? null} />
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20">
          {canAct ? (
            <Card title="Sua decisão" label="Decisão do profissional">
              <div className="space-y-2">
                {regenerable && student ? (
                  <>
                    {editTraining ? (
                      <ButtonLink href={`/dashboard/alunos/${student.id}?editar=treino`}>
                        <Pencil aria-hidden="true" className="size-4" />
                        Editar treino
                      </ButtonLink>
                    ) : null}
                    {editNutrition ? (
                      <ButtonLink href={`/dashboard/alunos/${student.id}?editar=alimentacao`}>
                        <Pencil aria-hidden="true" className="size-4" />
                        Editar alimentação
                      </ButtonLink>
                    ) : null}
                  </>
                ) : null}
                {proposal && proposal.status === 'PENDING' ? (
                  <>
                    <ConfirmAction
                      triggerLabel="Aprovar proposta"
                      title="Aprovar e executar a mudança?"
                      description={describeAction(proposal.action, data.exerciseNames ?? {})}
                      confirmLabel="Aprovar"
                      onConfirm={() =>
                        done(() => approveException(item.id, note.trim() || undefined))
                      }
                    />
                    <ConfirmAction
                      triggerLabel="Recusar proposta"
                      triggerVariant="outline"
                      title="Recusar a proposta?"
                      description="Nada muda no plano do aluno. A nota é obrigatória."
                      confirmLabel="Recusar"
                      confirmDisabled={note.trim().length < 3}
                      onConfirm={() => done(() => rejectException(item.id, note.trim()))}
                    />
                  </>
                ) : regenerable ? (
                  <ConfirmAction
                    triggerLabel="Regerar protocolo"
                    triggerVariant="outline"
                    title="Regerar o protocolo deste aluno?"
                    description="Os agentes tentam gerar o protocolo de novo. O caso é encerrado e o novo protocolo entra na Fila do Profissional (revisão obrigatória só se o aluno tiver PAR-Q de risco; nos demais, opcional e liberado sozinho em 2 h)."
                    confirmLabel="Regerar"
                    onConfirm={() =>
                      done(() =>
                        resolveException(
                          item.id,
                          note.trim() || 'Regeração do protocolo solicitada.',
                        ),
                      )
                    }
                  />
                ) : (
                  <ConfirmAction
                    triggerLabel="Encerrar caso"
                    title="Encerrar o caso?"
                    description={
                      safety && safety.status === 'ACTIVE'
                        ? 'O sinal de segurança também será encerrado. A nota é obrigatória.'
                        : 'A nota é obrigatória e fica na trilha.'
                    }
                    confirmLabel="Encerrar"
                    confirmDisabled={note.trim().length < 3}
                    onConfirm={() => done(() => resolveException(item.id, note.trim()))}
                  />
                )}
                {item.status === 'OPEN' ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    onClick={() => void done(() => claimException(item.id))}
                  >
                    Assumir
                  </Button>
                ) : null}
              </div>
              <NoteField
                value={note}
                onChange={setNote}
                label={
                  regenerable
                    ? 'Nota (opcional, fica na trilha de decisões)'
                    : 'Nota (fica na trilha de decisões)'
                }
              />
            </Card>
          ) : null}

          {item.resolution ? (
            <Card title="Como foi resolvido" label="Resolução">
              <p className="text-label">
                {OUTCOME_LABEL[String(item.resolution.outcome)] ?? 'Encerrado'}
                {item.resolution.note ? `: ${String(item.resolution.note)}` : ''}
              </p>
            </Card>
          ) : null}

          <Card title="Estado do aluno" label="Estado do aluno">
            <dl className="space-y-2 text-label">
              <Fact label="Adesão (28 dias)">
                {typeof adherence.rate === 'number'
                  ? `${Math.round(adherence.rate * 100)}% (${String(adherence.done)} de ${String(adherence.planned)} sessões)`
                  : 'sem sessões no período'}
              </Fact>
              <Fact label="Estratégia">
                {typeof strategy === 'string' ? strategy : 'ainda não definida'}
              </Fact>
            </dl>
            {student ? (
              <Link
                href={`/dashboard/alunos/${student.id}`}
                className="mt-3 inline-flex text-label font-medium underline-offset-4 hover:underline"
              >
                Abrir a ficha do aluno
              </Link>
            ) : null}
          </Card>
        </aside>
      </div>
    </article>
  );
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);

function caseTitle(item: ExceptionDetail['case']): string {
  if (item.kind === 'DECISION_FAILURE') {
    if (item.domain === 'TRAINING') return 'Falha ao gerar o protocolo de treino';
    if (item.domain === 'NUTRITION') return 'Falha ao gerar o protocolo alimentar';
    return 'Falha ao gerar o protocolo';
  }
  return alertTypeLabel({
    kind: item.kind,
    source: item.subject?.source ?? null,
    summary: item.summary,
  });
}

function Card({ title, label, children }: { title: string; label: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-label={label}>
      <h2 className="mb-3 text-h3 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function ButtonLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-label font-semibold text-primary-foreground transition-transform duration-150 active:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
    >
      {children}
    </Link>
  );
}

const TRAIL_PREVIEW = 5;

function DecisionTrail({
  rows,
}: {
  rows: Awaited<ReturnType<typeof getExceptionDecisions>> | null;
}) {
  const [all, setAll] = useState(false);
  const list = rows ?? [];
  const shown = all ? list : list.slice(0, TRAIL_PREVIEW);
  return (
    <section
      aria-label="Trilha de decisões"
      className="rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <h2 className="mb-3 text-h3 font-semibold">Trilha de decisões do aluno</h2>
      {list.length > 0 ? (
        <>
          <ol className="divide-y divide-border">
            {shown.map((row) => {
              const line = decisionLine(row);
              return (
                <li
                  key={row.proposalId}
                  className="grid gap-x-4 gap-y-0.5 py-2.5 text-label sm:grid-cols-[9rem_minmax(0,1fr)]"
                >
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {dateTime.format(new Date(row.createdAt))}
                  </span>
                  <span className="min-w-0">
                    <span className="font-medium">{line.action}</span>
                    <span className="text-muted-foreground"> · {line.outcome}</span>
                  </span>
                </li>
              );
            })}
          </ol>
          {list.length > TRAIL_PREVIEW ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2"
              aria-expanded={all}
              onClick={() => setAll((value) => !value)}
            >
              {all ? 'Mostrar só as recentes' : `Ver todas (${list.length})`}
            </Button>
          ) : null}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">Sem decisões registradas.</p>
      )}
    </section>
  );
}
