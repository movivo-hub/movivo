import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CheckoutSummary } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as SubscriptionApi from '@/lib/subscription-api';

const { applyCheckoutCoupon, removeCheckoutCoupon } = vi.hoisted(() => ({
  applyCheckoutCoupon: vi.fn(),
  removeCheckoutCoupon: vi.fn(),
}));
vi.mock('@/lib/subscription-api', async (importOriginal) => ({
  ...(await importOriginal<typeof SubscriptionApi>()),
  applyCheckoutCoupon,
  removeCheckoutCoupon,
}));

import { CouponBox } from './coupon-box';

const base: CheckoutSummary = {
  plan: 'MONTHLY',
  label: 'Mensal',
  monthlyCents: 7990,
  totalCents: 7990,
  months: 1,
  maxInstallments: 1,
  status: 'TRIALING',
  expiresAt: '2026-12-01T00:00:00.000Z',
  methods: ['CARD', 'PIX'],
  coupon: null,
};

beforeEach(() => {
  applyCheckoutCoupon.mockReset();
  removeCheckoutCoupon.mockReset();
});

describe('CouponBox', () => {
  it('começa fechado e aplica o cupom digitado', async () => {
    const onChange = vi.fn();
    applyCheckoutCoupon.mockResolvedValue({
      ...base,
      monthlyCents: 6792,
      coupon: {
        code: 'MARIA15',
        appliesTo: 'FULL_CONTRACT',
        description: '15% de desconto em todas as cobranças do plano',
        listChargeCents: 7990,
        discountCents: 1198,
      },
    });
    render(
      <CouponBox
        token="t"
        summary={base}
        disabled={false}
        planChangedOnScreen={false}
        onChange={onChange}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tem um cupom de desconto?' }));
    await userEvent.type(screen.getByLabelText('Cupom de desconto'), 'maria15');
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(applyCheckoutCoupon).toHaveBeenCalledWith('t', 'MARIA15');
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ monthlyCents: 6792 }));
  });

  it('mostra o erro do servidor em português', async () => {
    applyCheckoutCoupon.mockRejectedValue(new Error('Este cupom expirou.'));
    render(
      <CouponBox
        token="t"
        summary={base}
        disabled={false}
        planChangedOnScreen={false}
        onChange={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tem um cupom de desconto?' }));
    await userEvent.type(screen.getByLabelText('Cupom de desconto'), 'VELHO10');
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Este cupom expirou.');
  });

  it('cupom aplicado mostra o desconto e permite remover', async () => {
    removeCheckoutCoupon.mockResolvedValue(base);
    const onChange = vi.fn();
    render(
      <CouponBox
        token="t"
        summary={{
          ...base,
          coupon: {
            code: 'MARIA15',
            appliesTo: 'FIRST_CHARGE',
            description: '15% de desconto só na primeira cobrança',
            listChargeCents: 7990,
            discountCents: 1198,
          },
        }}
        disabled={false}
        planChangedOnScreen={false}
        onChange={onChange}
      />,
    );
    expect(screen.getByText('Cupom MARIA15 aplicado')).toBeVisible();
    expect(screen.getByText('15% de desconto só na primeira cobrança')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Remover' }));
    expect(removeCheckoutCoupon).toHaveBeenCalledWith('t');
    expect(onChange).toHaveBeenCalledWith(base);
  });
});
