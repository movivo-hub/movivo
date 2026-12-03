import { describe, expect, it, vi } from 'vitest';

import { CouponService, describeCoupon, priceWithCoupon } from './coupon.service';
import { PLAN_CATALOG } from './subscription-model';

describe('preço com cupom', () => {
  it('porcentagem no Mensal desconta a mensalidade', () => {
    const price = priceWithCoupon('MONTHLY', {
      code: 'X',
      discountType: 'PERCENT',
      discountValue: 1500,
      appliesTo: 'FULL_CONTRACT',
    });
    const list = PLAN_CATALOG.MONTHLY.monthlyCents;
    expect(price.listChargeCents).toBe(list);
    expect(price.discountCents).toBe(Math.round(list * 0.15));
    expect(price.monthlyCents).toBe(list - Math.round(list * 0.15));
    expect(price.totalCents).toBe(price.monthlyCents);
  });

  it('valor fixo nos planos longos desconta o total e redistribui o mensal', () => {
    const price = priceWithCoupon('QUARTERLY', {
      code: 'X',
      discountType: 'FIXED',
      discountValue: 3000,
      appliesTo: 'FULL_CONTRACT',
    });
    const spec = PLAN_CATALOG.QUARTERLY;
    expect(price.totalCents).toBe(spec.priceCents - 3000);
    expect(price.monthlyCents).toBe(Math.round((spec.priceCents - 3000) / spec.months));
  });

  it('nenhuma cobrança fica abaixo de R$ 5,00', () => {
    const price = priceWithCoupon('MONTHLY', {
      code: 'X',
      discountType: 'FIXED',
      discountValue: 999_999,
      appliesTo: 'FULL_CONTRACT',
    });
    expect(price.chargeCents).toBe(500);
  });

  it('descreve o cupom em português', () => {
    expect(
      describeCoupon({
        code: 'A',
        discountType: 'PERCENT',
        discountValue: 1250,
        appliesTo: 'FIRST_CHARGE',
      }),
    ).toBe('12,5% de desconto só na primeira cobrança');
    expect(
      describeCoupon({
        code: 'A',
        discountType: 'FIXED',
        discountValue: 2000,
        appliesTo: 'FULL_CONTRACT',
      }),
    ).toMatch(/^R\$\s20,00 de desconto em todas as cobranças do plano$/);
  });
});

function chain(rows: unknown[]) {
  const value: Record<string, unknown> = {};
  for (const name of ['from', 'innerJoin', 'leftJoin', 'where', 'orderBy'])
    value[name] = () => value;
  value.limit = () => Promise.resolve(rows);
  value.then = (resolve: (v: unknown[]) => unknown) => Promise.resolve(rows).then(resolve);
  return value;
}

function serviceWith(selects: unknown[][]) {
  const queue = [...selects];
  const updates: unknown[] = [];
  const inserts: unknown[] = [];
  const tx = {
    select: vi.fn(() => chain(queue.shift() ?? [])),
    update: vi.fn(() => ({
      set: (values: unknown) => {
        updates.push(values);
        const where = { returning: () => Promise.resolve([]) };
        return { where: () => Object.assign(Promise.resolve(), where) };
      },
    })),
    insert: vi.fn(() => ({
      values: (values: unknown) => {
        inserts.push(values);
        return Promise.resolve();
      },
    })),
  };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const redis = { set: vi.fn(), del: vi.fn().mockResolvedValue(1) };
  const keys = { forUser: (...parts: string[]) => parts.join(':') };
  const logger = { setContext: vi.fn(), info: vi.fn(), error: vi.fn() };
  const gateway = { updateRecurringValue: vi.fn() };
  const service = new CouponService(
    db as never,
    gateway as never,
    redis as never,
    keys as never,
    logger as never,
  );
  return { service, updates, inserts, redis, gateway };
}

const USER = '22222222-2222-4222-8222-222222222222';
const SUB = { id: 'sub-1', userId: USER, plan: 'MONTHLY', status: 'TRIALING' };
const COUPON = {
  id: 'coupon-1',
  code: 'MARIA15',
  discountType: 'PERCENT',
  discountValue: 1500,
  appliesTo: 'FULL_CONTRACT',
  plans: null,
  startsOn: null,
  endsOn: null,
  maxRedemptions: null,
  active: true,
};

