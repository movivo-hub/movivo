import { influencersResponseSchema } from '@movivo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AppConfigService } from '../../../core/config';
import { InfluencersService } from './influencers.service';
import { ResendEmailClient, textToHtml } from './resend-email.client';

const ACTOR = { userId: '99999999-9999-4999-8999-999999999999', role: 'ADMIN', jti: 'j' } as const;
const INFLUENCER_ID = '11111111-1111-4111-8111-111111111111';

function chain(rows: unknown[]) {
  const value: Record<string, unknown> = {};
  for (const name of ['from', 'innerJoin', 'leftJoin', 'where', 'orderBy'])
    value[name] = () => value;
  value.limit = () => Promise.resolve(rows);
  value.then = (resolve: (v: unknown[]) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(rows).then(resolve, reject);
  return value;
}

function setup({
  selects = [] as unknown[][],
  executes = [] as unknown[][],
  insertError,
  emailConfigured = true,
}: {
  selects?: unknown[][];
  executes?: unknown[][];
  insertError?: unknown;
  emailConfigured?: boolean;
} = {}) {
  const selectQueue = [...selects];
  const executeQueue = [...executes];
  const inserted: Array<{ values: unknown }> = [];
  const tx = {
    select: vi.fn(() => chain(selectQueue.shift() ?? [])),
    execute: vi.fn(async () => executeQueue.shift() ?? []),
    insert: vi.fn(() => ({
      values: (values: unknown) => {
        inserted.push({ values });
        const result = insertError
          ? Promise.reject(insertError)
          : Promise.resolve([{ id: '22222222-2222-4222-8222-222222222222' }]);
        return Object.assign(result, { returning: () => result });
      },
    })),
    update: vi.fn(() => ({ set: () => ({ where: () => Promise.resolve() }) })),
  };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const audit = { append: vi.fn() };
  const email = { configured: emailConfigured, send: vi.fn() };
  const config = { siteUrl: 'https://movivo.com.br' } as unknown as AppConfigService;
  const service = new InfluencersService(db as never, audit as never, email as never, config);
  return { service, inserted, audit, email };
}

const ROW = {
  id: INFLUENCER_ID,
  name: 'Maria Souza',
  email: 'maria@exemplo.com',
  phone: null,
  status: 'ACTIVE',
  referralCode: 'maria-souza',
  defaultCommissionBps: 1000,
  socialProfiles: [],
  niche: null,
  city: null,
  pixKey: null,
  taxId: null,
  notes: null,
  archivedAt: null,
  createdAt: new Date('2026-11-01T12:00:00Z'),
};

describe('InfluencersService', () => {
  it('lista com métricas, contrato vigente e entregas atrasadas, dentro do contrato', async () => {
    const { service } = setup({
      selects: [
        [ROW],
        [{ influencerId: INFLUENCER_ID, code: 'MARIA15', active: true }],
        [
          {
            id: '33333333-3333-4333-8333-333333333333',
            influencerId: INFLUENCER_ID,
            title: 'Parceria',
            status: 'ACTIVE',
            startsOn: '2026-01-01',
            endsOn: null,
            deliverables: [
              { id: 'd', kind: 'REEL', description: 'x', dueOn: '2026-01-10', status: 'PENDING' },
            ],
          },
        ],
      ],
      executes: [
        [
          {
            id: INFLUENCER_ID,
            link_signups: 40,
            coupon_redemptions: 12,
            paid_customers: 4,
            revenue: '100000',
            revenue_coupon: '60000',
            revenue_link: '40000',
            commissionable: '80000',
            commission: '8000',
            commission_paid: '3000',
            fixed_fees: '20000',
            active_customers: 3,
            mrr: '23970',
          },
        ],
      ],
    });
    const response = await service.list();
    const [item] = response.data.influencers;
    expect(item).toMatchObject({
      defaultCommissionPercent: 10,
      activeCoupons: ['MARIA15'],
      currentContract: { title: 'Parceria' },
      lateDeliverables: 1,
    });
    expect(item?.metrics).toMatchObject({
      revenueCents: 100_000,
      commissionEarnedCents: 8_000,
      commissionBalanceCents: 5_000,
      costPerCustomerCents: 7_000,
      returnOnCost: 3.57,
    });
    expect(response.data.totals.commissionBalanceCents).toBe(5_000);
    expect(influencersResponseSchema.safeParse(response).success).toBe(true);
  });

  it('cadastro inválido devolve a mensagem em português', async () => {
    const { service } = setup();
    await expect(
      service.create(ACTOR as never, {
        name: 'M',
        status: 'ACTIVE',
        referralCode: 'X',
        defaultCommissionPercent: 10,
      }),
    ).rejects.toMatchObject({ response: { message: 'Informe o nome.' } });
  });

  it('código de link repetido vira 409 legível', async () => {
    const { service } = setup({ insertError: Object.assign(new Error('dup'), { code: '23505' }) });
    await expect(
      service.create(ACTOR as never, {
        name: 'Maria Souza',
        status: 'ACTIVE',
        referralCode: 'maria-souza',
        defaultCommissionPercent: 10,
      }),
    ).rejects.toThrow('Já existe um influenciador com esse código de link.');
  });

  it('não envia e-mail sem o serviço configurado', async () => {
    const { service, email } = setup({ selects: [[ROW]], emailConfigured: false });
    await expect(
      service.sendEmail(ACTOR as never, INFLUENCER_ID, { subject: 'Oi', body: 'Olá!' }),
    ).rejects.toThrow('O envio de e-mail ainda não foi configurado na plataforma.');
    expect(email.send).not.toHaveBeenCalled();
  });

  it('não envia e-mail para influenciador sem e-mail', async () => {
    const { service } = setup({ selects: [[{ ...ROW, email: null }]] });
    await expect(
      service.sendEmail(ACTOR as never, INFLUENCER_ID, { subject: 'Oi', body: 'Olá!' }),
    ).rejects.toThrow('Cadastre o e-mail do influenciador antes de enviar.');
  });

  it('cupom em porcentagem é gravado em pontos-base', async () => {
    const { service, inserted } = setup({ selects: [[ROW]] });
    await service
      .createCoupon(ACTOR as never, INFLUENCER_ID, {
        code: 'maria15',
        discountType: 'PERCENT',
        discountValue: 15,
        appliesTo: 'FIRST_CHARGE',
      })
      .catch(() => undefined);
    expect(inserted[0]?.values).toMatchObject({
      code: 'MARIA15',
      discountValue: 1500,
      appliesTo: 'FIRST_CHARGE',
      plans: null,
    });
  });
});

describe('ResendEmailClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  const config = (apiKey: string | null) =>
    ({
      email: { apiKey, from: 'MOVIVO <parcerias@movivo.com.br>', replyTo: 'time@movivo.com.br' },
    }) as unknown as AppConfigService;

  it('sem chave não chama o Resend', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const result = await new ResendEmailClient(config(null)).send({
      to: 'a@b.com',
      subject: 's',
      text: 't',
    });
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/não foi configurado/) });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('envia texto e HTML escapado com o remetente configurado', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ id: 'msg_1' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await new ResendEmailClient(config('re_' + 'a'.repeat(20))).send({
      to: 'maria@exemplo.com',
      subject: 'Parceria',
      text: 'Oi <b>Maria</b>\n\nTudo bem?',
    });
    expect(result).toEqual({ ok: true, providerMessageId: 'msg_1' });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      from: 'MOVIVO <parcerias@movivo.com.br>',
      to: ['maria@exemplo.com'],
      reply_to: 'time@movivo.com.br',
    });
    expect(body.html).toContain('Oi &lt;b&gt;Maria&lt;/b&gt;');
  });

  it('recusa do Resend vira mensagem legível', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 403 })),
    );
    const result = await new ResendEmailClient(config('re_' + 'a'.repeat(20))).send({
      to: 'a@b.com',
      subject: 's',
      text: 't',
    });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/domínio verificado/) });
  });

  it('textToHtml separa parágrafos e quebra linhas', () => {
    expect(textToHtml('a\nb\n\nc')).toContain('a<br>b</p><p');
  });
});
