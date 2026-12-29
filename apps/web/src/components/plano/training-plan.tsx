import type * as React from 'react';
import {
  externalSportName,
  HYROX_STATION_LABELS,
  phaseRows,
  phasesHint,
  SESSION_MODALITY_LABELS,
  type PlanRead,
  type PaceReference,
  type PlanSession,
  type Weekday,
} from '@movivo/shared';

import {
  amount,
  dayName,
  LOAD_GLOSSARY,
  LOAD_LABELS,
  referenceLabels,
  restLabel,
  SEGMENT_LABELS,
  TECHNIQUE_GLOSSARY,
  TECHNIQUE_LABELS,
  targetLabel,
  text,
  volume,
  weekGroups,
  type TrainingPlan as Training,
} from '@/lib/plan-format';
import { cn } from '@/lib/utils';

import {
  Legend,
  MONO_LABEL,
  PDF_BAND,
  PDF_LINE,
  PlanCard,
  PlanSection,
  SummaryCard,
  TH,
  Tiles,
} from './plan-ui';

interface Column {
  label: string;
  short?: string;
  width: string;
}

interface SpecRow {
  key: string;
  title: string;
  details?: string;
  cells: string[];
  strong?: boolean;
}

interface Spec {
  columns: Column[];
  rows: SpecRow[];
  mobile: string;
}

const MAIN_COLUMN = 'minmax(0,1fr)';
const TWO_MOBILE_COLUMNS = 'max-sm:grid-cols-2';

