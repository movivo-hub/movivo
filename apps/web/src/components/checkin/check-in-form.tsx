'use client';

import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CircleCheck } from 'lucide-react';

import type { CheckInAnswers, CheckInQuestion } from '@movivo/shared';

import {
  ChoiceGroup,
  FieldError,
  FieldHelp,
  FieldLabel,
  QuestionField,
  ScaleChoice,
  TextArea,
  UnitInput,
  YesNo,
} from '@/components/onboarding/fields';
import { OnboardingShell } from '@/components/onboarding/onboarding-shell';
import { ProgressBar } from '@/components/onboarding/progress-bar';
import { StatusScreen } from '@/components/onboarding/status-screen';
import { StepFrame } from '@/components/onboarding/step-frame';
import { answerCheckIn, getCurrentCheckIn, type CurrentCheckIn } from '@/lib/checkin-api';
import { TrainingApiError } from '@/lib/training-api';

import { parsePrompt } from './question-prompt';

interface Group {
  label: string;
  title: string;
  description: string;
  keys: readonly string[];
}

const GROUPS: readonly Group[] = [
  {
    label: 'Corpo',
    title: 'Seu corpo nesta semana',
    description: 'Dor, peso e recuperação ajudam a ajustar a carga dos próximos treinos.',
    keys: ['pain', 'pain_where', 'weight_kg', 'soreness'],
  },
  {
    label: 'Semana',
    title: 'Como foi a sua semana',
    description: 'Energia, sono e estresse mudam o que o seu corpo aguenta. Responda pelo geral.',
    keys: ['energy', 'sleep', 'calm', 'stress', 'motivation', 'intensity_feel', 'barrier'],
  },
  {
    label: 'Alimentação',
    title: 'Sua alimentação',
    description: 'Sem culpa: conta como foi de verdade, para o plano caber na sua rotina.',
    keys: ['food_week', 'food_difficulty'],
  },
  {
    label: 'Próxima semana',
    title: 'Para a próxima semana',
    description: 'Com isso a gente prepara a semana que vem do jeito que ela vai ser.',
    keys: ['next_week', 'win', 'help_with'],
  },
];

const FALLBACK_GROUP = 1;
const WEIGHT_KEY = 'weight_kg';
const WEIGHT_RANGE = { min: 30, max: 300 } as const;

function groupQuestions(questions: readonly CheckInQuestion[]) {
  const buckets = GROUPS.map((group) => ({ ...group, questions: [] as CheckInQuestion[] }));
  for (const question of questions) {
    const index = GROUPS.findIndex((group) => group.keys.includes(question.key));
    buckets[index === -1 ? FALLBACK_GROUP : index]?.questions.push(question);
  }
  return buckets.filter((bucket) => bucket.questions.length > 0);
}

function isOptional(question: CheckInQuestion): boolean {
  return question.type === 'TEXT' || question.key === WEIGHT_KEY;
}

function parseWeight(text: string): number | null {
  if (!text.trim()) return null;
  const value = Number(text.replace(',', '.'));
  return Number.isFinite(value) ? value : Number.NaN;
}

function weightError(text: string): string | undefined {
  const value = parseWeight(text);
  if (value === null) return undefined;
  if (Number.isNaN(value) || value < WEIGHT_RANGE.min || value > WEIGHT_RANGE.max) {
    return `Informe um peso entre ${WEIGHT_RANGE.min} e ${WEIGHT_RANGE.max} kg.`;
  }
  return undefined;
}

