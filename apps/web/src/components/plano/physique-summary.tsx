import {
  PHYSIQUE_MUSCLE_LABELS,
  POSTURE_REGION_LABELS,
  physiqueMuscleRegionSchema,
  postureRegionSchema,
  type PhotoAngle,
  type PhotoAssessmentPostureDegree,
  type PhysiqueMuscleStatus,
  type PlanPhysique,
} from '@movivo/shared';
import {
  ChevronsUp,
  Equal,
  EyeOff,
  Info,
  Minus,
  ScanEye,
  Sprout,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import type * as React from 'react';

import { brDate, text } from '@/lib/plan-format';
import { cn } from '@/lib/utils';

import { HAIRLINE_GRID, InfoGrid, MONO_LABEL, PlanSection, Tiles } from './plan-ui';

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

interface TagStyle {
  label: string;
  icon: LucideIcon;
  className: string;
}

const MUSCLE_STATUS: Record<PhysiqueMuscleStatus, TagStyle & { plural: string }> = {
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

const POSTURE_DEGREE: Record<PhotoAssessmentPostureDegree, TagStyle> = {
  NONE_VISIBLE: {
    label: 'Sem alteração visível',
    icon: Minus,
    className: 'bg-nevoa text-grafite',
  },
  MILD: {
    label: 'Leve',
    icon: Info,
    className: 'border border-petroleo/25 text-petroleo',
  },
  NOTABLE: {
    label: 'Marcante',
    icon: TriangleAlert,
    className: 'border border-coral font-semibold text-grafite',
  },
};

const NO_READING: TagStyle = {
  label: 'Sem leitura',
  icon: Minus,
  className: 'border border-dashed border-border text-musgo',
};

const CONFIDENCE_LABEL: Record<PlanPhysique['confidence'], string> = {
  LOW: 'Baixa',
  MEDIUM: 'Média',
};

const ANGLE_LABEL: Record<PhotoAngle, string> = {
  FRONT: 'frente',
  RIGHT: 'lado direito',
  BACK: 'costas',
  LEFT: 'lado esquerdo',
};

type FatRange = NonNullable<PlanPhysique['bodyFatRange']>;

const midpoint = (range: FatRange) => (range.min + range.max) / 2;

function percentRange(range: FatRange): string {
  return `${decimal.format(range.min)}% a ${decimal.format(range.max)}%`;
}

function points(value: number): string {
  return `${decimal.format(value)} ${Math.abs(value) >= 2 ? 'pontos percentuais' : 'ponto percentual'}`;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function fatVariation(now: FatRange, before: FatRange, on: string): string {
  const delta = Math.round((midpoint(now) - midpoint(before)) * 10) / 10;
  const previous = `${percentRange(before)} em ${brDate(on)}`;
  if (delta === 0) return `Mesmo ponto médio da avaliação anterior (${previous}).`;
  const direction = delta < 0 ? 'abaixo' : 'acima';
  const sentence = `Ponto médio ${points(Math.abs(delta))} ${direction} da avaliação anterior (${previous}).`;
  const overlap = now.min <= before.max && before.min <= now.max;
  return overlap
    ? `${sentence} As faixas se sobrepõem: a variação fica dentro da margem de erro.`
    : sentence;
}

function Tag({ style }: { style: TagStyle }) {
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

function Subsection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-body font-semibold text-grafite">{title}</h3>
        {hint ? <p className="text-label leading-relaxed text-musgo">{hint}</p> : null}
      </div>
      {children}
    </div>
  );
}

function TextList({
  items,
  empty,
  icon: Icon,
  iconClassName,
}: {
  items: readonly string[];
  empty: string;
  icon: LucideIcon;
  iconClassName: string;
}) {
  if (items.length === 0) return <p className="text-label leading-relaxed text-musgo">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((item) => (
        <li key={item} className="flex gap-2.5 text-label leading-relaxed">
          <Icon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', iconClassName)} />
          <span className="text-grafite">{text(item)}</span>
        </li>
      ))}
    </ul>
  );
}

interface Stat {
  key: string;
  label: string;
  value: string;
  unit?: string;
  caption: string;
}

