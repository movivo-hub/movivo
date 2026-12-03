'use client';

import {
  ERGOGENIC_LABELS,
  formatPacePerKm,
  formatRaceDistance,
  formatRaceTime,
  FUELING_TRIAL_FOCUS_LABELS,
  GI_SYMPTOM_LABELS,
  RACE_CLIMATE_LABELS,
  RACE_KIND_LABELS,
  RACE_READINESS_LABELS,
  RACE_TARGET_CLASSIFICATION_LABELS,
  type FuelingFeedback,
  type FuelingProtocolView,
  type FuelingTrialView,
  type RaceAssessment,
  type RaceDetails,
  type RaceTargetClassification,
  type RaceView,
} from '@movivo/shared';
import Link from 'next/link';
import { useCallback, type ReactNode } from 'react';

import { getStudentRaces } from '@/lib/control-center-api';
import {
  classificationTone,
  CONFIDENCE_LABEL,
  FOLLOWED_PLAN_LABEL,
  FUELING_STAGE_LABEL,
  FUELING_STATUS_LABEL,
  GAP_COLLECT_LABEL,
  GAP_IMPORTANCE_LABEL,
  num,
  perHourText,
  RACE_PRIORITY_LABEL,
  RACE_RISK_LABEL,
  RACE_SOURCE_LABEL,
  RACE_STATUS_LABEL,
  raceDate,
  raceDateTime,
  REFERENCE_SOURCE_LABEL,
  timeRangeText,
  TRIAL_SESSION_LABEL,
  TRIAL_STATUS_LABEL,
} from '@/lib/race-labels';

import { StatusBadge, TableScroll } from './control-center-table';
import { ResourceState, useControlCenterResource } from './control-center-ui';

const NOT_INFORMED = 'Não informado';

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-border py-2 last:border-b-0 sm:flex-row sm:justify-between sm:gap-4">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-label sm:text-right">{children}</dd>
    </div>
  );
}

