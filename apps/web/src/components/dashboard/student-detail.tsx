'use client';

import {
  humanizeCaseSummary,
  type CoachedModality,
  type ControlCenterMetric,
  type ControlCenterTimelineEvent,
  type FollowUpAnalysis,
} from '@movivo/shared';
import {
  Activity,
  ArrowLeft,
  ClipboardCheck,
  Dumbbell,
  Flag,
  History,
  PersonStanding,
  ShieldAlert,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { getStudent } from '@/lib/control-center-api';
import { goalLabel, KIND_LABEL, PRIORITY_LABEL } from '@/lib/exception-copy';
import { formatPhone } from '@/lib/phone-mask';
import { decisionLine } from '@/lib/protocol-case';

import { StatusBadge } from './control-center-table';
import { ResourceState, SectorHeader, useControlCenterResource } from './control-center-ui';
import {
  executionStatusLabel,
  modalityLabel,
  parqStatus,
  planLabel,
  planStatus,
  registrationStatus,
  subscriptionStatus,
} from './student-labels';
import { ProtocolReview } from './protocol-review';
import {
  ModalityProtocolDialog,
  modalityList,
  useNutritionDraftFromFailure,
} from './protocol-start';
import { PhysiqueAssessmentCard } from './physique-assessment-card';
import { StudentEvolutionPanel } from './student-evolution-panel';
import { StudentRaces } from './student-races';
import { describeTimelineEvent } from './student-timeline';

const NOT_INFORMED = 'Não informado';

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const dateOnly = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

function Section({
  title,
  hint,
  icon: Icon,
  children,
}: {
  title: string;
  hint?: string;
  icon: typeof UserRound;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-6" aria-label={title}>
      <h2 className="flex items-center gap-2 text-h3 font-bold">
        <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
        {title}
      </h2>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-border py-2 last:border-b-0 sm:flex-row sm:justify-between sm:gap-4">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-label sm:text-right">{children}</dd>
    </div>
  );
}

function ProtocolAmendment({
  studentId,
  hasTraining,
  hasNutrition,
  modalities,
  trainingFailureId,
  nutritionFailureId,
  initialKind,
  onChanged,
}: {
  studentId: string;
  hasTraining: boolean;
  hasNutrition: boolean;
  modalities: readonly CoachedModality[];
  trainingFailureId: string | null;
  nutritionFailureId: string | null;
  initialKind: 'TRAINING' | 'NUTRITION' | null;
  onChanged: () => Promise<unknown> | void;
}) {
  const [kind, setKind] = useState<'TRAINING' | 'NUTRITION' | null>(() =>
    (initialKind === 'TRAINING' && hasTraining) || (initialKind === 'NUTRITION' && hasNutrition)
      ? initialKind
      : null,
  );
  const [dialog, setDialog] = useState(() => initialKind === 'TRAINING' && !hasTraining);
  const [notice, setNotice] = useState<string | null>(null);
  const nutritionDraft = useNutritionDraftFromFailure(studentId);
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current) return;
    autoStarted.current = true;
    if (initialKind === 'NUTRITION' && !hasNutrition && nutritionFailureId) {
      void nutritionDraft.start(nutritionFailureId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só na chegada à ficha
  }, []);
  const amend = useMemo(() => (kind ? { studentId, kind } : undefined), [studentId, kind]);

  const editTraining = () => {
    setNotice(null);
    if (hasTraining) setKind(kind === 'TRAINING' ? null : 'TRAINING');
    else setDialog(true);
  };
  const editNutrition = () => {
    setNotice(null);
    if (hasNutrition) setKind(kind === 'NUTRITION' ? null : 'NUTRITION');
    else if (nutritionFailureId) void nutritionDraft.start(nutritionFailureId);
    else {
      setNotice(
        'O plano alimentar ainda não foi gerado. Assim que os agentes terminarem, ele aparece na Fila do Profissional para você revisar e editar.',
      );
    }
  };

  return (
    <div className="mt-4 space-y-4 border-t border-border pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-muted-foreground">
          {hasTraining || hasNutrition
            ? 'Alterar o protocolo em uso (o aluno recebe a versão nova):'
            : 'Montar o protocolo (o aluno só recebe depois que você aprovar):'}
        </span>
        <Button type="button" variant="outline" onClick={editTraining}>
          {kind === 'TRAINING' ? 'Fechar treino' : 'Editar treino'}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={nutritionDraft.busy}
          onClick={editNutrition}
        >
          {nutritionDraft.busy
            ? 'Abrindo o rascunho…'
            : kind === 'NUTRITION'
              ? 'Fechar alimentação'
              : 'Editar alimentação'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setDialog(true)}>
          Outras modalidades
        </Button>
      </div>
      {notice || nutritionDraft.error ? (
        <p role="status" className="text-xs text-muted-foreground">
          {nutritionDraft.error ?? notice}
        </p>
      ) : null}
      <ModalityProtocolDialog
        open={dialog}
        onOpenChange={setDialog}
        studentId={studentId}
        current={modalities}
        failureCaseId={trainingFailureId ?? undefined}
        onQueued={() => void onChanged()}
      />
      {amend ? (
        <ProtocolReview
          key={amend.kind}
          amend={amend}
          canAct
          onChanged={async () => {
            await onChanged();
          }}
        />
      ) : null}
    </div>
  );
}