function SpecTable({ spec, label }: { spec: Spec; label: string }) {
  const template = [MAIN_COLUMN, ...spec.columns.map((column) => column.width)].join(' ');
  return (
    <div role="table" aria-label={label}>
      <div
        role="row"
        className={cn('hidden gap-4 border-b px-6 py-2.5 sm:grid', PDF_BAND, PDF_LINE)}
        style={{ gridTemplateColumns: template }}
      >
        <span role="columnheader" className={TH}>
          {label}
        </span>
        {spec.columns.map((column) => (
          <span key={column.label} role="columnheader" className={cn(TH, 'text-center')}>
            {column.label}
          </span>
        ))}
      </div>
      {spec.rows.map((row) => (
        <div
          key={row.key}
          role="row"
          className={cn(
            'grid gap-3 border-b px-5 py-4 last:border-b-0 max-sm:!grid-cols-1 sm:items-start sm:gap-4 sm:px-6',
            PDF_LINE,
          )}
          style={{ gridTemplateColumns: template }}
        >
          <div role="cell" className="min-w-0">
            <p
              className={cn(
                'text-body font-semibold leading-snug text-grafite',
                row.strong && 'text-petroleo',
              )}
            >
              {row.title}
            </p>
            {row.details ? (
              <p className="mt-1 text-label leading-relaxed text-musgo">{row.details}</p>
            ) : null}
          </div>
          <div
            className={cn(
              'contents max-sm:grid max-sm:gap-px max-sm:overflow-hidden max-sm:rounded-xl max-sm:border max-sm:border-border max-sm:bg-border',
              spec.mobile,
            )}
          >
            {spec.columns.map((column, index) => (
              <div
                key={column.label}
                role="cell"
                className="flex min-w-0 flex-col items-center gap-1 text-center max-sm:bg-white max-sm:px-1.5 max-sm:py-2.5"
              >
                <span
                  className={cn(
                    MONO_LABEL,
                    'whitespace-nowrap text-[0.5625rem] tracking-[0.08em] sm:sr-only',
                  )}
                >
                  <span aria-hidden="true" className="sm:hidden">
                    {column.short ?? column.label}
                  </span>
                  <span className="sr-only">{column.label}</span>
                </span>
                <span className="whitespace-nowrap font-mono text-[0.8125rem] font-medium tabular-nums text-grafite sm:text-[0.875rem]">
                  {row.cells[index]}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function strengthSpec(content: Extract<PlanSession['content'], { modality: 'STRENGTH' }>): Spec {
  return {
    columns: [
      { label: 'Séries', width: '56px' },
      { label: 'Reps / tempo', short: 'Reps/tempo', width: '104px' },
      { label: 'Descanso', width: '88px' },
      { label: 'RIR', width: '44px' },
    ],
    mobile: 'max-sm:grid-cols-[1fr_1.5fr_1.25fr_0.75fr]',
    rows: content.exercises.map((e, index) => ({
      key: `${e.exerciseId}-${index}`,
      title: text(e.name),
      details: [
        e.technique ? `Técnica: ${TECHNIQUE_LABELS[e.technique]}` : null,
        `Carga: ${LOAD_LABELS[e.loadStrategy].toLowerCase()}`,
        e.warmup?.length
          ? `Aquecimento: ${e.warmup.map((w) => `${w.sets} × ${amount(w)}`).join(' + ')}`
          : null,
        e.notes ? text(e.notes) : null,
      ]
        .filter(Boolean)
        .join('  ·  '),
      cells: [
        String(e.sets),
        amount(e),
        restLabel(e.restSeconds),
        e.rir !== undefined ? String(e.rir) : '–',
      ],
    })),
  };
}

function runningSpec(content: Extract<PlanSession['content'], { modality: 'RUNNING' }>): Spec {
  return {
    columns: [
      { label: 'Volume', width: '64px' },
      { label: 'Alvo', width: '120px' },
      { label: 'Ritmo', width: '128px' },
      { label: 'Esteira', width: '88px' },
    ],
    mobile: TWO_MOBILE_COLUMNS,
    rows: content.segments.map((s, index) => {
      const reference = referenceLabels(s.paceReference, s.target);
      return {
        key: `${s.type}-${index}`,
        title: `${SEGMENT_LABELS[s.type]}${s.repeat && s.repeat > 1 ? ` × ${s.repeat}` : ''}`,
        details: s.notes ? text(s.notes) : undefined,
        cells: [
          volume(s.distanceMeters, s.durationSeconds),
          targetLabel(s.target),
          reference.pace,
          reference.speed,
        ],
      };
    }),
  };
}

function hyroxSpec(content: Extract<PlanSession['content'], { modality: 'HYROX' }>): Spec {
  const rows: SpecRow[] = content.blocks.map((b, index) => {
    if (b.type === 'RUN') {
      return {
        key: `run-${index}`,
        title: 'Corrida',
        cells: [volume(b.distanceMeters), targetLabel(b.target)],
      };
    }
    if (b.type === 'REST') {
      return {
        key: `rest-${index}`,
        title: 'Pausa',
        cells: [volume(undefined, b.durationSeconds), '–'],
      };
    }
    return {
      key: `station-${index}`,
      title: HYROX_STATION_LABELS[b.station],
      cells: [
        b.reps ? `${b.reps} reps` : volume(b.distanceMeters, b.durationSeconds),
        b.loadKg ? `${b.loadKg} kg` : '–',
      ],
    };
  });
  if (content.rounds > 1) {
    rows.unshift({
      key: 'rounds',
      title: `${content.rounds} voltas`,
      details: `Repita os ${content.blocks.length} blocos abaixo ${content.rounds} vezes.`,
      cells: ['', ''],
      strong: true,
    });
  }
  return {
    columns: [
      { label: 'Volume', width: '96px' },
      { label: 'Alvo / carga', width: '128px' },
    ],
    mobile: TWO_MOBILE_COLUMNS,
    rows,
  };
}

function externalSpec(
  content: Extract<PlanSession['content'], { modality: 'EXTERNAL_SPORT' }>,
): Spec {
  return {
    columns: [
      { label: 'Duração', width: '88px' },
      { label: 'Esforço', width: '88px' },
    ],
    mobile: TWO_MOBILE_COLUMNS,
    rows: [
      {
        key: 'external',
        title: text(externalSportName(content.sport, content.label)),
        cells: [`${content.plannedMinutes} min`, `~${content.plannedRpe}/10`],
      },
    ],
  };
}

const TABLE_LABEL: Record<PlanSession['content']['modality'], string> = {
  STRENGTH: 'Exercício',
  RUNNING: 'Etapa',
  HYROX: 'Bloco',
  EXTERNAL_SPORT: 'Atividade',
};

function sessionSpec(session: PlanSession): Spec {
  const { content } = session;
  if (content.modality === 'STRENGTH') return strengthSpec(content);
  if (content.modality === 'RUNNING') return runningSpec(content);
  if (content.modality === 'HYROX') return hyroxSpec(content);
  return externalSpec(content);
}

function SessionCard({ session }: { session: PlanSession }) {
  const { content } = session;
  const focus = content.modality === 'STRENGTH' ? `${text(content.focus)}  ·  ` : '';
  return (
    <PlanCard
      title={text(session.title)}
      meta={[
        SESSION_MODALITY_LABELS[content.modality],
        `${session.weeklyFrequency}×/sem`,
        `~${session.estimatedMinutes} min`,
      ]}
      guidance={`${focus}${text(session.purpose)}`}
    >
      <SpecTable spec={sessionSpec(session)} label={TABLE_LABEL[content.modality]} />
    </PlanCard>
  );
}

function DayHeading({ day }: { day: Weekday | null }) {
  return (
    <div className="flex items-center gap-3 pt-2">
      <h3 className="font-mono text-[0.75rem] font-semibold uppercase tracking-[0.14em] text-petroleo">
        {dayName(day)}
      </h3>
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </div>
  );
}

export function TrainingPlan({
  plan,
  training,
  actions,
}: {
  plan: PlanRead;
  training: Training;
  actions?: React.ReactNode;
}) {
  const { structure } = training;
  const groups = weekGroups(training);
  const exercises = structure.sessions.flatMap((s) =>
    s.content.modality === 'STRENGTH' ? s.content.exercises : [],
  );
  const runs = structure.sessions.flatMap((s): Array<{ paceReference?: PaceReference }> => {
    if (s.content.modality === 'RUNNING') return s.content.segments;
    if (s.content.modality === 'HYROX') {
      return s.content.blocks.flatMap((b) => (b.type === 'RUN' ? [b] : []));
    }
    return [];
  });
  const hasStrength = exercises.length > 0;
  const hasRuns = runs.length > 0;
  const hasReferences = runs.some((r) => r.paceReference);
  const loads = Array.from(new Set(exercises.map((e) => e.loadStrategy)));
  const techniques = Array.from(
    new Set(exercises.flatMap((e) => (e.technique ? [e.technique] : []))),
  );
  const explanation = [plan.strategy?.studentMessage, structure.summary]
    .filter((x): x is string => Boolean(x))
    .map(text)
    .join(' ');
  const shown = new Map<string, Weekday | null>();

  const steps = ['Siga os treinos nos dias da semana indicados no protocolo.'];
  if (hasStrength) {
    steps.push('Controle a carga pelo RIR: pare a série com as repetições em reserva indicadas.');
  } else if (hasRuns) {
    steps.push(
      hasReferences
        ? 'Na corrida, quem manda é a zona de frequência cardíaca. Ritmo e velocidade são só referência.'
        : 'Na corrida, siga o alvo de cada etapa (zona ou esforço), sem se prender ao ritmo.',
    );
  }
  steps.push('Dor aguda, tontura ou mal-estar: pare o exercício e avise a equipe.');

  return (
    <div className="flex flex-col gap-12">
      {actions ? <div className="flex flex-col gap-6">{actions}</div> : null}

      <PlanSection id="treino-sobre" title="Sobre o seu protocolo">
        <SummaryCard label="Como o protocolo funciona" body={explanation} steps={steps} />
      </PlanSection>

      <PlanSection id="treino-fases" title="Fases do treino" hint={phasesHint(structure.phases)}>
        <Tiles
          as="ol"
          items={phaseRows(structure.phases)}
          keyOf={({ weeks }) => weeks}
          label="Fases do treino"
          columns="grid-cols-1"
        >
          {({ weeks, name, focus, lightWeek }) => (
            <div className="flex flex-col gap-1.5 sm:grid sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-5">
              <span className="font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-petroleo sm:pt-1">
                {weeks}
              </span>
              <div className="flex flex-col gap-1">
                <span className="text-label font-semibold leading-snug text-grafite">
                  {text(name)}
                </span>
                <span className="text-label leading-relaxed text-musgo">{text(focus)}</span>
                {lightWeek ? (
                  <span className="text-label leading-relaxed text-petroleo">{lightWeek}</span>
                ) : null}
              </div>
            </div>
          )}
        </Tiles>
      </PlanSection>

      <PlanSection
        id="treino-semana"
        title="Sua semana base"
        hint="Estes são os dias de cada treino. Se precisar, você pode trocar ou ajustar durante a semana."
      >
        <Tiles items={groups} keyOf={({ day }) => day ?? 'sem-dia'} label="Dias de treino">
          {({ day, sessions }) => (
            <>
              <span className="font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-petroleo">
                {dayName(day)}
              </span>
              <ul className="flex flex-col gap-2.5">
                {sessions.map((session) => (
                  <li key={session.key} className="flex flex-col gap-0.5">
                    <span className="text-label font-semibold leading-snug text-grafite">
                      {text(session.title)}
                    </span>
                    <span className="font-mono text-[0.6875rem] tabular-nums text-musgo">
                      {SESSION_MODALITY_LABELS[session.content.modality]} · ~
                      {session.estimatedMinutes} min
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Tiles>
      </PlanSection>

      <PlanSection
        id="treino-sessoes"
        title="Seus treinos"
        hint={
          hasStrength && hasRuns
            ? 'Dia a dia, com séries, repetições, descanso e RIR, e as etapas de cada corrida.'
            : hasRuns
              ? 'Dia a dia, com as etapas de cada corrida, volume e alvo de intensidade.'
              : 'Dia a dia, com séries, repetições, descanso e RIR (repetições em reserva).'
        }
      >
        <div className="flex flex-col gap-5">
          {groups.map(({ day, sessions }) => (
            <div key={day ?? 'sem-dia'} className="flex flex-col gap-4">
              <DayHeading day={day} />
              {sessions.map((session) => {
                const first = shown.get(session.key);
                if (first !== undefined) {
                  return (
                    <p key={session.key} className="text-label text-musgo">
                      {text(session.title)}: mesmo treino de {dayName(first).toLowerCase()}.
                    </p>
                  );
                }
                shown.set(session.key, day);
                return <SessionCard key={session.key} session={session} />;
              })}
            </div>
          ))}
        </div>
      </PlanSection>

      {(hasStrength || hasRuns) && (
        <PlanSection id="treino-legenda" title="Legenda">
          <Legend
            items={[
              ...(hasStrength
                ? [
                    {
                      term: 'RIR (repetições em reserva)',
                      text: 'quantas repetições você ainda conseguiria fazer ao terminar a série. RIR 0 é até a falha.',
                    },
                  ]
                : []),
              ...loads.map((load) => ({ term: LOAD_LABELS[load], text: LOAD_GLOSSARY[load] })),
              ...techniques.map((technique) => ({
                term: TECHNIQUE_LABELS[technique],
                text: TECHNIQUE_GLOSSARY[technique],
              })),
              ...(hasRuns
                ? [
                    {
                      term: 'Zona (1 a 5)',
                      text: 'a intensidade da etapa pela frequência cardíaca, da mais leve (1) à mais forte (5). É o alvo do treino.',
                    },
                  ]
                : []),
              ...(hasReferences
                ? [
                    {
                      term: 'Ritmo e esteira',
                      text: 'referência visual em min/km (rua) e km/h (esteira). Se a zona e o ritmo discordarem, siga a zona.',
                    },
                  ]
                : []),
            ]}
          />
        </PlanSection>
      )}
    </div>
  );
}
