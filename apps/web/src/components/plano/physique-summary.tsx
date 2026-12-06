import {
  PHYSIQUE_MUSCLE_LABELS,
  POSTURE_REGION_LABELS,
  type PhysiqueMuscleStatus,
  type PlanPhysique,
} from '@movivo/shared';
import {
  ChevronsUp,
  Equal,
  EyeOff,
  ScanEye,
  Sprout,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';

import { brDate, text } from '@/lib/plan-format';
import { cn } from '@/lib/utils';

import { MONO_LABEL, PlanSection, Tiles } from './plan-ui';

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

const STATUS: Record<
  PhysiqueMuscleStatus,
  { label: string; plural: string; icon: LucideIcon; className: string }
> = {
  STRENGTH: {
    label: 'Ponto forte',
    plural: 'Pontos fortes',
    icon: ChevronsUp,
    className: 'bg-verde-pulso/20 text-petroleo',
  },
  BALANCED: {
    label: 'Equilibrado',
    plural: 'Equilibrados',
    icon: Equal,
    className: 'bg-nevoa text-grafite',
  },
  TO_DEVELOP: {
    label: 'A desenvolver',
    plural: 'A desenvolver',
    icon: Sprout,
    className: 'border border-petroleo/25 text-petroleo',
  },
  NOT_ASSESSABLE: {
    label: 'Não avaliável',
    plural: 'Não avaliáveis',
    icon: EyeOff,
    className: 'border border-dashed border-border text-musgo',
  },
};

const ORDER: readonly PhysiqueMuscleStatus[] = [
  'STRENGTH',
  'BALANCED',
  'TO_DEVELOP',
  'NOT_ASSESSABLE',
];

function fatRange(range: NonNullable<PlanPhysique['bodyFatRange']>): string {
  return `${decimal.format(range.min)}–${decimal.format(range.max)}`;
}

function StatusTag({ status }: { status: PhysiqueMuscleStatus }) {
  const style = STATUS[status];
  const Icon = style.icon;
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[0.75rem] font-medium',
        style.className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {style.label}
    </span>
  );
}

interface Stat {
  key: string;
  label: string;
  value: string;
  unit?: string;
  caption: string;
}

export function PhysiqueSummary({ physique }: { physique: PlanPhysique }) {
  const groups = [...physique.muscleGroups].sort(
    (a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status),
  );
  const count = (status: PhysiqueMuscleStatus) =>
    groups.filter((group) => group.status === status).length;
  const range = physique.bodyFatRange;
  const before = physique.previous?.bodyFatRange ?? null;

  const stats: Stat[] = [
    {
      key: 'fat',
      label: 'Gordura corporal',
      value: range ? fatRange(range) : '–',
      unit: range ? '%' : undefined,
      caption:
        range && before && physique.previous
          ? `Antes: ${fatRange(before)}% em ${brDate(physique.previous.assessedOn)}`
          : range
            ? 'Faixa estimada pelas fotos'
            : 'As fotos não permitiram estimar',
    },
    ...(groups.length > 0
      ? (['STRENGTH', 'BALANCED', 'TO_DEVELOP'] as const).map((status) => ({
          key: status,
          label: STATUS[status].plural,
          value: String(count(status)),
          caption: count(status) === 1 ? 'grupo muscular' : 'grupos musculares',
        }))
      : []),
  ];

  const highlights = [
    physique.strengths.length > 0 ? 'strengths' : null,
    physique.symmetry ? 'symmetry' : null,
  ].filter(Boolean);

  return (
    <PlanSection
      id="avaliacao-fisica"
      title="Sua avaliação física"
      hint={`Leitura das fotos da avaliação de ${brDate(physique.assessedOn)}, por visão computacional. Ninguém da equipe vê as suas fotos.`}
    >
      <Tiles items={stats} keyOf={(stat) => stat.key} label="Resumo da avaliação física">
        {(stat) => (
          <>
            <span className={MONO_LABEL}>{stat.label}</span>
            <span className="text-[1.625rem] font-semibold leading-none tracking-[-0.02em] text-grafite tabular-nums">
              {stat.value}
              {stat.unit ? (
                <span className="ml-0.5 text-body font-medium text-musgo">{stat.unit}</span>
              ) : null}
            </span>
            <span className="mt-auto pt-1 text-label leading-snug text-musgo">{stat.caption}</span>
          </>
        )}
      </Tiles>

      {groups.length > 0 ? (
        <ul
          aria-label="Grupos musculares"
          className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl border border-border"
        >
          {groups.map((group) => (
            <li
              key={group.region}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 px-5 py-3.5 sm:grid-cols-[11rem_minmax(0,1fr)_auto] sm:px-6"
            >
              <span className="text-body font-semibold text-grafite">
                {PHYSIQUE_MUSCLE_LABELS[group.region]}
              </span>
              <span className="col-span-2 row-start-2 text-label leading-relaxed text-musgo sm:col-span-1 sm:row-start-auto">
                {text(group.note)}
              </span>
              <span className="col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto">
                <StatusTag status={group.status} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {highlights.length > 0 ? (
        <div
          className={cn(
            'grid gap-px overflow-hidden rounded-2xl border border-border bg-border',
            highlights.length === 2 && 'md:grid-cols-2',
          )}
        >
          {physique.strengths.length > 0 ? (
            <div className="flex flex-col gap-3 bg-white p-5 sm:p-6">
              <p className={MONO_LABEL}>O que se destaca</p>
              <ul className="flex flex-col gap-2">
                {physique.strengths.map((strength) => (
                  <li key={strength} className="flex gap-2.5 text-label leading-relaxed">
                    <ChevronsUp
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-verde-pulso"
                    />
                    <span className="text-grafite">{text(strength)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {physique.symmetry ? (
            <div className="flex flex-col gap-3 bg-white p-5 sm:p-6">
              <p className={MONO_LABEL}>Simetria</p>
              <p className="text-label leading-relaxed text-grafite">{text(physique.symmetry)}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {physique.notablePosture.length > 0 ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-coral/50 bg-coral/[0.06] p-5 sm:p-6">
          <p className="flex items-center gap-2 text-body font-semibold text-grafite">
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-coral" />
            {physique.notablePosture.length === 1
              ? 'Um ponto de atenção na postura'
              : 'Pontos de atenção na postura'}
          </p>
          <ul className="flex flex-col gap-1.5 text-label leading-relaxed text-grafite">
            {physique.notablePosture.map((item) => (
              <li key={item.region}>
                <span className="font-semibold">{POSTURE_REGION_LABELS[item.region]}:</span>{' '}
                {text(item.finding)}
              </li>
            ))}
          </ul>
          <p className="text-label leading-relaxed text-musgo">
            É uma percepção pelas fotos, não um diagnóstico. Recomendamos que você procure uma
            avaliação profissional presencial para entender melhor o seu caso.
          </p>
        </div>
      ) : null}

      <p className="flex gap-2 text-label leading-relaxed text-musgo">
        <ScanEye aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          É uma estimativa por foto, com margem de erro: adipômetro e bioimpedância medem com mais
          precisão. Ela orienta o foco do seu plano e não é laudo nem avaliação clínica.
        </span>
      </p>
    </PlanSection>
  );
}
