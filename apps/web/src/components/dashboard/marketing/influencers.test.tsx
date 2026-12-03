import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { InfluencerDetail, InfluencerMetrics } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getInfluencers: vi.fn(),
  getInfluencer: vi.fn(),
  createInfluencer: vi.fn(),
  updateInfluencer: vi.fn(),
  archiveInfluencer: vi.fn(),
  createCoupon: vi.fn(),
  updateCoupon: vi.fn(),
  createContract: vi.fn(),
  updateContract: vi.fn(),
  createPayout: vi.fn(),
  payPayout: vi.fn(),
  sendInfluencerEmail: vi.fn(),
}));
const push = vi.hoisted(() => vi.fn());
vi.mock('@/lib/marketing-api', () => api);
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { fillTemplate, suggestReferralCode } from './influencer-forms';
import { InfluencerDetailView } from './influencer-detail';
import { InfluencersDashboard } from './influencers-dashboard';

const META = {
  generatedAt: '2026-11-29T12:00:00.000Z',
  timezone: 'America/Sao_Paulo' as const,
  dataQuality: [],
};

const metrics: InfluencerMetrics = {
  linkSignups: 40,
  couponRedemptions: 12,
  paidCustomers: 9,
  activeCustomers: 8,
  monthlyRecurringCents: 63_920,
  revenueCents: 250_000,
  revenueByVia: { COUPON: 150_000, LINK: 100_000 },
  commissionableRevenueCents: 200_000,
  commissionEarnedCents: 20_000,
  commissionPaidCents: 5_000,
  commissionBalanceCents: 15_000,
  fixedFeesCents: 50_000,
  costPerCustomerCents: 7_778,
  returnOnCost: 3.57,
};

const influencer: InfluencerDetail = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Maria Souza',
  email: 'maria@exemplo.com',
  phone: null,
  status: 'ACTIVE',
  referralCode: 'maria-souza',
  defaultCommissionPercent: 10,
  socialProfiles: [{ network: 'INSTAGRAM', handle: '@mariafit', followers: 120_000 }],
  niche: 'corrida',
  city: 'São Paulo',
  activeCoupons: ['MARIA15'],
  currentContract: {
    id: '22222222-2222-4222-8222-222222222222',
    title: 'Parceria 2027',
    endsOn: null,
  },
  lateDeliverables: 1,
  metrics,
  createdAt: '2026-11-01T12:00:00.000Z',
  pixKey: 'maria@exemplo.com',
  taxId: null,
  notes: null,
  coupons: [
    {
      id: '33333333-3333-4333-8333-333333333333',
      code: 'MARIA15',
      label: null,
      discountType: 'PERCENT',
      discountValue: 15,
      appliesTo: 'FIRST_CHARGE',
      plans: null,
      startsOn: null,
      endsOn: null,
      maxRedemptions: 100,
      active: true,
      redemptions: 12,
      revenueCents: 150_000,
      createdAt: '2026-11-01T12:00:00.000Z',
    },
  ],
  contracts: [
    {
      id: '22222222-2222-4222-8222-222222222222',
      title: 'Parceria 2027',
      status: 'ACTIVE',
      startsOn: '2026-11-01',
      endsOn: null,
      commissionPercent: null,
      fixedFeeCents: 50_000,
      paymentTerms: 'Pix todo dia 10',
      documentUrl: 'https://exemplo.com/contrato.pdf',
      deliverables: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          kind: 'REEL',
          description: 'Reels de lançamento',
          dueOn: '2026-11-10',
          status: 'PENDING',
          url: null,
        },
      ],
      notes: null,
      createdAt: '2026-11-01T12:00:00.000Z',
      updatedAt: '2026-11-01T12:00:00.000Z',
    },
  ],
  payouts: [
    {
      id: '55555555-5555-4555-8555-555555555555',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      amountCents: 5_000,
      status: 'PENDING',
      paidOn: null,
      reference: null,
      notes: null,
      createdAt: '2026-11-29T12:00:00.000Z',
    },
  ],
  emails: [],
  monthly: [{ month: '2026-11', revenueCents: 250_000, commissionCents: 20_000 }],
};

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  push.mockReset();
  const {
    pixKey: _pix,
    taxId: _tax,
    notes: _notes,
    coupons: _c,
    contracts: _k,
    payouts: _p,
    emails: _e,
    monthly: _m,
    ...summary
  } = influencer;
  api.getInfluencers.mockResolvedValue({
    data: {
      influencers: [summary],
      totals: {
        revenueCents: 250_000,
        commissionEarnedCents: 20_000,
        commissionBalanceCents: 15_000,
        paidCustomers: 9,
        activeInfluencers: 1,
      },
      emailConfigured: true,
      siteUrl: 'https://movivo.com.br',
    },
    meta: META,
  });
  api.getInfluencer.mockResolvedValue({
    data: { influencer, emailConfigured: true, siteUrl: 'https://movivo.com.br' },
    meta: META,
  });
});