export function CheckInForm() {
  const [checkIn, setCheckIn] = useState<CurrentCheckIn | null | undefined>(undefined);
  const [answers, setAnswers] = useState<CheckInAnswers>({});
  const [weightText, setWeightText] = useState('');
  const [step, setStep] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getCurrentCheckIn()
      .then(setCheckIn)
      .catch((caught: unknown) => {
        setLoadError(
          caught instanceof TrainingApiError && caught.status === 401
            ? 'Abra o link mais recente do check-in que chegou no seu WhatsApp.'
            : 'Não foi possível carregar o check-in agora. Tente de novo em instantes.',
        );
      });
  }, []);

  const groups = useMemo(() => groupQuestions(checkIn?.questions ?? []), [checkIn]);

  const isVisible = (question: CheckInQuestion) =>
    !question.showIf || answers[question.showIf.key] === question.showIf.equals;

  const set = (key: string, value: number | boolean | string) =>
    setAnswers((prev) => {
      const next = { ...prev, [key]: value };
      for (const question of checkIn?.questions ?? []) {
        if (question.showIf?.key === key && question.showIf.equals !== value) {
          delete next[question.key];
        }
      }
      return next;
    });

  const clear = (key: string) =>
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

  function changeWeight(text: string) {
    setWeightText(text);
    const value = parseWeight(text);
    if (value === null || Number.isNaN(value) || weightError(text)) clear(WEIGHT_KEY);
    else set(WEIGHT_KEY, value);
  }

  function changeText(key: string, text: string) {
    if (text.trim()) set(key, text);
    else clear(key);
  }

  const current = groups[step];
  const visible = (current?.questions ?? []).filter(isVisible);
  const stepComplete =
    visible.every((question) => isOptional(question) || answers[question.key] !== undefined) &&
    !visible.some((question) => question.key === WEIGHT_KEY && weightError(weightText));
  const last = step === groups.length - 1;

  function goTo(next: number) {
    setStep(next);
    setSubmitError('');
    window.scrollTo({ top: 0 });
  }

  async function submit() {
    if (!checkIn) return;
    setBusy(true);
    setSubmitError('');
    try {
      await answerCheckIn(checkIn.id, answers);
      setDone(true);
      window.scrollTo({ top: 0 });
    } catch (caught) {
      setSubmitError(caught instanceof Error ? caught.message : 'Não foi possível enviar.');
    } finally {
      setBusy(false);
    }
  }

  function renderQuestion(question: CheckInQuestion) {
    const prompt = parsePrompt(question.prompt);
    const optional = prompt.optional || isOptional(question);
    const id = `check-in-${question.key}`;
    const value = answers[question.key];
    switch (question.type) {
      case 'SCALE_1_5':
        return (
          <ScaleChoice
            key={question.key}
            legend={prompt.title}
            low={prompt.low}
            high={prompt.high}
            value={typeof value === 'number' ? value : undefined}
            onChange={(next) => set(question.key, next)}
          />
        );
      case 'YES_NO':
        return (
          <YesNo
            key={question.key}
            legend={prompt.title}
            value={typeof value === 'boolean' ? value : undefined}
            onChange={(next) => set(question.key, next)}
          />
        );
      case 'CHOICE':
        return (
          <ChoiceGroup
            key={question.key}
            legend={prompt.title}
            help={prompt.help}
            items={(question.options ?? []).map((option) => ({ value: option, label: option }))}
            selected={typeof value === 'string' ? [value] : []}
            onToggle={(next) => set(question.key, next)}
          />
        );
      case 'NUMBER':
        return (
          <QuestionField key={question.key}>
            <FieldLabel htmlFor={id} optional={optional}>
              {prompt.title}
            </FieldLabel>
            {prompt.help && <FieldHelp>{prompt.help}</FieldHelp>}
            <UnitInput
              id={id}
              value={weightText}
              onChange={changeWeight}
              unit="kg"
              maxInteger={3}
              decimals={1}
              placeholder="0 kg"
            />
            <FieldError message={weightError(weightText)} />
          </QuestionField>
        );
      case 'TEXT':
        return (
          <QuestionField key={question.key}>
            <FieldLabel htmlFor={id} optional={optional}>
              {prompt.title}
            </FieldLabel>
            {prompt.help && <FieldHelp>{prompt.help}</FieldHelp>}
            <TextArea
              id={id}
              value={typeof value === 'string' ? value : ''}
              onChange={(text) => changeText(question.key, text)}
              maxLength={1000}
            />
          </QuestionField>
        );
    }
  }

  let content: React.ReactNode;
  if (loadError) {
    content = (
      <StatusScreen
        icon={<CalendarCheck aria-hidden="true" className="size-10 text-verde-pulso" />}
        title="Não conseguimos abrir o seu check-in"
      >
        <p role="alert" className="max-w-md text-body text-muted-foreground">
          {loadError}
        </p>
      </StatusScreen>
    );
  } else if (checkIn === undefined) {
    content = (
      <p role="status" className="py-16 text-center text-body text-muted-foreground">
        Carregando o seu check-in…
      </p>
    );
  } else if (done) {
    content = (
      <StatusScreen
        icon={<CircleCheck aria-hidden="true" className="size-12 text-verde-pulso" />}
        title="Check-in enviado!"
      >
        <p role="status" className="max-w-md text-body text-muted-foreground">
          Obrigado. A gente usa o que você contou para ajustar a sua próxima semana. Se precisar de
          algo antes disso, é só chamar no WhatsApp.
        </p>
      </StatusScreen>
    );
  } else if (checkIn === null || !current) {
    content = (
      <StatusScreen
        icon={<CalendarCheck aria-hidden="true" className="size-10 text-verde-pulso" />}
        title="Nenhum check-in aberto agora"
      >
        <p className="max-w-md text-body text-muted-foreground">
          O check-in da semana chega pelo WhatsApp aos domingos. A gente avisa quando for a hora.
        </p>
      </StatusScreen>
    );
  } else {
    content = (
      <div className="flex flex-col gap-6">
        <ProgressBar
          labels={groups.map((group) => group.label)}
          ariaLabel="Progresso do check-in da semana"
          currentStep={step + 1}
          completedSteps={groups.map((_, index) => index + 1).filter((n) => n <= step)}
          context="Check-in da semana"
        />
        <StepFrame
          key={current.label}
          title={current.title}
          description={current.description}
          canContinue={stepComplete}
          saving={busy}
          continueLabel={last ? 'Enviar check-in' : 'Continuar'}
          onContinue={() => (last ? void submit() : goTo(step + 1))}
          onBack={step > 0 ? () => goTo(step - 1) : undefined}
        >
          {visible.map(renderQuestion)}
          <FieldError message={submitError} />
        </StepFrame>
      </div>
    );
  }

  return <OnboardingShell>{content}</OnboardingShell>;
}