describe('CouponService.apply', () => {
  it('recusa cupom inválido antes de consultar o banco', async () => {
    const { service } = serviceWith([]);
    await expect(service.apply(USER, 'a b')).rejects.toThrow('Cupom inválido.');
  });

  it('recusa depois do pagamento', async () => {
    const { service } = serviceWith([[{ ...SUB, status: 'ACTIVE' }]]);
    await expect(service.apply(USER, 'MARIA15')).rejects.toThrow(
      'O cupom só pode ser usado antes do pagamento.',
    );
  });

  it.each([
    [
      { coupon: { ...COUPON, active: false }, archivedAt: null, today: '2026-11-29', used: 0 },
      'Cupom inválido ou desativado.',
    ],
    [
      {
        coupon: { ...COUPON, endsOn: '2026-11-01' },
        archivedAt: null,
        today: '2026-11-29',
        used: 0,
      },
      'Este cupom expirou.',
    ],
    [
      {
        coupon: { ...COUPON, startsOn: '2026-12-10' },
        archivedAt: null,
        today: '2026-11-29',
        used: 0,
      },
      'Este cupom ainda não está valendo.',
    ],
    [
      { coupon: { ...COUPON, maxRedemptions: 5 }, archivedAt: null, today: '2026-11-29', used: 5 },
      'Este cupom já atingiu o limite de usos.',
    ],
    [
      { coupon: { ...COUPON, plans: ['ANNUAL'] }, archivedAt: null, today: '2026-11-29', used: 0 },
      'Este cupom não vale para o plano escolhido.',
    ],
    [
      { coupon: COUPON, archivedAt: new Date(), today: '2026-11-29', used: 0 },
      'Cupom inválido ou desativado.',
    ],
  ])('regra de validade %#', async (row, message) => {
    const { service } = serviceWith([[SUB], [row]]);
    await expect(service.apply(USER, 'MARIA15')).rejects.toThrow(message);
  });

  it('aplica: grava o uso, reescreve o preço e marca que o valor mudou', async () => {
    const applied = {
      redemption: {
        appliesTo: 'FULL_CONTRACT',
        plan: 'MONTHLY',
        listMonthlyCents: 7990,
        listTotalCents: 7990,
        discountCents: 1199,
        restoredAt: null,
      },
      coupon: COUPON,
    };
    const { service, inserts, updates, redis } = serviceWith([
      [SUB],
      [{ coupon: COUPON, archivedAt: null, today: '2026-11-29', used: 0 }],
      [applied],
    ]);
    const result = await service.apply(USER, 'maria15');
    expect(inserts[0]).toMatchObject({
      couponId: 'coupon-1',
      subscriptionId: 'sub-1',
      plan: 'MONTHLY',
    });
    expect(updates.at(-1)).toMatchObject({ monthlyPriceCents: expect.any(Number) });
    expect(redis.set).toHaveBeenCalled();
    expect(result).toMatchObject({ code: 'MARIA15', appliesTo: 'FULL_CONTRACT' });
  });
});

describe('CouponService.onPaymentSettled', () => {
  it('cupom de primeira cobrança volta ao preço cheio e troca a recorrência do cartão', async () => {
    const { service, updates, gateway } = serviceWith([
      [
        {
          redemption: { id: 'r1' },
          sub: { id: 'sub-1', plan: 'MONTHLY', externalSubscriptionId: 'asaas-sub' },
        },
      ],
    ]);
    await service.onPaymentSettled('sub-1');
    expect(updates[0]).toMatchObject({ restoredAt: expect.any(Date) });
    expect(updates[1]).toMatchObject({ monthlyPriceCents: PLAN_CATALOG.MONTHLY.monthlyCents });
    expect(gateway.updateRecurringValue).toHaveBeenCalledWith(
      'asaas-sub',
      PLAN_CATALOG.MONTHLY.monthlyCents,
    );
  });

  it('sem cupom de primeira cobrança pendente não faz nada', async () => {
    const { service, updates, gateway } = serviceWith([[]]);
    await service.onPaymentSettled('sub-1');
    expect(updates).toHaveLength(0);
    expect(gateway.updateRecurringValue).not.toHaveBeenCalled();
  });
});

describe('CouponService.dropIfUnavailable', () => {
  const row = (coupon: Record<string, unknown>, archivedAt: Date | null = null) => ({
    sub: { id: 'sub-1', plan: 'MONTHLY', userId: USER },
    coupon: { ...COUPON, deletedAt: null, ...coupon },
    archivedAt,
    today: '2026-11-29',
  });

  it.each([
    ['desativado', row({ active: false })],
    ['excluído', row({ deletedAt: new Date() })],
    ['vencido', row({ endsOn: '2026-11-01' })],
    ['de influenciador excluído', row({}, new Date())],
  ])('cupom %s sai antes de cobrar e o preço volta ao de tabela', async (_name, current) => {
    const { service, updates, redis } = serviceWith([[current]]);
    await expect(service.dropIfUnavailable(USER)).resolves.toBe('MARIA15');
    expect(updates[0]).toMatchObject({ removedAt: expect.any(Date) });
    expect(updates[1]).toMatchObject({ monthlyPriceCents: PLAN_CATALOG.MONTHLY.monthlyCents });
    expect(redis.set).toHaveBeenCalled();
  });

  it('cupom ainda válido continua aplicado', async () => {
    const { service, updates } = serviceWith([[row({})]]);
    await expect(service.dropIfUnavailable(USER)).resolves.toBeNull();
    expect(updates).toHaveLength(0);
  });

  it('sem cupom aplicado não faz nada', async () => {
    const { service } = serviceWith([[]]);
    await expect(service.dropIfUnavailable(USER)).resolves.toBeNull();
  });
});
