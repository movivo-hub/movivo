import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AnalyticsModule from '@/lib/landing/analytics';

const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/landing/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof AnalyticsModule>()),
  trackLandingEvent: track,
}));

import { getSelectedPlan, selectPlan } from '@/lib/landing/plan-selection';

import { PricingPlans } from './pricing-plans';

beforeEach(() => track.mockClear());
afterEach(() => selectPlan(null));

function normalized(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ');
}

function cta() {
  return screen.getByRole('link', { name: /Começar meus 7 dias grátis/ });
}

describe('PricingPlans', () => {
  it('um período por opção; começa no recomendado, com o CTA levando o período', () => {
    render(<PricingPlans />);
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByRole('radio', { name: /Semestral/ })).toBeChecked();
    expect(cta()).toHaveAttribute('href', '/anamnese?plano=SEMIANNUAL');
    expect(screen.getByText('Recomendado')).toBeInTheDocument();
    expect(screen.queryByText(/mais vendido|mais popular|preferido/i)).toBeNull();
  });

  it('mostra mensal equivalente, total e economia derivados do catálogo', async () => {
    const user = userEvent.setup();
    const { container } = render(<PricingPlans />);
    await user.click(screen.getByRole('radio', { name: /Anual/ }));
    const text = normalized(container.textContent);
    expect(text).toContain('84,95');
    expect(text).toContain('R$ 1.019,40 por ano');
    expect(text).toContain('economia de R$ 179,40');
    expect(text).toContain('15% OFF');

    await user.click(screen.getByRole('radio', { name: /Mensal/ }));
    const monthly = normalized(container.textContent);
    expect(monthly).toContain('Cobrança mês a mês, cancele quando quiser');
    expect(monthly).toContain('Sem fidelidade');
  });

  it('trocar o período rastreia a escolha e atualiza o CTA', async () => {
    const user = userEvent.setup();
    render(<PricingPlans />);
    const quarterly = screen.getByRole('radio', { name: /Trimestral/ });
    await user.click(quarterly);
    expect(quarterly).toBeChecked();
    expect(track).toHaveBeenCalledWith('pricing_select_quarterly', { plan: 'QUARTERLY' });
    expect(getSelectedPlan()).toBe('QUARTERLY');
    expect(cta()).toHaveAttribute('href', '/anamnese?plano=QUARTERLY');
  });

  it('clicar no CTA registra o início do fluxo com o período', async () => {
    const user = userEvent.setup();
    render(<PricingPlans />);
    await user.click(cta());
    expect(track).toHaveBeenCalledWith('pricing_start_trial', { plan: 'SEMIANNUAL' });
    expect(track).toHaveBeenCalledWith('form_started', { plan: 'SEMIANNUAL' });
  });

  it('reforça o risco zero junto do CTA, sem link de gestão de assinatura no cartão', () => {
    render(<PricingPlans />);
    expect(
      screen.getByText('Hoje você não paga nada. Sem cartão e sem cobrança automática.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /movivo\.com\.br\/conta/ })).toBeNull();
  });
});
