import { Download, Flag, Target } from 'lucide-react';
import { SESSION_MODALITY_LABELS, type PlanRead } from '@movivo/shared';

import { addWeeks, brDate, ENERGY_LABELS, planWeeks, text } from '@/lib/plan-format';
import { cn } from '@/lib/utils';

import { NutritionPlan } from './nutrition-plan';
import { PhysiqueSummary } from './physique-summary';
import { PlanTabs } from './plan-tabs';
import { Eyebrow, InfoGrid, MONO_LABEL, SectionTitle, Tiles, type InfoItem } from './plan-ui';
import { TrainingPlan } from './training-plan';

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'] as const;

const SLOT_LABELS = {
  MORNING: 'de manhã',
  AFTERNOON: 'à tarde',
  EVENING: 'à noite',
  ANY: '',
} as const;

export function dayLabel(date: string, slot: keyof typeof SLOT_LABELS): string {
  const d = new Date(`${date}T00:00:00Z`);
  const weekday = WEEKDAYS[d.getUTCDay()] ?? '';
  const short = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const when = SLOT_LABELS[slot];
  return `${weekday}, ${short}${when ? ` · ${when}` : ''}`;
}

function PdfLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-white px-5 text-label font-semibold text-petroleo outline-none transition-colors hover:border-petroleo/40 hover:bg-nevoa/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:self-start"
    >
      <Download aria-hidden="true" className="size-4" />
      {label}
    </a>
  );
}

function Upcoming({ training }: { training: NonNullable<PlanRead['training']> }) {
  if (training.upcoming.length === 0) return null;
  return (
    <section aria-labelledby="titulo-proximos" className="flex flex-col gap-3">
      <p id="titulo-proximos" className={MONO_LABEL}>
        Próximos treinos
      </p>
      <Tiles items={training.upcoming} keyOf={(s) => `${s.date}-${s.planSessionKey}`}>
        {(s) => (
          <>
            <span className="font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-petroleo">
              {dayLabel(s.date, s.slot)}
            </span>
            <span className="text-label font-semibold leading-snug text-grafite">
              {text(s.title)}
            </span>
            <span className="mt-auto font-mono text-[0.6875rem] tabular-nums text-musgo">
              {SESSION_MODALITY_LABELS[s.modality]} · {s.minutes} min
            </span>
          </>
        )}
      </Tiles>
    </section>
  );
}

const SEX_LABELS = { MALE: 'Masculino', FEMALE: 'Feminino' } as const;

const weight = (value: number) =>
  `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} kg`;

function studentColumns(plan: PlanRead): [InfoItem[], InfoItem[]] {
  const student = plan.student;
  const name = student?.fullName?.trim() || plan.firstName;
  const { training, nutrition } = plan;
  const weeks = training ? planWeeks(training) : 0;
  const startsOn = training?.startsOn ?? nutrition?.startsOn ?? null;
  const phase = training?.structure.phases[0]?.name;
  return [
    [
      { label: 'Nome', value: name ? text(name) : '–' },
      { label: 'Idade', value: student?.ageYears != null ? `${student.ageYears} anos` : '–' },
      { label: 'Objetivo', value: plan.strategy ? text(plan.strategy.title) : '–' },
      training
        ? { label: 'Mesociclo', value: phase ? text(phase) : '–' }
        : {
            label: 'Estratégia',
            value: nutrition ? (ENERGY_LABELS[nutrition.structure.strategy] ?? '–') : '–',
          },
      {
        label: 'Data início do protocolo',
        value: startsOn ? brDate(startsOn) : '–',
        mono: Boolean(startsOn),
      },
    ],
    [
      {
        label: 'Peso inicial',
        value: student?.initialWeightKg != null ? weight(student.initialWeightKg) : '–',
        mono: student?.initialWeightKg != null,
      },
      {
        label: 'Altura',
        value: student?.heightCm != null ? `${student.heightCm} cm` : '–',
        mono: student?.heightCm != null,
      },
      {
        label: 'Sexo',
        value: student?.biologicalSex ? SEX_LABELS[student.biologicalSex] : '–',
      },
      training
        ? {
            label: 'Frequência',
            value: `${training.structure.sessions.reduce((sum, session) => sum + session.weeklyFrequency, 0)}x por semana`,
          }
        : {
            label: 'Refeições por dia',
            value: nutrition ? String(nutrition.structure.meals.length) : '–',
          },
      {
        label: 'Data final do protocolo',
        value: training ? brDate(addWeeks(training.startsOn, weeks)) : '–',
        mono: Boolean(training),
      },
    ],
  ];
}

