'use client';

import { useEffect, useState } from 'react';
import { CircleCheck, ClipboardList } from 'lucide-react';

import {
  MEASUREMENT_BOUNDS,
  MEASUREMENT_LABELS,
  MEASUREMENT_UNITS,
  type CycleReassessmentAnswers,
  type CycleReassessmentView,
  type DaySlot,
  type MeasurementInput,
  type MeasurementKind,
  type Weekday,
} from '@movivo/shared';

import {
  AVAILABLE_LABELS,
  AVAILABLE_MINUTES_OPTIONS,
  SLOT_ITEMS,
  type AvailableMinutes,
} from '@/components/onboarding/anamnesis-options';
import {
  ChoiceGroup,
  Combobox,
  FieldError,
  FieldHelp,
  FieldLabel,
  QuestionField,
  QuestionSection,
  ScaleChoice,
  TextArea,
  UnitInput,
  YesNo,
} from '@/components/onboarding/fields';
import { OnboardingShell } from '@/components/onboarding/onboarding-shell';
import { ProgressBar } from '@/components/onboarding/progress-bar';
import { StatusScreen } from '@/components/onboarding/status-screen';
import { StepFrame } from '@/components/onboarding/step-frame';
import { WEEKDAY_ITEMS } from '@/components/onboarding/weekday-items';
import { getReassessment, submitReassessment } from '@/lib/reassessment-api';
import { TrainingApiError } from '@/lib/training-api';

import { ReassessmentPhotos } from './reassessment-photos';

type Load = CycleReassessmentAnswers['phase']['trainingLoad'];
type Phase = Omit<CycleReassessmentAnswers['phase'], 'trainingLoad'>;
type PhaseKey = keyof Phase;

const KINDS: readonly MeasurementKind[] = [
  'WEIGHT',
  'WAIST',
  'HIP',
  'CHEST',
  'ARM',
  'THIGH',
  'CALF',
  'BODY_FAT_PERCENT',
];

const STEPS = ['Corpo', 'Fase', 'Rotina', 'Saúde'] as const;

const LOAD_ITEMS: ReadonlyArray<{ value: Load; label: string }> = [
  { value: 'TOO_EASY', label: 'Fácil demais' },
  { value: 'ADEQUATE', label: 'No ponto certo' },
  { value: 'TOO_HARD', label: 'Pesado demais' },
];

const SCALES: ReadonlyArray<{
  key: PhaseKey;
  legend: string;
  low: string;
  high: string;
  inverted?: boolean;
}> = [
  { key: 'overall', legend: 'No geral, como foi a fase?', low: 'muito ruim', high: 'excelente' },
  {
    key: 'foodPlanFit',
    legend: 'O plano alimentar coube na sua rotina?',
    low: 'nada',
    high: 'totalmente',
  },
  { key: 'energy', legend: 'Disposição no dia a dia', low: 'sem energia', high: 'ótima' },
  { key: 'sleep', legend: 'Sono', low: 'péssimo', high: 'ótimo' },
  {
    key: 'stress',
    legend: 'Tranquilidade no dia a dia',
    low: 'muito estressado',
    high: 'tranquilo',
    inverted: true,
  },
  {
    key: 'recovery',
    legend: 'Recuperação entre os treinos',
    low: 'sempre cansado',
    high: 'sempre recuperado',
  },
];

const MINUTES_ITEMS = AVAILABLE_MINUTES_OPTIONS.map((value) => ({
  value,
  label: AVAILABLE_LABELS[value],
}));

const DATE = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'UTC',
});

function localToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function methodOf(kind: MeasurementKind): MeasurementInput['method'] {
  if (kind === 'WEIGHT') return 'SCALE';
  if (kind === 'BODY_FAT_PERCENT') return 'ESTIMATED';
  return 'SELF_TAPE';
}

function measureError(kind: MeasurementKind, text: string): string | undefined {
  if (!text.trim()) return undefined;
  const value = Number(text.replace(',', '.'));
  const [min, max] = MEASUREMENT_BOUNDS[kind];
  if (Number.isFinite(value) && value >= min && value <= max) return undefined;
  return `${MEASUREMENT_LABELS[kind]}: informe um valor entre ${min} e ${max} ${MEASUREMENT_UNITS[kind]}.`;
}

function completePhase(phase: Partial<Phase>): Phase | null {
  return SCALES.every(({ key }) => phase[key] !== undefined) ? (phase as Phase) : null;
}

function formatNumber(value: number): string {
  return value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
}

