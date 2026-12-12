import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/marketing-api', () => ({
  createContract: vi.fn(),
  updateContract: vi.fn(),
  createPayout: vi.fn(),
  payPayout: vi.fn(),
}));

import { ContractFormDialog, PayDialog, PayoutFormDialog } from './influencer-forms';

async function pickDate(field: HTMLElement, typed: string) {
  await userEvent.clear(field);
  await userEvent.type(field, typed);
  expect(field).toHaveValue(typed);
}

describe('datas nos formulários de influenciador', () => {
  it('contrato: início, fim e prazo de cada entrega pelo seletor da MOVIVO', async () => {
    render(
      <ContractFormDialog open onOpenChange={vi.fn()} influencerId="inf-1" onSaved={vi.fn()} />,
    );
    const dialog = screen.getByRole('dialog');
    await pickDate(within(dialog).getByLabelText('Início'), '01/12/2026');
    await pickDate(within(dialog).getByLabelText('Fim (opcional)'), '31/03/2027');
    await userEvent.click(within(dialog).getByRole('button', { name: /Adicionar entrega/ }));
    const deadlines = within(dialog).getAllByRole('textbox', { name: 'Prazo' });
    await pickDate(deadlines[deadlines.length - 1] as HTMLElement, '15/12/2026');
  });

  it('comissão: período de apuração', async () => {
    render(
      <PayoutFormDialog
        open
        onOpenChange={vi.fn()}
        influencerId="inf-1"
        suggestedCents={0}
        onSaved={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog');
    await pickDate(within(dialog).getByLabelText('De'), '01/11/2026');
    await pickDate(within(dialog).getByLabelText('Até'), '30/11/2026');
  });

  it('pagamento: data em que foi pago', async () => {
    render(<PayDialog payoutId="pay-1" onOpenChange={vi.fn()} onSaved={vi.fn()} />);
    await pickDate(within(screen.getByRole('dialog')).getByLabelText('Pago em'), '10/12/2026');
  });
});