export function PlanView({ plan, pdfBaseUrl }: { plan: PlanRead; pdfBaseUrl?: string }) {
  const { strategy, training, nutrition } = plan;
  const hasGoals = plan.milestones.length > 0 || plan.tasks.length > 0;

  return (
    <main id="conteudo" className="flex flex-1 flex-col gap-10">
      <section aria-labelledby="titulo-plano" className="flex flex-col gap-4">
        <h1 id="titulo-plano" className="sr-only">
          {plan.firstName ? `Plano de ${plan.firstName}` : 'Seu plano'}
        </h1>
        <SectionTitle title="Informações do aluno" />
        <InfoGrid columns={studentColumns(plan)} />
        <p className="text-label leading-relaxed text-musgo">
          Montado a partir do que você contou, com a metodologia dos profissionais de Educação
          Física e Nutrição da MOVIVO. Ele muda com você: se algo não combinar com a sua rotina,
          responda no WhatsApp.
        </p>
      </section>

      {strategy || hasGoals ? (
        <div
          className={cn(
            'grid gap-px overflow-hidden rounded-2xl border border-border bg-border',
            strategy && hasGoals && 'md:grid-cols-2',
          )}
        >
          {strategy ? (
            <section
              aria-labelledby="titulo-estrategia"
              className="flex flex-col gap-4 bg-white p-5 sm:p-6"
            >
              <div className="flex items-center gap-2 text-petroleo">
                <Target aria-hidden="true" className="size-4" />
                <Eyebrow>Sua estratégia</Eyebrow>
              </div>
              <h2
                id="titulo-estrategia"
                className="text-[1.25rem] font-semibold leading-snug tracking-[-0.015em] text-grafite"
              >
                {text(strategy.title)}
              </h2>
              {strategy.indicators.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className={MONO_LABEL}>O que vamos acompanhar</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {strategy.indicators.map((indicator) => (
                      <li
                        key={indicator.key}
                        className="rounded-full border border-border px-2.5 py-1 text-label text-grafite"
                      >
                        {text(indicator.label)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <p className="mt-auto border-t border-border pt-3 text-label text-musgo">
                Vamos revisar a estratégia em {strategy.reviewAfterWeeks} semanas.
              </p>
            </section>
          ) : null}
          {hasGoals ? (
            <section
              aria-labelledby="titulo-metas"
              className="flex flex-col gap-4 bg-white p-5 sm:p-6"
            >
              <div className="flex items-center gap-2 text-petroleo">
                <Flag aria-hidden="true" className="size-4" />
                <Eyebrow>
                  <span id="titulo-metas">Suas metas</span>
                </Eyebrow>
              </div>
              <ul className="flex flex-col divide-y divide-border">
                {plan.tasks.map((task) => (
                  <li
                    key={task.title}
                    className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
                  >
                    <span className="text-label font-semibold text-grafite">
                      {text(task.title)}
                    </span>
                    <span className="shrink-0 font-mono text-[0.8125rem] tabular-nums text-petroleo">
                      {task.progress}/{task.target}
                    </span>
                  </li>
                ))}
                {plan.milestones.map((m) => (
                  <li
                    key={m.milestone.description}
                    className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
                  >
                    <span className="text-label text-grafite">{text(m.milestone.description)}</span>
                    <span className="shrink-0 font-mono text-[0.75rem] tabular-nums text-musgo">
                      até {brDate(m.dueOn)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      {plan.physique ? <PhysiqueSummary physique={plan.physique} /> : null}

      {training || nutrition ? (
        <PlanTabs
          panels={{
            ...(training
              ? {
                  treino: (
                    <TrainingPlan
                      plan={plan}
                      training={training}
                      actions={
                        <>
                          <Upcoming training={training} />
                          {pdfBaseUrl ? (
                            <PdfLink href={`${pdfBaseUrl}/treino`} label="Baixar o PDF do treino" />
                          ) : null}
                        </>
                      }
                    />
                  ),
                }
              : {}),
            ...(nutrition
              ? {
                  alimentacao: (
                    <NutritionPlan
                      structure={nutrition.structure}
                      startsOn={training?.startsOn ?? nutrition.startsOn}
                      actions={
                        pdfBaseUrl ? (
                          <PdfLink
                            href={`${pdfBaseUrl}/alimentacao`}
                            label="Baixar o PDF da alimentação"
                          />
                        ) : null
                      }
                    />
                  ),
                }
              : {}),
          }}
        />
      ) : null}

      <footer className="border-t border-border pt-6 text-label leading-relaxed text-musgo">
        As orientações não substituem acompanhamento presencial nem orientação médica. Em caso de
        dor, tontura ou qualquer sintoma fora do esperado, pare e fale com a gente.
      </footer>
    </main>
  );
}