function metricText(metric: ControlCenterMetric): string {
  return metric.value === null
    ? NOT_INFORMED
    : `${metric.value}${metric.unit === 'PERCENT' ? '%' : ''}`;
}

const REVIEW_STATUS = {
  ON_TRACK: 'No caminho',
  ATTENTION: 'Atenção',
  OFF_TRACK: 'Fora do caminho',
} as const;

function FollowUpReading({
  title,
  analysis,
}: {
  title: string;
  analysis: FollowUpAnalysis | null;
}) {
  if (!analysis) return null;
  return (
    <div className="mt-3 rounded-lg border border-border p-3 text-xs">
      <p className="text-label font-semibold">{title}</p>
      {analysis.findings.length > 0 ? (
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          {analysis.findings.map((f) => (
            <li key={f.kind}>{f.statement}</li>
          ))}
        </ul>
      ) : null}
      {analysis.strengths.length > 0 ? (
        <p className="mt-1 text-muted-foreground">Fez bem: {analysis.strengths.join(' · ')}</p>
      ) : null}
      <p className="mt-1">Foco sugerido: {analysis.focus}</p>
    </div>
  );
}

export function StudentDetail({ id: studentId }: { id: string }) {
  const load = useCallback((signal?: AbortSignal) => getStudent(studentId, signal), [studentId]);
  const { data, error, forbidden, loading, refresh } = useControlCenterResource(load);
  const editParam = useSearchParams()?.get('editar') ?? null;
  const initialEdit =
    editParam === 'treino' ? 'TRAINING' : editParam === 'alimentacao' ? 'NUTRITION' : null;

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

  const { student } = data.data;
  const registration = registrationStatus(student.status);
  const subscription = subscriptionStatus(student.subscriptionStatus);
  const plan = planStatus(student.planStatus);
  const goal = goalLabel(student.plan.goal);

  return (
    <article className="space-y-5">
      <Link
        href="/dashboard/alunos"
        className="inline-flex items-center gap-1.5 text-label text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Voltar para a base de alunos
      </Link>
      <SectorHeader
        title={student.name ?? 'Aluno sem nome'}
        icon={UserRound}
        meta={data.meta}
        refreshing={loading}
        onRefresh={() => void refresh()}
      />

      <Section title="Quem é" icon={UserRound}>
        <dl>
          <Row label="Telefone">{formatPhone(student.phoneNumber)}</Row>
          <Row label="E-mail">{student.email ?? NOT_INFORMED}</Row>
          <Row label="Cadastro">
            {registration ? (
              <StatusBadge tone={registration.tone}>{registration.label}</StatusBadge>
            ) : (
              NOT_INFORMED
            )}
          </Row>
          <Row label="Assinatura">
            {subscription ? (
              <StatusBadge tone={subscription.tone}>
                {subscription.label}
                {student.subscriptionPlan ? ` · ${planLabel(student.subscriptionPlan)}` : ''}
              </StatusBadge>
            ) : (
              NOT_INFORMED
            )}
          </Row>
          <Row label="Matrícula concluída em">
            {student.enrolledAt ? dateOnly.format(new Date(student.enrolledAt)) : NOT_INFORMED}
          </Row>
          <Row label="Risco de cancelamento">
            {student.churnRisk.score === 0
              ? 'Nenhum sinal'
              : student.churnRisk.signals.map((signal) => signal.label).join(' · ')}
          </Row>
        </dl>
      </Section>

      <Section
        title="Plano e estratégia"
        hint="O que está vigente hoje para este aluno."
        icon={Dumbbell}
      >
        <dl>
          <Row label="Objetivo declarado">{goal ?? NOT_INFORMED}</Row>
          <Row label="Estratégia">{student.plan.strategy ?? 'Ainda não definida'}</Row>
          <Row label="Modalidades">
            {student.plan.modalities.length > 0
              ? modalityList(student.plan.modalities)
              : NOT_INFORMED}
          </Row>
          <Row label="Plano de treino">
            {student.plan.training ? (
              <>
                V{student.plan.training.version}
                {plan ? (
                  <>
                    {' '}
                    · <StatusBadge tone={plan.tone}>{plan.label}</StatusBadge>
                  </>
                ) : null}
              </>
            ) : (
              'Sem plano publicado'
            )}
          </Row>
          <Row label="Plano alimentar">
            {student.plan.nutrition ? `V${student.plan.nutrition.version}` : 'Sem plano publicado'}
          </Row>
        </dl>
        <ProtocolAmendment
          studentId={student.id}
          hasTraining={Boolean(student.plan.training)}
          hasNutrition={Boolean(student.plan.nutrition)}
          modalities={student.plan.modalities}
          trainingFailureId={
            student.exceptions.find(
              (item) =>
                item.kind === 'DECISION_FAILURE' &&
                (item.domain === 'TRAINING' || item.domain === 'GENERAL'),
            )?.id ?? null
          }
          nutritionFailureId={
            student.exceptions.find(
              (item) => item.kind === 'DECISION_FAILURE' && item.domain === 'NUTRITION',
            )?.id ?? null
          }
          initialKind={initialEdit}
          onChanged={refresh}
        />
      </Section>

      <Section
        title="Adesão"
        hint="Verificada: sessões concluídas sobre as agendadas. Declarada: check-ins respondidos."
        icon={ClipboardCheck}
      >
        <dl>
          <Row label={`Sessões (${student.adherence.windowDays} dias)`}>
            {student.adherence.planned === 0
              ? 'Nenhuma sessão agendada'
              : `${student.adherence.done} de ${student.adherence.planned} · ${metricText(student.adherence.rate)}`}
          </Row>
          <Row label="Check-ins respondidos">
            {student.checkins.sent === 0
              ? 'Nenhum enviado'
              : `${student.checkins.answered} de ${student.checkins.sent} · ${metricText(student.checkins.responseRate)}`}
          </Row>
          <Row label="Respostas retidas pela validação">
            {student.aiQuality.validated === 0
              ? 'Sem respostas validadas'
              : `${student.aiQuality.blocked} de ${student.aiQuality.validated}`}
          </Row>
        </dl>
        {student.executions.length > 0 ? (
          <ul className="mt-3 space-y-1 text-xs">
            {student.executions.map((execution) => (
              <li key={execution.id} className="flex flex-wrap gap-x-3 text-muted-foreground">
                <span className="text-foreground">
                  {dateOnly.format(new Date(`${execution.performedOn}T12:00:00Z`))}
                </span>
                <span>{modalityLabel(execution.modality)}</span>
                <span>{executionStatusLabel(execution.status)}</span>
                {execution.rpe !== null ? <span>esforço {execution.rpe}</span> : null}
                {execution.durationMinutes !== null ? (
                  <span>{execution.durationMinutes} min</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </Section>

      {student.health ? (
        <Section
          title="Saúde"
          hint="Dado sensível: cada leitura fica registrada na auditoria."
          icon={ShieldAlert}
        >
          <dl>
            <Row label="PAR-Q">
              {parqStatus(student.health.parqState) ? (
                <StatusBadge tone={parqStatus(student.health.parqState)?.tone ?? 'neutral'}>
                  {parqStatus(student.health.parqState)?.label}
                </StatusBadge>
              ) : (
                NOT_INFORMED
              )}
            </Row>
            <Row label="Dor relatada nos treinos">
              {student.health.painReports.length === 0
                ? 'Nenhuma'
                : student.health.painReports.map((pain) => pain.text).join(' · ')}
            </Row>
          </dl>
          <h3 className="mt-4 text-label font-semibold">Fila de exceções</h3>
          {student.exceptions.length === 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">Nenhum caso aberto.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {student.exceptions.map((item) => (
                <li key={item.id} className="rounded-lg border border-border p-3 text-xs">
                  <Link href={`/dashboard/fila/${item.id}`} className="font-medium underline">
                    {KIND_LABEL[item.kind as keyof typeof KIND_LABEL] ?? item.kind}
                  </Link>
                  <span className="text-muted-foreground">
                    {' · '}
                    {PRIORITY_LABEL[item.priority as keyof typeof PRIORITY_LABEL] ?? item.priority}
                    {' · '}
                    {humanizeCaseSummary(item.summary)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mt-4 text-label font-semibold">Últimas decisões</h3>
          {student.decisions.length === 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">Nenhuma decisão registrada.</p>
          ) : (
            <ul className="mt-2 space-y-1 text-xs">
              {student.decisions.map((decision) => (
                <li
                  key={`${decision.action}-${decision.createdAt}`}
                  className="text-muted-foreground"
                >
                  <span className="text-foreground">{decisionLine(decision).action}</span>
                  {' · '}
                  {decisionLine(decision).outcome}
                  {' · '}
                  {dateTime.format(new Date(decision.createdAt))}
                </li>
              ))}
            </ul>
          )}
        </Section>
      ) : null}

      {student.health ? (
        <Section
          title="Avaliação física por foto"
          hint="Leitura da IA, para auditoria: o que os agentes leram nas fotos e usam no protocolo. As fotos não aparecem aqui."
          icon={PersonStanding}
        >
          <PhysiqueAssessmentCard assessments={student.health.photoAssessment} />
        </Section>
      ) : null}

      {student.followUp ? (
        <Section
          title="Acompanhamento"
          hint={`Revisão da semana de ${dateOnly.format(new Date(`${student.followUp.weekStart}T12:00:00Z`))}. Leituras dos analistas são hipóteses, não fatos.`}
          icon={Activity}
        >
          <p className="text-label">
            <StatusBadge tone={student.followUp.status === 'ON_TRACK' ? 'neutral' : 'attention'}>
              {REVIEW_STATUS[student.followUp.status]}
            </StatusBadge>{' '}
            {student.followUp.summary}
          </p>
          <FollowUpReading title="Recuperação" analysis={student.followUp.recovery} />
          <FollowUpReading title="Hábitos" analysis={student.followUp.habits} />
        </Section>
      ) : null}

      {student.health ? (
        <Section
          title="Evolução e carga"
          hint="Carga, prontidão, medidas e força que os agentes usam no acompanhamento. Dado de saúde: a leitura fica na auditoria."
          icon={Activity}
        >
          <StudentEvolutionPanel studentId={student.id} />
        </Section>
      ) : null}

      <Section
        title="Provas"
        hint="Provas que o aluno quer fazer, a avaliação da meta e o protocolo de suplementação testado nos treinos. Dado de saúde: a leitura fica na auditoria."
        icon={Flag}
      >
        <StudentRaces studentId={student.id} />
      </Section>

      <Section title="Histórico" hint="Do mais recente para o mais antigo." icon={History}>
        {student.timeline.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sem eventos no período.</p>
        ) : (
          <ol className="space-y-2">
            {student.timeline.map((event: ControlCenterTimelineEvent) => {
              const { title, detail } = describeTimelineEvent(event);
              return (
                <li key={`${event.at}-${event.code}`} className="border-l-2 border-border pl-3">
                  <p className="text-label">{title}</p>
                  <p className="text-xs text-muted-foreground">
                    {dateTime.format(new Date(event.at))}
                    {detail ? ` · ${detail}` : ''}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </Section>
    </article>
  );
}