function Lines({ title, lines }: { title: string; lines: readonly ReactNode[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="mt-3">
      <h5 className="text-xs font-semibold">{title}</h5>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
        {lines.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

export function ClassificationBadge({
  classification,
}: {
  classification: RaceTargetClassification;
}) {
  const { tone, variant } = classificationTone(classification);
  return (
    <StatusBadge tone={tone} variant={variant}>
      {RACE_TARGET_CLASSIFICATION_LABELS[classification]}
    </StatusBadge>
  );
}

function timeWithPace(seconds: number, meters: number): string {
  return `${formatRaceTime(seconds)} (${formatPacePerKm(seconds, meters)})`;
}

export function declaredGoalText(details: RaceDetails): string {
  if (details.goalType === 'FINISH') return 'Completar a prova';
  return details.declaredTargetSeconds
    ? timeWithPace(details.declaredTargetSeconds, details.distanceMeters)
    : NOT_INFORMED;
}

export function recommendedGoalText(assessment: RaceAssessment, details: RaceDetails): string {
  if (assessment.recommendedTargetSeconds === null) {
    return assessment.recommendedGoal === 'FINISH' ? 'Completar a prova' : NOT_INFORMED;
  }
  const time = timeWithPace(assessment.recommendedTargetSeconds, details.distanceMeters);
  return assessment.recommendedGoal === 'FINISH' ? `Completar a prova (referência: ${time})` : time;
}

export function raceLine(details: RaceDetails): string {
  return [
    RACE_KIND_LABELS[details.kind],
    formatRaceDistance(details.distanceMeters),
    raceDate(details.date),
    details.startTime ? `largada às ${details.startTime}` : null,
    details.elevationGainMeters ? `${num(details.elevationGainMeters, 0)} m de subida` : null,
    details.climate
      ? `clima ${RACE_CLIMATE_LABELS[details.climate].toLocaleLowerCase('pt-BR')}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function AssessmentView({ assessment }: { assessment: RaceAssessment }) {
  const { volume, basis } = assessment;
  return (
    <div className="mt-4">
      <h4 className="flex flex-wrap items-center gap-2 text-label font-semibold">
        Avaliação da meta <ClassificationBadge classification={assessment.classification} />
      </h4>
      <dl className="mt-2">
        <Fact label="Base para a distância">{RACE_READINESS_LABELS[assessment.readiness]}</Fact>
        <Fact label="Faixa projetada no dia da prova">
          {assessment.projectedRange ? timeRangeText(assessment.projectedRange) : NOT_INFORMED}
        </Fact>
        <Fact label="Estimativa de hoje">
          {assessment.currentEstimateSeconds !== null
            ? formatRaceTime(assessment.currentEstimateSeconds)
            : NOT_INFORMED}
        </Fact>
        <Fact label="Confiança da avaliação">{CONFIDENCE_LABEL[assessment.confidence]}</Fact>
        <Fact label="Semanas até a prova">
          {assessment.weeksAvailable} (mínimo seguro: {assessment.minWeeksSafe})
        </Fact>
        <Fact label="Volume semanal">
          {num(volume.currentWeeklyKm)} km hoje · pico necessário {num(volume.requiredPeakWeeklyKm)}{' '}
          km · alcançável {num(volume.reachablePeakWeeklyKm)} km
        </Fact>
        <Fact label="Longão necessário">{num(volume.requiredLongRunKm)} km</Fact>
        <Fact label="Marca de referência">
          {basis.reference
            ? `${formatRaceTime(basis.reference.seconds)} em ${formatRaceDistance(basis.reference.distanceMeters)} · ${REFERENCE_SOURCE_LABEL[basis.reference.source]}`
            : NOT_INFORMED}
        </Fact>
        <Fact label="Constância (últimas 8 semanas)">
          {basis.runningWeeksLast8} de 8 semanas com corrida
        </Fact>
      </dl>
      <Lines title="Por quê" lines={assessment.reasons} />
      <Lines
        title="Alternativas para o aluno"
        lines={assessment.alternatives.map((alternative) => alternative.description)}
      />
      <Lines
        title="Dados que faltam"
        lines={assessment.gaps.map(
          (gap) =>
            `${gap.label} · ${GAP_COLLECT_LABEL[gap.collectBy]} (${GAP_IMPORTANCE_LABEL[gap.importance]})`,
        )}
      />
      <Lines title="Riscos" lines={assessment.risks.map((risk) => RACE_RISK_LABEL[risk])} />
    </div>
  );
}

export function ergogenicLines(protocol: FuelingProtocolView['protocol']): string[] {
  return protocol.ergogenics.map(
    (item) => `${ERGOGENIC_LABELS[item.kind]}: ${item.dose} · ${item.timing}`,
  );
}

function FuelingSummary({ fueling }: { fueling: FuelingProtocolView }) {
  const pending = fueling.status === 'PENDING_REVIEW';
  const ergogenics = ergogenicLines(fueling.protocol);
  return (
    <div className="mt-4">
      <h4 className="text-label font-semibold">Protocolo de suplementação da prova</h4>
      <dl className="mt-2">
        <Fact label="Etapa">
          {FUELING_STAGE_LABEL[fueling.stage]} · versão {fueling.version}
        </Fact>
        <Fact label="Situação">
          <StatusBadge
            tone={pending ? 'neutral' : fueling.status === 'ACTIVE' ? 'positive' : 'quiet'}
          >
            {FUELING_STATUS_LABEL[fueling.status]}
          </StatusBadge>
        </Fact>
        {pending ? (
          <Fact label="Liberação ao aluno">
            {fueling.clinical
              ? 'Caso clínico: só sai depois que o nutricionista liberar'
              : fueling.releaseAt
                ? `Automática em ${raceDateTime(fueling.releaseAt)}, se ninguém agir antes`
                : 'Depois da revisão do nutricionista'}
          </Fact>
        ) : fueling.clinical ? (
          <Fact label="Caso clínico">Sim, revisão obrigatória do nutricionista</Fact>
        ) : null}
        <Fact label="Alvos por hora de prova">{perHourText(fueling.protocol.targets)}</Fact>
        <Fact label="Recursos ergogênicos">
          {ergogenics.length > 0 ? ergogenics.join(' | ') : 'Nenhum'}
        </Fact>
      </dl>
      {pending && fueling.exceptionCaseId ? (
        <Link
          href={`/dashboard/fila/${fueling.exceptionCaseId}`}
          className="mt-2 inline-flex text-label font-medium underline-offset-4 hover:underline"
        >
          Abrir a revisão na Fila do Profissional
        </Link>
      ) : null}
    </div>
  );
}

function feedbackLines(feedback: FuelingFeedback): string[] {
  const lines = [
    FOLLOWED_PLAN_LABEL[feedback.followedPlan],
    `Desconforto gástrico ${feedback.giDistress}/10`,
    feedback.symptoms.length > 0
      ? `Sintomas: ${feedback.symptoms.map((symptom) => GI_SYMPTOM_LABELS[symptom]).join(', ')}`
      : 'Sem sintomas',
    `Energia no fim ${feedback.energyLate}/5`,
    feedback.muscleCramps ? 'Teve cãibras' : 'Sem cãibras',
  ];
  if (feedback.weightBeforeKg !== undefined && feedback.weightAfterKg !== undefined) {
    lines.push(`Peso ${num(feedback.weightBeforeKg)} → ${num(feedback.weightAfterKg)} kg`);
  }
  if (feedback.notes) lines.push(`“${feedback.notes}”`);
  return lines;
}

const TH = 'px-3 py-2 text-left text-xs font-medium text-muted-foreground';
const CELL = 'px-3 py-2 align-top text-xs';

export function TrialsTable({ trials }: { trials: readonly FuelingTrialView[] }) {
  if (trials.length === 0) {
    return <p className="mt-2 text-xs text-muted-foreground">Nenhum teste planejado ainda.</p>;
  }
  return (
    <div className="mt-2 rounded-lg border border-border">
      <TableScroll label="Testes de suplementação nos treinos">
        <table className="w-full min-w-[48rem]">
          <thead>
            <tr className="border-b border-border">
              <th className={TH}>Etapa</th>
              <th className={TH}>Foco</th>
              <th className={TH}>Situação</th>
              <th className={TH}>Data</th>
              <th className={TH}>Plano</th>
              <th className={TH}>Retorno do aluno</th>
              <th className={TH}>Ajuste no protocolo</th>
            </tr>
          </thead>
          <tbody>
            {trials.map((trial) => (
              <tr key={trial.id} className="border-b border-border last:border-b-0">
                <td className={CELL}>{trial.stage}</td>
                <td className={CELL}>{FUELING_TRIAL_FOCUS_LABELS[trial.focus]}</td>
                <td className={CELL}>{TRIAL_STATUS_LABEL[trial.status]}</td>
                <td className={`${CELL} whitespace-nowrap`}>
                  {trial.scheduledOn ? raceDate(trial.scheduledOn) : 'A definir'}
                </td>
                <td className={CELL}>
                  {num(trial.plan.carbGPerHour)} g/h · {num(trial.plan.fluidMlPerHour)} ml/h ·{' '}
                  {num(trial.plan.sodiumMgPerHour)} mg/h
                  {trial.plan.ergogenic ? ` · ${ERGOGENIC_LABELS[trial.plan.ergogenic]}` : ''}
                  <span className="block text-muted-foreground">
                    {TRIAL_SESSION_LABEL[trial.plan.session]}
                  </span>
                </td>
                <td className={CELL}>
                  {trial.feedback ? (
                    <ul className="space-y-0.5">
                      {feedbackLines(trial.feedback).map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  ) : (
                    '—'
                  )}
                </td>
                <td className={CELL}>{trial.adjustment ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </div>
  );
}

function RaceCard({ race }: { race: RaceView }) {
  const { details, assessment } = race;
  return (
    <article aria-label={details.name} className="rounded-lg border border-border p-4">
      <header className="space-y-1">
        <h3 className="flex flex-wrap items-center gap-2 text-label font-semibold">
          {details.name}
          <StatusBadge tone={race.priority === 'A' ? 'positive' : 'quiet'}>
            {RACE_PRIORITY_LABEL[race.priority]}
          </StatusBadge>
          <StatusBadge tone={race.status === 'ACTIVE' ? 'neutral' : 'quiet'}>
            {RACE_STATUS_LABEL[race.status]}
          </StatusBadge>
        </h3>
        <p className="text-xs text-muted-foreground">{raceLine(details)}</p>
        <p className="text-xs text-muted-foreground">
          Origem: {RACE_SOURCE_LABEL[race.source]} · registrada em {raceDateTime(race.createdAt)}
        </p>
      </header>
      <dl className="mt-3">
        <Fact label="Meta declarada pelo aluno">{declaredGoalText(details)}</Fact>
        <Fact label="Meta realista recomendada">
          {assessment ? recommendedGoalText(assessment, details) : NOT_INFORMED}
        </Fact>
        {race.resultSeconds !== null ? (
          <Fact label="Resultado na prova">
            {timeWithPace(race.resultSeconds, details.distanceMeters)}
          </Fact>
        ) : null}
      </dl>
      {assessment ? (
        <AssessmentView assessment={assessment} />
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          A avaliação da meta ainda não foi feita.
        </p>
      )}
      {race.fueling ? <FuelingSummary fueling={race.fueling} /> : null}
      {race.fueling || race.trials.length > 0 ? (
        <div className="mt-4">
          <h4 className="text-label font-semibold">Testes nos treinos</h4>
          <TrialsTable trials={race.trials} />
        </div>
      ) : null}
    </article>
  );
}

export function StudentRaces({ studentId }: { studentId: string }) {
  const load = useCallback(
    (signal?: AbortSignal) => getStudentRaces(studentId, signal),
    [studentId],
  );
  const { data, error, forbidden, loading, refresh } = useControlCenterResource(load);

  if (!data) {
    if (loading && !error) {
      return (
        <p role="status" className="text-xs text-muted-foreground">
          Carregando as provas…
        </p>
      );
    }
    return (
      <ResourceState
        loading={false}
        error={error}
        forbidden={forbidden}
        onRetry={() => void refresh()}
      />
    );
  }
  if (data.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        O aluno ainda não registrou provas. Ele pode contar pelo WhatsApp a prova que quer fazer.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {data.map((race) => (
        <RaceCard key={race.id} race={race} />
      ))}
    </div>
  );
}