function stats(physique: PlanPhysique, count: (status: PhysiqueMuscleStatus) => number): Stat[] {
  const range = physique.bodyFatRange;
  const fat: Stat = {
    key: 'fat',
    label: 'Gordura corporal',
    value: range ? `${decimal.format(range.min)}–${decimal.format(range.max)}` : '–',
    unit: range ? '%' : undefined,
    caption: range
      ? `Estimada pelas fotos, ponto médio de ${decimal.format(midpoint(range))}%`
      : 'As fotos não permitiram estimar',
  };
  if (physique.muscleGroups.length === 0) return [fat];
  return [
    fat,
    ...(['STRENGTH', 'BALANCED', 'TO_DEVELOP'] as const).map((status) => ({
      key: status,
      label: MUSCLE_STATUS[status].plural,
      value: String(count(status)),
      caption: count(status) === 1 ? 'grupo muscular' : 'grupos musculares',
    })),
  ];
}

function MuscleGroups({ physique }: { physique: PlanPhysique }) {
  const byRegion = new Map(physique.muscleGroups.map((group) => [group.region, group]));
  const count = (status: PhysiqueMuscleStatus) =>
    physique.muscleGroups.filter((group) => group.status === status).length;
  const summary = [
    plural(count('STRENGTH'), 'ponto forte', 'pontos fortes'),
    plural(count('BALANCED'), 'equilibrado', 'equilibrados'),
    `${count('TO_DEVELOP')} a desenvolver`,
    plural(count('NOT_ASSESSABLE'), 'não avaliável', 'não avaliáveis'),
  ].join(', ');
  return (
    <Subsection title="Grupos musculares" hint={`${summary}.`}>
      <ul
        aria-label="Grupos musculares"
        className={cn(HAIRLINE_GRID, 'grid-cols-1 sm:grid-cols-3')}
      >
        {physiqueMuscleRegionSchema.options.map((region) => {
          const group = byRegion.get(region);
          return (
            <li key={region} className="flex min-w-0 flex-col gap-2 bg-white p-4 sm:p-5">
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 pt-px text-body font-semibold text-grafite">
                  {PHYSIQUE_MUSCLE_LABELS[region]}
                </span>
                <Tag style={group ? MUSCLE_STATUS[group.status] : NO_READING} />
              </div>
              <p className="text-label leading-relaxed text-musgo">
                {group ? text(group.note) : 'A leitura não trouxe este grupo.'}
              </p>
            </li>
          );
        })}
      </ul>
    </Subsection>
  );
}

