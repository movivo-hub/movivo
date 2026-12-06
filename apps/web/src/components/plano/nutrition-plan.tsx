import type * as React from 'react';
import type { DailyTargets } from '@movivo/shared';

import { brl } from '@/lib/meal-menu';
import {
  brDate,
  ENERGY_LABELS,
  kcal,
  liters,
  text,
  type NutritionStructure,
} from '@/lib/plan-format';
import { cn } from '@/lib/utils';

import { MealMenu } from './meal-menu';
import { Eyebrow, InfoGrid, PlanSection, SummaryCard, Tiles } from './plan-ui';

const MACROS = [
  { key: 'proteinG', label: 'Proteína', kcalPerG: 4, bar: 'bg-petroleo' },
  { key: 'carbsG', label: 'Carboidrato', kcalPerG: 4, bar: 'bg-verde-pulso' },
  { key: 'fatG', label: 'Gordura', kcalPerG: 9, bar: 'bg-coral' },
] as const;

const energyRange = (d: Pick<DailyTargets, 'energyKcal'>) =>
  d.energyKcal.min === d.energyKcal.max
    ? kcal(d.energyKcal.max)
    : `${kcal(d.energyKcal.min)}–${kcal(d.energyKcal.max)}`;

function Track({
  share,
  className,
  label,
  size = 'sm',
}: {
  share: number;
  className: string;
  label: string;
  size?: 'sm' | 'lg';
}) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      className={cn(
        'w-full overflow-hidden rounded-full bg-[#E8EEE6]',
        size === 'lg' ? 'h-3' : 'h-1.5',
      )}
    >
      <div
        className={cn('h-full rounded-full', className)}
        style={{ width: `${Math.max(share * 100, 3)}%` }}
      />
    </div>
  );
}

function TargetCard({ label, targets }: { label: string; targets: DailyTargets }) {
  const total = MACROS.reduce((sum, m) => sum + targets[m.key] * m.kcalPerG, 0);
  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-nevoa p-5 sm:p-6">
      <div className="flex flex-col gap-1.5">
        <Eyebrow className="text-musgo">{label}</Eyebrow>
        <p className="font-mono text-[1.75rem] font-bold leading-none tabular-nums text-petroleo">
          <span>{energyRange(targets)}</span>
          <span className="ml-2 text-label font-normal text-musgo">kcal</span>
        </p>
      </div>
      <dl className="flex flex-col gap-3">
        {MACROS.map((macro) => {
          const share = total ? (targets[macro.key] * macro.kcalPerG) / total : 0;
          return (
            <div
              key={macro.key}
              className="grid grid-cols-[6rem_minmax(0,1fr)_5.75rem] items-center gap-3"
            >
              <dt className="text-label text-grafite">{macro.label}</dt>
              <Track share={share} className={macro.bar} label={`${macro.label} em ${label}`} />
              <dd className="text-right font-mono text-[0.8125rem] tabular-nums">
                <span className="font-bold text-grafite">{targets[macro.key]} g</span>{' '}
                <span className="text-musgo">{Math.round(share * 100)}%</span>
              </dd>
            </div>
          );
        })}
      </dl>
      <div className="mt-auto flex justify-between border-t border-[#D5DED2] pt-3 text-label">
        <p>
          <span className="text-musgo">Fibras</span>{' '}
          <strong className="font-mono tabular-nums">{targets.fiberG} g</strong>
        </p>
        <p>
          <span className="text-musgo">Água</span>{' '}
          <strong className="font-mono tabular-nums">{liters(targets.waterMl)}</strong>
        </p>
      </div>
    </div>
  );
}

