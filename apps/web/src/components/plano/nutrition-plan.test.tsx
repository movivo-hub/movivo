import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { NutritionStructure } from '@/lib/plan-format';

import { NutritionPlan } from './nutrition-plan';

const DAY = {
  energyKcal: { min: 2300, max: 2450 },
  proteinG: 170,
  carbsG: 250,
  fatG: 70,
  fiberG: 35,
  waterMl: 3000,
};

const BREAKFAST: NutritionStructure['meals'][number] = {
  slot: 'BREAKFAST',
  energyShare: 1,
  proteinG: 40,
  guidance: 'Comece com proteína.',
  examples: ['Ovos com pão'],
};

const BASE: NutritionStructure = {
  strategy: 'RECOMPOSITION',
  summary: 'Proteína distribuída ao longo do dia.',
  trainingDay: DAY,
  restDay: { ...DAY, energyKcal: { min: 2100, max: 2100 } },
  meals: [BREAKFAST],
  guidelines: [],
  supplements: [],
};

const ITEM = {
  foodId: 'ovo',
  name: 'Ovo cozido',
  grams: 100,
  energyKcal: 146,
  proteinG: 13,
  carbsG: 1,
  fatG: 10,
  swaps: [],
};

const FULL: NutritionStructure = {
  ...BASE,
  strategy: 'SURPLUS',
  restDay: { ...BASE.restDay, waterMl: 2500 },
  estimatedDailyCostBrl: 32.5,
  meals: [
    {
      ...BREAKFAST,
      options: [
        {
          title: 'Ovos',
          estimatedCostBrl: 4,
          totals: { energyKcal: 146, proteinG: 13, carbsG: 1, fatG: 10, fiberG: 0 },
          items: [ITEM],
        },
      ],
    },
  ],
  freeMeals: {
    perWeek: 2,
    guidance: 'Aproveite sem culpa.',
    options: ['Pizza', 'Hambúrguer', 'Sushi'].map((title) => ({
      title,
      description: `${title} com amigos`,
      energyKcal: 900,
      fitTip: 'Comece pela salada.',
    })),
  },
  guidelines: ['Beba água ao longo do dia.', 'Mastigue devagar.'],
  supplements: [{ name: 'Creatina', guidance: '3 a 5 g por dia.' }],
};

it('diz o que muda no cardápio nos dias sem treino, quando o plano traz', () => {
  const { rerender } = render(<NutritionPlan structure={FULL} startsOn="2026-11-05" />);
  expect(screen.queryByText('Dias sem treino')).not.toBeInTheDocument();
  rerender(
    <NutritionPlan
      structure={{ ...FULL, restDayNote: 'Nos dias sem treino, pule o pré-treino.' }}
      startsOn="2026-11-05"
    />,
  );
  expect(screen.getByText('Dias sem treino')).toBeInTheDocument();
  expect(screen.getByText('Nos dias sem treino, pule o pré-treino.')).toBeInTheDocument();
});

function value(label: string) {
  return screen.getByText(`${label}:`).nextElementSibling;
}

describe('NutritionPlan', () => {
  it('plano sem cardápio mostra as refeições de exemplo e esconde o que não existe', () => {
    render(
      <NutritionPlan
        structure={{ ...BASE, strategy: 'CUSTOM' as NutritionStructure['strategy'] }}
        startsOn="2026-11-04"
      />,
    );

    expect(value('Estratégia')).toHaveTextContent('CUSTOM');
    expect(value('Água por dia')).toHaveTextContent('3 L');
    expect(value('Custo estimado')).toHaveTextContent('não estimado');
    expect(value('Início do plano')).toHaveTextContent('04/11/2026');
    expect(screen.getByRole('heading', { name: 'Suas refeições' })).toBeVisible();
    expect(screen.getByText('Mantenha a proteína distribuída ao longo do dia.')).toBeVisible();
    expect(screen.getByText('Como distribuir o seu dia.')).toBeVisible();
    expect(screen.queryByText(/ideias|obrigaç|média da semana/)).not.toBeInTheDocument();
    expect(screen.getAllByText('2.100')).toHaveLength(2);
    expect(screen.queryByRole('heading', { name: /Refeições livres/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Orientações' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Suplementos' })).not.toBeInTheDocument();
  });

  it('plano com cardápio mostra custo, refeições livres, orientações e suplementos', () => {
    render(
      <NutritionPlan structure={FULL} startsOn="2026-11-04" actions={<a href="/pdf">PDF</a>} />,
    );

    expect(value('Estratégia')).toHaveTextContent('Superávit moderado de calorias');
    expect(value('Água por dia')).toHaveTextContent('2,5 L a 3 L');
    expect(value('Custo estimado')).toHaveTextContent(/R\$\s?32,50 por dia/);
    expect(screen.getByRole('link', { name: 'PDF' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Seu cardápio' })).toBeVisible();
    expect(screen.getByText(/Escolha uma opção \(A, B ou C\)/)).toBeVisible();

    const free = screen
      .getByRole('heading', { name: 'Refeições livres · 2x por semana' })
      .closest('section') as HTMLElement;
    expect(within(free).getAllByRole('listitem')).toHaveLength(3);
    expect(within(free).getByText('Pizza com amigos')).toBeVisible();
    expect(within(free).getAllByText('~900 kcal')).toHaveLength(3);

    const guidelines = screen
      .getByRole('heading', { name: 'Orientações' })
      .closest('section') as HTMLElement;
    expect(within(guidelines).getByText('02')).toBeVisible();
    expect(within(guidelines).getByText('Mastigue devagar.')).toBeVisible();

    const supplements = screen
      .getByRole('heading', { name: 'Suplementos' })
      .closest('section') as HTMLElement;
    expect(within(supplements).getByText('Creatina').nextElementSibling).toHaveTextContent(
      '3 a 5 g por dia.',
    );
  });

  it('metas sem macros não dividem por zero', () => {
    const empty = { ...DAY, proteinG: 0, carbsG: 0, fatG: 0 };
    render(
      <NutritionPlan
        structure={{ ...BASE, trainingDay: empty, restDay: empty }}
        startsOn="2026-11-04"
      />,
    );
    expect(screen.getByRole('meter', { name: 'Proteína em Dia de treino' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
  });
});
