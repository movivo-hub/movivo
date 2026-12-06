import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { InfoGrid, PlanCard, SummaryCard, Tiles, tileLayout } from './plan-ui';

describe('tileLayout', () => {
  it.each([
    [1, 'grid-cols-1 sm:grid-cols-1', false],
    [2, 'grid-cols-2 sm:grid-cols-2', false],
    [3, 'grid-cols-1 sm:grid-cols-3', false],
    [4, 'grid-cols-2 sm:grid-cols-4', false],
    [5, 'grid-cols-1 sm:grid-cols-2', true],
    [6, 'grid-cols-2 sm:grid-cols-3', false],
  ])('%i blocos usam %s', (count, columns, spanLast) => {
    expect(tileLayout(count)).toEqual({ columns, spanLast });
  });
});

describe('Tiles', () => {
  it('o último bloco ímpar ocupa a linha inteira', () => {
    render(
      <Tiles items={['a', 'b', 'c', 'd', 'e']} keyOf={(item) => item} label="Blocos">
        {(item) => item}
      </Tiles>,
    );
    const items = within(screen.getByRole('list', { name: 'Blocos' })).getAllByRole('listitem');
    expect(items.at(-1)).toHaveClass('sm:col-span-2');
    expect(items[0]).not.toHaveClass('sm:col-span-2');
  });

  it('com colunas fixas não estica o último bloco', () => {
    render(
      <Tiles
        items={['a', 'b', 'c']}
        keyOf={(item) => item}
        label="Fixos"
        columns="grid-cols-3"
        as="ol"
      >
        {(item) => item}
      </Tiles>,
    );
    const list = screen.getByRole('list', { name: 'Fixos' });
    expect(list.tagName).toBe('OL');
    expect(within(list).getAllByRole('listitem').at(-1)).not.toHaveClass('sm:col-span-2');
  });
});

describe('InfoGrid', () => {
  it('divide a lista em duas colunas e completa a mais curta', () => {
    const { container } = render(
      <InfoGrid
        items={[
          { label: 'Nome', value: 'Ana' },
          { label: 'Idade', value: '31 anos' },
          { label: 'Peso', value: '68 kg', mono: true },
        ]}
      />,
    );
    expect(screen.getByText('Nome:').nextElementSibling).toHaveTextContent('Ana');
    expect(screen.getByText('68 kg')).toHaveClass('font-mono');
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
    expect(container.querySelector('dl')).toHaveStyle({ '--rows': '2' });
  });

  it('usa as colunas recebidas na ordem da ficha', () => {
    const { container } = render(
      <InfoGrid
        columns={[
          [{ label: 'Nome', value: 'Ana' }],
          [
            { label: 'Altura', value: '165 cm' },
            { label: 'Sexo', value: 'Feminino' },
          ],
        ]}
      />,
    );
    const terms = [...container.querySelectorAll('dt, [aria-hidden="true"]')].map(
      (node) => node.textContent,
    );
    expect(terms).toEqual(['Nome:', '', 'Altura:', 'Sexo:']);
  });

  it('sem itens não quebra', () => {
    const { container } = render(<InfoGrid />);
    expect(container.querySelector('dl')?.children).toHaveLength(0);
  });
});

describe('SummaryCard', () => {
  it.each([
    [['Um'], ''],
    [['Um', 'Dois'], 'sm:grid-cols-2'],
    [['Um', 'Dois', 'Três'], 'sm:grid-cols-3'],
  ])('distribui %j passos', (steps, columns) => {
    render(<SummaryCard label="Como funciona" body="" steps={steps} />);
    const list = screen.getByRole('list');
    if (columns) expect(list).toHaveClass(columns);
    else expect(list.className).not.toMatch(/sm:grid-cols/);
    expect(screen.queryByText('Texto')).not.toBeInTheDocument();
  });

  it('mostra o texto quando existe', () => {
    render(<SummaryCard label="Como funciona" body="Texto" steps={['Um']} />);
    expect(screen.getByText('Texto')).toBeVisible();
    expect(screen.getByText('01')).toBeVisible();
  });
});

describe('PlanCard', () => {
  it('só com o título não mostra dados nem orientação', () => {
    render(
      <PlanCard title="Superior A" meta={[]}>
        <p>Conteúdo</p>
      </PlanCard>,
    );
    const card = screen.getByRole('article');
    expect(within(card).getByRole('heading', { name: 'Superior A' })).toBeVisible();
    expect(card.querySelector('header')?.children).toHaveLength(1);
    expect(card.children).toHaveLength(2);
  });

  it('com dados e orientação, como seção', () => {
    const { container } = render(
      <PlanCard title="Almoço" meta={['~30%', '600 kcal']} guidance="Coma devagar." as="section">
        <p>Conteúdo</p>
      </PlanCard>,
    );
    expect(container.firstElementChild?.tagName).toBe('SECTION');
    expect(screen.getByText('~30% · 600 kcal')).toBeVisible();
    expect(screen.getByText('Coma devagar.')).toBeVisible();
  });
});