export function ReassessmentForm() {
  const [view, setView] = useState<CycleReassessmentView | null | undefined>(undefined);
  const [step, setStep] = useState(0);
  const [measures, setMeasures] = useState<Partial<Record<MeasurementKind, string>>>({});
  const [phase, setPhase] = useState<Partial<Phase>>({});
  const [trainingLoad, setTrainingLoad] = useState<Load | null>(null);
  const [whatWorked, setWhatWorked] = useState('');
  const [whatDidNot, setWhatDidNot] = useState('');
  const [routineChanged, setRoutineChanged] = useState<boolean | undefined>(undefined);
  const [weekdays, setWeekdays] = useState<Weekday[]>([]);
  const [slot, setSlot] = useState<DaySlot | 'ANY' | null>(null);
  const [minutes, setMinutes] = useState<AvailableMinutes | null>(null);
  const [routineNotes, setRoutineNotes] = useState('');
  const [sameGoal, setSameGoal] = useState<boolean | undefined>(undefined);
  const [goalNotes, setGoalNotes] = useState('');
  const [newPain, setNewPain] = useState<boolean | undefined>(undefined);
  const [newCondition, setNewCondition] = useState<boolean | undefined>(undefined);
  const [healthNotes, setHealthNotes] = useState('');
  const [foodDifficulties, setFoodDifficulties] = useState('');
  const [newRestrictions, setNewRestrictions] = useState('');
  const [freeText, setFreeText] = useState('');
  const [loadError, setLoadError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getReassessment()
      .then(setView)
      .catch((caught: unknown) => {
        setLoadError(
          caught instanceof TrainingApiError && caught.status === 401
            ? 'Abra o link mais recente da reavaliação que chegou no seu WhatsApp.'
            : 'Não foi possível carregar a reavaliação agora. Tente de novo em instantes.',
        );
      });
  }, []);

  const latest = new Map((view?.latestMeasurements ?? []).map((m) => [m.kind, m]));

  const stepComplete = [
    KINDS.every((kind) => !measureError(kind, measures[kind] ?? '')),
    trainingLoad !== null && completePhase(phase) !== null,
    routineChanged !== undefined &&
      sameGoal !== undefined &&
      (!routineChanged || weekdays.length > 0),
    newPain !== undefined && newCondition !== undefined,
  ][step];
  const last = step === STEPS.length - 1;

  function goTo(next: number) {
    setStep(next);
    setSubmitError('');
    window.scrollTo({ top: 0 });
  }

  function measurements(): MeasurementInput[] {
    const measuredOn = localToday();
    return KINDS.flatMap((kind) => {
      const raw = (measures[kind] ?? '').replace(',', '.').trim();
      return raw ? [{ kind, value: Number(raw), method: methodOf(kind), measuredOn }] : [];
    });
  }

  async function submit() {
    const scores = completePhase(phase);
    if (!view || !trainingLoad || !scores) return;
    const answers: CycleReassessmentAnswers = {
      measurements: measurements(),
      phase: { ...scores, trainingLoad },
      whatWorked: whatWorked.trim(),
      whatDidNot: whatDidNot.trim(),
      routine: {
        changed: routineChanged === true,
        daysPerWeek: routineChanged ? weekdays.length : null,
        sessionMinutes: routineChanged && minutes ? Number(minutes) : null,
        notes: routineChanged ? routineNotes.trim() : '',
        weekdays: routineChanged ? weekdays : [],
        slot: routineChanged && slot && slot !== 'ANY' ? slot : null,
      },
      goals: { stillTheSame: sameGoal === true, notes: sameGoal ? '' : goalNotes.trim() },
      health: {
        newPainOrInjury: newPain === true,
        newCondition: newCondition === true,
        notes: newPain || newCondition ? healthNotes.trim() : '',
      },
      nutrition: {
        difficulties: foodDifficulties.trim(),
        newRestrictions: newRestrictions.trim(),
      },
      freeText: freeText.trim(),
    };
    setBusy(true);
    setSubmitError('');
    try {
      await submitReassessment(view.id, answers);
      setDone(true);
      window.scrollTo({ top: 0 });
    } catch (caught) {
      setSubmitError(caught instanceof Error ? caught.message : 'Não foi possível enviar.');
    } finally {
      setBusy(false);
    }
  }

  function text(
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    max: number,
    help?: string,
  ) {
    return (
      <QuestionField>
        <FieldLabel htmlFor={id} optional>
          {label}
        </FieldLabel>
        {help && <FieldHelp>{help}</FieldHelp>}
        <TextArea id={id} value={value} onChange={onChange} maxLength={max} />
      </QuestionField>
    );
  }

  function bodyStep(current: CycleReassessmentView) {
    return (
      <>
        <QuestionSection
          title="Medidas de hoje"
          description="Se puder, meça de manhã, em jejum, no mesmo ponto do corpo do cadastro. Preencha só o que tiver."
        >
          <div className="grid grid-cols-2 gap-x-3 gap-y-6">
            {KINDS.map((kind) => {
              const id = `reassessment-${kind}`;
              const unit = MEASUREMENT_UNITS[kind];
              const before = latest.get(kind);
              const value = measures[kind] ?? '';
              return (
                <QuestionField key={kind}>
                  <FieldLabel htmlFor={id} optional>
                    {`${MEASUREMENT_LABELS[kind]} (${unit})`}
                  </FieldLabel>
                  <UnitInput
                    id={id}
                    value={value}
                    onChange={(next) => setMeasures((prev) => ({ ...prev, [kind]: next }))}
                    unit={unit}
                    maxInteger={3}
                    decimals={1}
                    placeholder={`0 ${unit}`}
                  />
                  {before && (
                    <FieldHelp>
                      {`Antes: ${formatNumber(before.value)} ${unit} em ${DATE.format(new Date(before.measuredOn))}`}
                    </FieldHelp>
                  )}
                  <FieldError message={measureError(kind, value)} />
                </QuestionField>
              );
            })}
          </div>
        </QuestionSection>
        <QuestionSection>
          <ReassessmentPhotos
            reassessmentId={current.id}
            photos={current.photos}
            sex={current.biologicalSex}
          />
        </QuestionSection>
      </>
    );
  }

  function phaseStep() {
    return (
      <>
        <QuestionSection title="Treino">
          <ChoiceGroup
            legend="Os treinos foram"
            items={LOAD_ITEMS}
            selected={trainingLoad ? [trainingLoad] : []}
            onToggle={setTrainingLoad}
            layout="stack"
          />
          {SCALES.filter(({ key }) => key === 'overall' || key === 'recovery').map(scale)}
        </QuestionSection>
        <QuestionSection title="Dia a dia">
          {SCALES.filter(({ key }) => key !== 'overall' && key !== 'recovery').map(scale)}
        </QuestionSection>
        <QuestionSection title="Na sua opinião">
          {text('reassessment-worked', 'O que funcionou melhor?', whatWorked, setWhatWorked, 600)}
          {text(
            'reassessment-did-not',
            'O que atrapalhou ou não funcionou?',
            whatDidNot,
            setWhatDidNot,
            600,
          )}
        </QuestionSection>
      </>
    );
  }

  function scale({ key, legend, low, high, inverted }: (typeof SCALES)[number]) {
    const stored = phase[key];
    const flip = (value: number) => (inverted ? 6 - value : value);
    return (
      <ScaleChoice
        key={key}
        legend={legend}
        low={low}
        high={high}
        value={stored === undefined ? undefined : flip(stored)}
        onChange={(value) => setPhase((prev) => ({ ...prev, [key]: flip(value) }))}
      />
    );
  }

  function routineStep() {
    return (
      <>
        <QuestionSection title="Rotina">
          <YesNo legend="A sua rotina mudou?" value={routineChanged} onChange={setRoutineChanged} />
          {routineChanged && (
            <>
              <Combobox
                id="reassessment-days"
                legend="Em quais dias você consegue treinar agora?"
                items={WEEKDAY_ITEMS}
                multiple
                value={weekdays}
                onChange={(day) =>
                  setWeekdays((current) =>
                    WEEKDAY_ITEMS.map((item) => item.value).filter((value) =>
                      value === day ? !current.includes(day) : current.includes(value),
                    ),
                  )
                }
                placeholder="Selecione os dias"
              />
              <ChoiceGroup
                legend="Em que período do dia?"
                optional
                items={SLOT_ITEMS}
                selected={slot ? [slot] : []}
                onToggle={setSlot}
              />
              <ChoiceGroup
                legend="Quanto tempo você tem para cada treino?"
                help="Conte só o treino, sem o deslocamento."
                optional
                items={MINUTES_ITEMS}
                selected={minutes ? [minutes] : []}
                onToggle={setMinutes}
                layout="stack"
              />
              {text(
                'reassessment-routine-notes',
                'O que mudou?',
                routineNotes,
                setRoutineNotes,
                400,
              )}
            </>
          )}
        </QuestionSection>
        <QuestionSection title="Objetivo">
          <YesNo
            legend="O seu objetivo continua o mesmo?"
            value={sameGoal}
            onChange={setSameGoal}
          />
          {sameGoal === false &&
            text('reassessment-goal', 'Qual é o objetivo agora?', goalNotes, setGoalNotes, 400)}
        </QuestionSection>
      </>
    );
  }

  function healthStep() {
    return (
      <>
        <QuestionSection title="Saúde">
          <YesNo legend="Teve alguma dor ou lesão nova?" value={newPain} onChange={setNewPain} />
          <YesNo
            legend="Surgiu alguma condição de saúde ou mudança de medicação?"
            value={newCondition}
            onChange={setNewCondition}
          />
          {(newPain || newCondition) &&
            text(
              'reassessment-health',
              'Conta o que aconteceu',
              healthNotes,
              setHealthNotes,
              500,
              'Eu te respondo no WhatsApp, e isso entra no seu próximo ciclo.',
            )}
        </QuestionSection>
        <QuestionSection title="Alimentação">
          {text(
            'reassessment-food',
            'O que foi mais difícil na alimentação?',
            foodDifficulties,
            setFoodDifficulties,
            500,
          )}
          {text(
            'reassessment-restrictions',
            'Alguma restrição ou preferência nova?',
            newRestrictions,
            setNewRestrictions,
            300,
            'Por exemplo: virou vegetariano, parou de comer peixe, descobriu intolerância a lactose.',
          )}
        </QuestionSection>
        <QuestionSection>
          {text('reassessment-free', 'Quer contar mais alguma coisa?', freeText, setFreeText, 800)}
        </QuestionSection>
      </>
    );
  }

  const FRAMES = [
    {
      title: 'Seu corpo agora',
      description:
        'Medidas e fotos são opcionais, mas mostram a sua evolução melhor do que a balança sozinha.',
    },
    {
      title: 'Como foi a fase',
      description: 'Responda pelo geral do ciclo, não só pela última semana.',
    },
    {
      title: 'Sua rotina e seu objetivo',
      description: 'Se algo mudou, o próximo ciclo já nasce do jeito que a sua vida está hoje.',
    },
    {
      title: 'Saúde e alimentação',
      description:
        'Última etapa. Com isso a equipe fecha o seu próximo plano de treino e de alimentação.',
    },
  ] as const;

  let content: React.ReactNode;
  if (loadError) {
    content = (
      <StatusScreen
        icon={<ClipboardList aria-hidden="true" className="size-10 text-verde-pulso" />}
        title="Não conseguimos abrir a sua reavaliação"
      >
        <p role="alert" className="max-w-md text-body text-muted-foreground">
          {loadError}
        </p>
      </StatusScreen>
    );
  } else if (view === undefined) {
    content = (
      <p role="status" className="py-16 text-center text-body text-muted-foreground">
        Carregando a sua reavaliação…
      </p>
    );
  } else if (done) {
    content = (
      <StatusScreen
        icon={<CircleCheck aria-hidden="true" className="size-12 text-verde-pulso" />}
        title="Reavaliação enviada!"
      >
        <p role="status" className="max-w-md text-body text-muted-foreground">
          Recebi tudo. Agora a equipe compara o começo com o agora e monta o seu próximo ciclo de
          treino e de alimentação. Eu te aviso no WhatsApp quando estiver pronto.
        </p>
      </StatusScreen>
    );
  } else if (view === null) {
    content = (
      <StatusScreen
        icon={<ClipboardList aria-hidden="true" className="size-10 text-verde-pulso" />}
        title="Nenhuma reavaliação aberta agora"
      >
        <p className="max-w-md text-body text-muted-foreground">
          Não há reavaliação aberta agora. A gente avisa no WhatsApp quando o seu ciclo terminar.
        </p>
      </StatusScreen>
    );
  } else if (view.status !== 'SENT') {
    content = (
      <StatusScreen
        icon={<CircleCheck aria-hidden="true" className="size-12 text-verde-pulso" />}
        title="Reavaliação encerrada"
      >
        <p className="max-w-md text-body text-muted-foreground">
          A reavaliação deste ciclo já foi fechada. O seu próximo plano de treino e de alimentação
          chega pelo WhatsApp.
        </p>
      </StatusScreen>
    );
  } else {
    const frame = FRAMES[step] ?? FRAMES[0];
    const body = [bodyStep(view), phaseStep(), routineStep(), healthStep()][step];
    content = (
      <div className="flex flex-col gap-6">
        <ProgressBar
          labels={STEPS}
          ariaLabel="Progresso da reavaliação"
          currentStep={step + 1}
          completedSteps={STEPS.map((_, index) => index + 1).filter((n) => n <= step)}
          context="Reavaliação do ciclo"
        />
        <StepFrame
          key={frame.title}
          title={
            step === 0 && view.firstName
              ? `${view.firstName}, como está o seu corpo agora?`
              : frame.title
          }
          description={frame.description}
          canContinue={Boolean(stepComplete)}
          saving={busy}
          continueLabel={last ? 'Enviar reavaliação' : 'Continuar'}
          onContinue={() => (last ? void submit() : goTo(step + 1))}
          onBack={step > 0 ? () => goTo(step - 1) : undefined}
        >
          {body}
          <FieldError message={submitError} />
        </StepFrame>
      </div>
    );
  }

  return <OnboardingShell>{content}</OnboardingShell>;
}
