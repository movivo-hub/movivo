import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CouponsResponse } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getCoupons: vi.fn(),
  createBrandCoupon: vi.fn(),
  updateBrandCoupon: vi.fn(),
  setCouponActive: vi.fn(),
  deleteCoupon: vi.fn(),
}));
vi.mock('@/lib/marketing-api', () => api);

import { CouponsDashboard } from './coupons-dashboard';

const response: CouponsResponse = {
  data: {
    coupons: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        code: 'BLACK20',
        label: 'Black Friday 2026',
        discountType: 'PERCENT',
        discountValue: 20,
        appliesTo: 'FIRST_CHARGE',
        plans: null,
        startsOn: '2026-11-20',
        endsOn: '2026-11-30',
        maxRedemptions: null,
        active: true,
        redemptions: 14,
        revenueCents: 90_000,
        discountGivenCents: 22_000,
        createdAt: '2026-11-01T12:00:00.000Z',
        influencerId: null,
        influencerName: null,
        influencerArchived: false,
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        code: 'MARIA15',
        label: null,
        discountType: 'FIXED',
        discountValue: 1500,
        appliesTo: 'FULL_CONTRACT',
        plans: ['ANNUAL'],
        startsOn: null,
        endsOn: null,
        maxRedemptions: 100,
        active: false,
        redemptions: 3,
        revenueCents: 30_000,
        discountGivenCents: 4_500,
        createdAt: '2026-11-01T12:00:00.000Z',
        influencerId: '33333333-3333-4333-8333-333333333333',
        influencerName: 'Maria Souza',
        influencerArchived: false,
      },
    ],
    totals: { active: 1, redemptions: 17, revenueCents: 120_000, discountGivenCents: 26_500 },
    influencers: [{ id: '33333333-3333-4333-8333-333333333333', name: 'Maria Souza' }],
    siteUrl: 'https://movivo.com.br',
  },
  meta: { generatedAt: '2026-11-29T12:00:00.000Z', timezone: 'America/Sao_Paulo', dataQuality: [] },
};

beforeEach(() => {
  api.getCoupons.mockReset().mockResolvedValue(response);
  api.createBrandCoupon.mockReset().mockResolvedValue(response);
  api.setCouponActive.mockReset();
  api.deleteCoupon.mockReset();
});