describe('InfluencersDashboard', () => {
  it('lista com vendas, comissão a pagar e entrega atrasada', async () => {
    render(<InfluencersDashboard canWrite />);
    const table = await screen.findByRole('region', { name: 'Influenciadores, área rolável' });
    const row = within(table).getByRole('row', { name: /Maria Souza/ });
    expect(row).toHaveTextContent('MARIA15');
    expect(row).toHaveTextContent('R$ 2.500,00');
    expect(row).toHaveTextContent('R$ 150,00');
    expect(row).toHaveTextContent('1 entrega(s) atrasada(s)');
    expect(within(row).getByRole('link', { name: 'Maria Souza' })).toHaveAttribute(
      'href',
      `/dashboard/influenciadores/${influencer.id}`,
    );
  });

  it('busca por cupom e esconde "Novo" sem permissão', async () => {
    const { unmount } = render(<InfluencersDashboard canWrite />);
    await userEvent.type(await screen.findByPlaceholderText(/Buscar por nome/), 'nada-a-ver');
    expect(screen.getByText('Nenhum influenciador com esse filtro.')).toBeVisible();
    unmount();
    render(<InfluencersDashboard />);
    await screen.findByRole('region', { name: 'Influenciadores, área rolável' });
    expect(screen.queryByRole('button', { name: /Novo influenciador/ })).toBeNull();
  });
});

describe('InfluencerDetailView', () => {
  it('mostra link de afiliado, link com cupom e os números de venda', async () => {
    render(<InfluencerDetailView id={influencer.id} canWrite />);
    expect(await screen.findByText('https://movivo.com.br/?ref=maria-souza')).toBeVisible();
    expect(screen.getByText('https://movivo.com.br/?ref=maria-souza&cupom=MARIA15')).toBeVisible();
    const sales = screen.getByRole('region', { name: 'Vendas' });
    expect(within(sales).getByText('R$ 2.500,00')).toBeVisible();
    expect(within(sales).getByText('R$ 150,00')).toBeVisible();
  });

  it('abas de cupons, contratos (com atraso) e comissões', async () => {
    render(<InfluencerDetailView id={influencer.id} canWrite />);
    await screen.findByText('https://movivo.com.br/?ref=maria-souza');
    await userEvent.click(screen.getByRole('tab', { name: 'Cupons' }));
    expect(screen.getByText('Só a primeira cobrança')).toBeVisible();
    expect(screen.getByText('12 / 100')).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Contratos e entregas' }));
    expect(screen.getByText(/Atrasada/)).toBeVisible();
    expect(screen.getByText(/(padrão)/)).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Comissões' }));
    expect(screen.getByRole('button', { name: /Marcar como pago/ })).toBeVisible();
  });

  it('excluir confirma e volta para a lista', async () => {
    api.archiveInfluencer.mockResolvedValue({ data: { archived: true } });
    render(<InfluencerDetailView id={influencer.id} canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: /Excluir/ }));
    expect(screen.getByText(/os cupons dele param de funcionar/)).toBeVisible();
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(api.archiveInfluencer).toHaveBeenCalledWith(influencer.id);
    expect(push).toHaveBeenCalledWith('/dashboard/influenciadores');
  });
});

describe('apoio dos formulários', () => {
  it('sugere o código do link a partir do nome', () => {
    expect(suggestReferralCode('Maria José Souza!')).toBe('maria-jose-souza');
  });

  it('preenche as variáveis do modelo de e-mail', () => {
    const text = fillTemplate(
      'Oi, {{nome}}! {{link}} {{cupom}} {{comissao}}',
      influencer,
      'https://movivo.com.br/',
    );
    expect(text).toBe('Oi, Maria! https://movivo.com.br/?ref=maria-souza MARIA15 10%');
  });
});
