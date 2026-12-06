import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PlannedMeal } from '@movivo/shared';

import { MealMenu } from './meal-menu';

const meal: PlannedMeal = {
  slot: 'BREAKFAST',
  energyShare: 0.25,
  proteinG: 35,
  guidance: 'Combine proteína e fruta.',
  examples: ['Ovos e pão'],
  options: [
    {
      title: 'Ovos, pão e banana',
      estimatedCostBrl: 5.5,
      totals: { energyKcal: 654, proteinG: 33, carbsG: 80, fatG: 22, fiberG: 6 },
      items: [
        {
          foodId: 'ovo',
          name: 'Ovo, cozido',
          grams: 150,
          unit: { singular: 'ovo', plural: 'ovos', grams: 50 },
          units: 3,
          energyKcal: 219,
          proteinG: 20,
          carbsG: 1,
          fatG: 14,
          swaps: [{ foodId: 'frango', name: 'Frango, grelhado', grams: 140, energyKcal: 222 }],
        },
        {
          foodId: 'banana',
          name: 'Banana',
          grams: 100,
          energyKcal: 98,
          proteinG: 1,
          carbsG: 26,
          fatG: 0,
          swaps: [],
        },
      ],
    },
  ],
};

describe('MealMenu', () => {
  it('mostra a opção com a quantidade de cada alimento, as trocas e o custo', () => {
    render(<MealMenu meal={meal} />);
    expect(screen.getByRole('heading', { name: 'Café da manhã' })).toBeVisible();
    expect(screen.getByText(/Ovos, pão e banana/)).toBeVisible();
    expect(screen.getByText(/654 kcal · 33 g prot\./)).toHaveTextContent('R$');
    expect(screen.getByText('3 ovos')).toBeVisible();
    expect(screen.getByText('100 g')).toBeVisible();
    expect(screen.getByText(/Troque por: 140 g de Frango grelhado/)).toBeVisible();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('com mais de uma opção, troca a opção exibida pelo seletor', async () => {
    const user = userEvent.setup();
    const [first] = meal.options ?? [];
    if (!first) throw new Error('fixture sem opção');
    const second = {
      ...first,
      title: 'Iogurte com aveia',
      items: first.items.slice(1).map((item) => ({
        ...item,
        foodId: 'iogurte',
        name: 'Iogurte natural',
      })),
    };
    render(<MealMenu meal={{ ...meal, options: [first, second] }} />);
    expect(screen.getByRole('tab', { name: 'Opção A' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('tab', { name: 'Opção B' }));
    expect(screen.getByText(/Iogurte com aveia/)).toBeVisible();
    expect(screen.getByText('Iogurte natural')).toBeVisible();
    expect(screen.queryByText('3 ovos')).not.toBeInTheDocument();
  });

  it('a partir da quarta opção numera em vez de usar letra', async () => {
    const user = userEvent.setup();
    const [first] = meal.options ?? [];
    if (!first) throw new Error('fixture sem opção');
    const options = ['A', 'B', 'C', 'D'].map((title) => ({ ...first, title: `Opção ${title}` }));
    render(<MealMenu meal={{ ...meal, options }} />);
    await user.click(screen.getByRole('tab', { name: 'Opção 4' }));
    expect(screen.getByRole('tab', { name: 'Opção 4' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent(/^Opção 4/);
  });

  it('plano antigo, sem cardápio, mostra as combinações de exemplo', () => {
    const { options, ...legacy } = meal;
    void options;
    const { container } = render(<MealMenu meal={legacy} />);
    expect(within(container).getByText('Ovos e pão')).toBeVisible();
  });
});
