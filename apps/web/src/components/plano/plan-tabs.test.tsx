import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { PlanTabs } from './plan-tabs';

beforeEach(() => window.history.replaceState(null, '', '/plano/x'));

describe('PlanTabs', () => {
  it('com uma parte só, mostra o conteúdo sem abas', () => {
    render(<PlanTabs panels={{ alimentacao: <p>Cardápio</p> }} />);
    expect(screen.getByText('Cardápio')).toBeVisible();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('abre na aba do endereço e acompanha a troca de endereço', () => {
    window.history.replaceState(null, '', '/plano/x#alimentacao');
    render(<PlanTabs panels={{ treino: <p>Treinos</p>, alimentacao: <p>Cardápio</p> }} />);
    expect(screen.getByRole('tab', { name: 'Alimentação' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    window.history.replaceState(null, '', '/plano/x#treino');
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(screen.getByRole('tab', { name: 'Treino' })).toHaveAttribute('aria-selected', 'true');

    window.history.replaceState(null, '', '/plano/x#outra');
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(screen.getByRole('tab', { name: 'Treino' })).toHaveAttribute('aria-selected', 'true');
  });

  it('troca pelo clique e pelas setas, dando a volta e movendo o foco', () => {
    render(<PlanTabs panels={{ treino: <p>Treinos</p>, alimentacao: <p>Cardápio</p> }} />);
    const treino = screen.getByRole('tab', { name: 'Treino' });
    const alimentacao = screen.getByRole('tab', { name: 'Alimentação' });

    fireEvent.click(alimentacao);
    expect(alimentacao).toHaveAttribute('aria-selected', 'true');
    expect(window.location.hash).toBe('#alimentacao');
    expect(screen.getByText('Treinos')).not.toBeVisible();

    fireEvent.keyDown(alimentacao, { key: 'ArrowRight' });
    expect(treino).toHaveAttribute('aria-selected', 'true');
    expect(treino).toHaveFocus();

    fireEvent.keyDown(treino, { key: 'ArrowLeft' });
    expect(alimentacao).toHaveAttribute('aria-selected', 'true');
    expect(alimentacao).toHaveFocus();

    fireEvent.keyDown(alimentacao, { key: 'Enter' });
    expect(alimentacao).toHaveAttribute('aria-selected', 'true');
  });
});