function Posture({ physique }: { physique: PlanPhysique }) {
  const byRegion = new Map(physique.posture.map((item) => [item.region, item]));
  const notable = physique.posture.filter((item) => item.degree === 'NOTABLE');
  return (
    <Subsection
      title="Avaliação postural"
      hint={
        notable.length === 0
          ? 'Nenhum segmento com alteração marcante.'
          : `${plural(notable.length, 'segmento', 'segmentos')} com alteração marcante.`
      }
    >
      <ul
        aria-label="Avaliação postural"
        className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl border border-border"
      >
        {postureRegionSchema.options.map((region) => {
          const item = byRegion.get(region);
          return (
            <li
              key={region}
              className={cn(
                'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 border-l-4 py-3.5 pl-4 pr-5 sm:grid-cols-[11rem_minmax(0,1fr)_auto] sm:pl-5 sm:pr-6',
                item?.degree === 'NOTABLE' ? 'border-l-coral' : 'border-l-transparent',
              )}
            >
              <span className="text-body font-semibold text-grafite">
                {POSTURE_REGION_LABELS[region]}
              </span>
              <span className="col-span-2 row-start-2 flex flex-col gap-0.5 text-label leading-relaxed sm:col-span-1 sm:row-start-auto">
                {item ? (
                  <>
                    <span className="text-grafite">{text(item.finding)}</span>
                    {item.seenIn.length > 0 ? (
                      <span className="text-musgo">
                        Visto na foto de {item.seenIn.map((angle) => ANGLE_LABEL[angle]).join(', ')}
                        .
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="text-musgo">A leitura não trouxe este segmento.</span>
                )}
              </span>
              <span className="col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto">
                <Tag style={item ? POSTURE_DEGREE[item.degree] : NO_READING} />
              </span>
            </li>
          );
        })}
      </ul>
      {notable.length > 0 ? (
        <div className="flex gap-2.5 rounded-2xl border border-coral/50 bg-coral/[0.06] p-5 sm:p-6">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-coral" />
          <p className="text-label leading-relaxed text-grafite">
            É uma percepção pelas fotos, não um diagnóstico. O seu treino já considera isso, e
            recomendamos que você procure uma avaliação profissional presencial para entender melhor
            o seu caso.
          </p>
        </div>
      ) : null}
    </Subsection>
  );
}

function Highlights({ physique }: { physique: PlanPhysique }) {
  return (
    <Subsection title="Simetria e destaques">
      <div className={cn(HAIRLINE_GRID, 'grid-cols-1 md:grid-cols-2')}>
        <div className="flex flex-col gap-3 bg-white p-5 sm:p-6">
          <p className={MONO_LABEL}>O que se destaca</p>
          <TextList
            items={physique.strengths}
            empty="Nenhum destaque na leitura."
            icon={ChevronsUp}
            iconClassName="text-verde-pulso"
          />
        </div>
        <div className="flex flex-col gap-3 bg-white p-5 sm:p-6">
          <p className={MONO_LABEL}>Simetria</p>
          <p className="text-label leading-relaxed text-grafite">
            {physique.symmetry
              ? text(physique.symmetry)
              : 'As fotos não permitiram comparar os lados.'}
          </p>
        </div>
      </div>
    </Subsection>
  );
}

export function PhysiqueSummary({ physique }: { physique: PlanPhysique }) {
  const count = (status: PhysiqueMuscleStatus) =>
    physique.muscleGroups.filter((group) => group.status === status).length;
  const range = physique.bodyFatRange;
  const before = physique.previous?.bodyFatRange ?? null;
  const complete = physique.muscleGroups.length > 0 || physique.posture.length > 0;
  const margin = range ? (range.max - range.min) / 2 : null;

  return (
    <PlanSection
      id="avaliacao-fisica"
      title="Sua avaliação física"
      hint={`Leitura das fotos da avaliação de ${brDate(physique.assessedOn)}, por visão computacional. Ninguém da equipe vê as suas fotos.`}
    >
      <InfoGrid
        items={[
          { label: 'Data da avaliação', value: brDate(physique.assessedOn), mono: true },
          { label: 'Fotos lidas', value: String(physique.photoCount), mono: true },
          { label: 'Confiança da leitura', value: CONFIDENCE_LABEL[physique.confidence] },
          {
            label: 'Margem de erro',
            value: margin === null ? 'não estimada' : `± ${points(margin)}`,
          },
        ]}
      />

      <Tiles
        items={stats(physique, count)}
        keyOf={(stat) => stat.key}
        label="Resumo da avaliação física"
      >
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

      {range && before && physique.previous ? (
        <div className="flex flex-col gap-1.5 rounded-2xl border border-border p-5 sm:p-6">
          <p className={MONO_LABEL}>Comparação com a avaliação anterior</p>
          <p className="text-label leading-relaxed text-grafite">
            {fatVariation(range, before, physique.previous.assessedOn)}
          </p>
          {physique.comparisonSummary ? (
            <p className="text-label leading-relaxed text-musgo">
              {text(physique.comparisonSummary)}
            </p>
          ) : null}
        </div>
      ) : null}

      {complete ? (
        <>
          <MuscleGroups physique={physique} />
          <Posture physique={physique} />
          <Highlights physique={physique} />
        </>
      ) : (
        <p className="rounded-2xl border border-dashed border-border p-5 text-label leading-relaxed text-musgo">
          Esta avaliação foi feita antes da leitura física completa: mostra só a gordura corporal.
          Grupos musculares e postura entram a partir da sua próxima reavaliação.
        </p>
      )}

      {physique.limitations.length > 0 ? (
        <Subsection title="Limitações da leitura">
          <TextList items={physique.limitations} empty="" icon={Info} iconClassName="text-musgo" />
        </Subsection>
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