export function NutritionPlan({
  structure: s,
  startsOn,
  actions,
}: {
  structure: NutritionStructure;
  startsOn: string;
  actions?: React.ReactNode;
}) {
  const hasMenu = s.meals.some((meal) => (meal.options?.length ?? 0) > 0);
  const daily = s.estimatedDailyCostBrl;
  const waterMin = Math.min(s.trainingDay.waterMl, s.restDay.waterMl);
  const waterMax = Math.max(s.trainingDay.waterMl, s.restDay.waterMl);
  const maxKcal = Math.max(s.trainingDay.energyKcal.max, s.restDay.energyKcal.max, 1);

  return (
    <div className="flex flex-col gap-12">
      <PlanSection id="dieta-informacoes" title="Informações do plano alimentar">
        <InfoGrid
          items={[
            { label: 'Estratégia', value: ENERGY_LABELS[s.strategy] ?? s.strategy },
            { label: 'Refeições por dia', value: String(s.meals.length), mono: true },
            { label: 'Proteína por dia', value: `${s.trainingDay.proteinG} g`, mono: true },
            {
              label: 'Água por dia',
              value:
                waterMin === waterMax
                  ? liters(waterMax)
                  : `${liters(waterMin)} a ${liters(waterMax)}`,
              mono: true,
            },
            {
              label: 'Custo estimado',
              value: daily ? `${brl(daily)} por dia` : 'não estimado',
              mono: Boolean(daily),
            },
            { label: 'Início do plano', value: brDate(startsOn), mono: true },
          ]}
        />
        {actions}
      </PlanSection>

      <PlanSection
        id="dieta-caloria"
        title="Caloria do dia"
        hint="Quantas calorias cada tipo de dia pede."
      >
        <dl className="flex flex-col gap-4">
          {[
            { label: 'Dia de treino', targets: s.trainingDay, bar: 'bg-petroleo' },
            { label: 'Dia de descanso', targets: s.restDay, bar: 'bg-verde-pulso' },
          ].map((row) => (
            <div
              key={row.label}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 sm:grid-cols-[10rem_minmax(0,1fr)_8rem]"
            >
              <dt className="text-body font-semibold text-grafite">{row.label}</dt>
              <dd className="text-right font-mono tabular-nums sm:order-last">
                <strong className="text-grafite">{energyRange(row.targets)}</strong>{' '}
                <span className="text-label text-musgo">kcal</span>
              </dd>
              <dd className="col-span-2 sm:col-span-1">
                <Track
                  size="lg"
                  share={row.targets.energyKcal.max / maxKcal}
                  className={row.bar}
                  label={`Calorias do ${row.label.toLowerCase()}`}
                />
              </dd>
            </div>
          ))}
        </dl>
      </PlanSection>

      <PlanSection id="dieta-sobre" title="Sobre o seu plano alimentar">
        <SummaryCard
          label="Como o plano funciona"
          body={text(s.summary)}
          steps={
            hasMenu
              ? [
                  'Escolha uma opção (A, B ou C) em cada refeição.',
                  'Use as trocas equivalentes para variar sem mudar o resultado.',
                  'As metas valem pela média da semana, não por um dia perfeito.',
                ]
              : [
                  'Use os exemplos como ideias, não como obrigação.',
                  'Mantenha a proteína distribuída ao longo do dia.',
                  'As metas valem pela média da semana, não por um dia perfeito.',
                ]
          }
        />
      </PlanSection>

      <PlanSection
        id="dieta-metas"
        title="Metas do dia"
        hint="Metas de referência, não números para perseguir à risca. Cada barra mostra a parte das calorias que vem de cada macronutriente."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <TargetCard label="Dia de treino" targets={s.trainingDay} />
          <TargetCard label="Dia de descanso" targets={s.restDay} />
        </div>
      </PlanSection>

      <PlanSection
        id="dieta-cardapio"
        title={hasMenu ? 'Seu cardápio' : 'Suas refeições'}
        hint={
          hasMenu
            ? 'Uma tabela por refeição. Escolha uma opção e, se quiser variar, use a troca indicada embaixo do alimento.'
            : 'Como distribuir o seu dia. Os exemplos são ideias, não obrigações.'
        }
      >
        <div className="flex flex-col gap-5">
          {s.meals.map((meal) => (
            <MealMenu key={meal.slot} meal={meal} />
          ))}
        </div>
      </PlanSection>

      {s.freeMeals ? (
        <PlanSection
          id="dieta-livres"
          title={`Refeições livres · ${s.freeMeals.perWeek}x por semana`}
          hint={text(s.freeMeals.guidance)}
        >
          <Tiles items={s.freeMeals.options} keyOf={(option) => option.title}>
            {(option) => (
              <>
                <p className="text-body font-semibold leading-snug text-grafite">
                  {text(option.title)}
                </p>
                <p className="text-label leading-relaxed text-grafite">
                  {text(option.description)}
                </p>
                <p className="font-mono text-[0.8125rem] tabular-nums text-petroleo">
                  ~{kcal(option.energyKcal)} kcal
                </p>
                <p className="mt-auto pt-2 text-label leading-relaxed text-musgo">
                  {text(option.fitTip)}
                </p>
              </>
            )}
          </Tiles>
        </PlanSection>
      ) : null}

      {s.guidelines.length > 0 ? (
        <PlanSection id="dieta-orientacoes" title="Orientações">
          <ol className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl border border-border">
            {s.guidelines.map((guideline, index) => (
              <li
                key={guideline}
                className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3 px-5 py-4 sm:px-6"
              >
                <span className="pt-0.5 font-mono text-[0.8125rem] font-semibold tabular-nums text-petroleo">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="text-body leading-relaxed text-grafite">{text(guideline)}</span>
              </li>
            ))}
          </ol>
        </PlanSection>
      ) : null}

      {s.supplements.length > 0 ? (
        <PlanSection
          id="dieta-suplementos"
          title="Suplementos"
          hint="Apenas dentro do que a metodologia de nutrição permite."
        >
          <dl className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl border border-border">
            {s.supplements.map((supplement) => (
              <div
                key={supplement.name}
                className="grid gap-1 px-5 py-4 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-4 sm:px-6"
              >
                <dt className="text-body font-semibold text-grafite">{text(supplement.name)}</dt>
                <dd className="text-label leading-relaxed text-musgo">
                  {text(supplement.guidance)}
                </dd>
              </div>
            ))}
          </dl>
        </PlanSection>
      ) : null}

      <p className="text-label leading-relaxed text-musgo">
        Quantidades de alimentos prontos para comer, conforme a Tabela Brasileira de Composição de
        Alimentos (TACO): unidades para o que se conta, ml para líquidos e gramas para o resto. O
        custo é uma estimativa com preços médios de supermercado e varia por região e época.
      </p>
    </div>
  );
}