describe('CouponsDashboard', () => {
  it('lista cupons da marca e de influenciadores com usos e receita', async () => {
    render(<CouponsDashboard canWrite />);
    const table = await screen.findByRole('region', { name: 'Cupons, área rolável' });
    const brand = within(table).getByRole('row', { name: /BLACK20/ });
    expect(brand).toHaveTextContent('Black Friday 2026');
    expect(brand).toHaveTextContent('Movivo');
    expect(brand).toHaveTextContent('Só a primeira cobrança');
    expect(brand).toHaveTextContent('20/11/2026 a 30/11/2026');
    const influencer = within(table).getByRole('row', { name: /MARIA15/ });
    expect(within(influencer).getByRole('link', { name: 'Maria Souza' })).toBeVisible();
    expect(within(influencer).getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    expect(influencer).toHaveTextContent('3 / 100');
  });

  it('influenciador excluído aparece sem link para a ficha', async () => {
    api.getCoupons.mockResolvedValue({
      ...response,
      data: {
        ...response.data,
        coupons: response.data.coupons.map((coupon) =>
          coupon.influencerId ? { ...coupon, influencerArchived: true } : coupon,
        ),
      },
    });
    render(<CouponsDashboard canWrite />);
    expect(await screen.findByText('Maria Souza')).toBeVisible();
    expect(screen.getByText('Influenciador excluído')).toBeVisible();
    expect(screen.queryByRole('link', { name: /Maria Souza/ })).toBeNull();
  });

  it('cupom desativado de influenciador excluído não reativa pelo interruptor', async () => {
    api.getCoupons.mockResolvedValue({
      ...response,
      data: {
        ...response.data,
        coupons: response.data.coupons.map((coupon) =>
          coupon.influencerId ? { ...coupon, influencerArchived: true, active: false } : coupon,
        ),
      },
    });
    render(<CouponsDashboard canWrite />);
    const toggle = await screen.findByRole('switch', { name: 'Cupom MARIA15 desativado' });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute('title', expect.stringContaining('Movivo'));
  });

  it('filtra só os cupons da marca', async () => {
    render(<CouponsDashboard canWrite />);
    await screen.findByRole('region', { name: 'Cupons, área rolável' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Dono do cupom' }), 'BRAND');
    expect(screen.queryByText('MARIA15')).toBeNull();
    expect(screen.getByText('BLACK20')).toBeVisible();
  });

  it('cria cupom da marca sem influenciador', async () => {
    render(<CouponsDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: /Novo cupom/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('De quem é o cupom')).toHaveValue('');
    await userEvent.type(within(dialog).getByLabelText('Nome interno (opcional)'), 'Natal');
    await userEvent.type(within(dialog).getByLabelText('Código'), 'natal10');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar cupom' }));
    expect(api.createBrandCoupon).toHaveBeenCalledWith(
      expect.objectContaining({ influencerId: null, label: 'Natal', code: 'NATAL10' }),
    );
  });

  it('sem permissão não oferece criar nem editar', async () => {
    render(<CouponsDashboard />);
    await screen.findByRole('region', { name: 'Cupons, área rolável' });
    expect(screen.queryByRole('button', { name: /Novo cupom/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Editar/ })).toBeNull();
  });

  it('interruptor desativa o cupom ativo e a tabela reflete a resposta do servidor', async () => {
    api.setCouponActive.mockResolvedValue({
      ...response,
      data: {
        ...response.data,
        coupons: response.data.coupons.map((coupon) =>
          coupon.code === 'BLACK20' ? { ...coupon, active: false } : coupon,
        ),
      },
    });
    render(<CouponsDashboard canWrite />);
    const toggle = await screen.findByRole('switch', { name: 'Cupom BLACK20 ativo' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(toggle);
    expect(api.setCouponActive).toHaveBeenCalledWith(response.data.coupons[0]?.id, false);
    expect(await screen.findByRole('switch', { name: 'Cupom BLACK20 desativado' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('erro ao mudar a situação aparece na tela', async () => {
    api.setCouponActive.mockRejectedValue(new Error('Influenciador não encontrado.'));
    render(<CouponsDashboard canWrite />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Cupom MARIA15 desativado' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Influenciador não encontrado.');
  });

  it('excluir cupom já usado explica que o histórico fica, e confirma', async () => {
    api.deleteCoupon.mockResolvedValue({
      ...response,
      data: { ...response.data, coupons: response.data.coupons.slice(1) },
    });
    render(<CouponsDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir cupom BLACK20' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('já foi usado 14 vez(es)');
    expect(dialog).toHaveTextContent('histórico de vendas e comissões continua guardado');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir cupom' }));
    expect(api.deleteCoupon).toHaveBeenCalledWith(response.data.coupons[0]?.id);
    await waitFor(() => expect(screen.queryByText('BLACK20')).toBeNull());
  });

  it('sem permissão de escrita mostra a situação sem interruptor nem excluir', async () => {
    render(<CouponsDashboard />);
    await screen.findByRole('region', { name: 'Cupons, área rolável' });
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: /Excluir cupom/ })).toBeNull();
    expect(screen.getByText('Ativo')).toBeVisible();
  });

  it('editar cupom de influenciador excluído mantém o dono, sem trocar para a marca', async () => {
    api.getCoupons.mockResolvedValue({
      ...response,
      data: {
        ...response.data,
        influencers: [],
        coupons: response.data.coupons.map((coupon) =>
          coupon.influencerId ? { ...coupon, influencerArchived: true } : coupon,
        ),
      },
    });
    render(<CouponsDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Editar cupom MARIA15' }));
    const owner = within(screen.getByRole('dialog')).getByLabelText('De quem é o cupom');
    expect(owner).toHaveValue('33333333-3333-4333-8333-333333333333');
    expect(owner).toHaveDisplayValue('Maria Souza (excluído)');
  });
});
