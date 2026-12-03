import { couponsResponseSchema } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import type { AppConfigService } from '../../../core/config';
import { CouponsAdminService } from './coupons-admin.service';

const ACTOR = { userId: '99999999-9999-4999-8999-999999999999', role: 'ADMIN', jti: 'j' } as const;

function chain(rows: unknown[]) {
  const value: Record<string, unknown> = {};
  for (const name of ['from', 'innerJoin', 'leftJoin', 'where', 'orderBy'])
    value[name] = () => value;
  value.limit = () => Promise.resolve(rows);
  value.then = (resolve: (v: unknown[]) => unknown) => Promise.resolve(rows).then(resolve);
  return value;
}

function setup(selects: unknown[][] = [], executes: unknown[][] = []) {
  const selectQueue = [...selects];
  const executeQueue = [...executes];
  const inserted: unknown[] = [];
  const updated: unknown[] = [];
  const deleted: unknown[] = [];
  const tx = {
    select: vi.fn(() => chain(selectQueue.shift() ?? [])),
    execute: vi.fn(async () => executeQueue.shift() ?? []),
    insert: vi.fn(() => ({
      values: (values: unknown) => {
        inserted.push(values);
        const result = Promise.resolve([{ id: '22222222-2222-4222-8222-222222222222' }]);
        return Object.assign(result, { returning: () => result });
      },
    })),
    update: vi.fn(() => ({
      set: (values: unknown) => {
        updated.push(values);
        return { where: () => Promise.resolve() };
      },
    })),
    delete: vi.fn(() => ({
      where: () => {
        deleted.push(true);
        return Promise.resolve();
      },
    })),
  };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const audit = { append: vi.fn() };
  const config = { siteUrl: 'https://movivo.com.br' } as unknown as AppConfigService;
  return {
    service: new CouponsAdminService(db as never, audit as never, config),
    inserted,
    updated,
    deleted,
    audit,
  };
}

const COUPON_ROW = {
  id: '11111111-1111-4111-8111-111111111111',
  influencerId: null,
  label: 'Black Friday 2026',
  code: 'BLACK20',
  discountType: 'PERCENT',
  discountValue: 2000,
  appliesTo: 'FIRST_CHARGE',
  plans: null,
  startsOn: null,
  endsOn: null,
  maxRedemptions: null,
  active: true,
  createdAt: new Date('2026-11-01T12:00:00Z'),
};

describe('CouponsAdminService', () => {
  it('lista cupom da marca sem influenciador, com usos e desconto concedido', async () => {
    const { service } = setup(
      [[{ coupon: COUPON_ROW, influencerName: null }], []],
      [[{ coupon_id: COUPON_ROW.id, redemptions: 14, discount: '22000', revenue: '90000' }]],
    );
    const response = await service.list();
    expect(response.data.coupons[0]).toMatchObject({
      code: 'BLACK20',
      label: 'Black Friday 2026',
      influencerId: null,
      discountValue: 20,
      redemptions: 14,
      discountGivenCents: 22_000,
    });
    expect(response.data.totals).toEqual({
      active: 1,
      redemptions: 14,
      revenueCents: 90_000,
      discountGivenCents: 22_000,
    });
    expect(couponsResponseSchema.safeParse(response).success).toBe(true);
  });

  it('cria cupom da marca com influenciador nulo', async () => {
    const { service, inserted, audit } = setup();
    await service.create(ACTOR as never, {
      code: 'natal10',
      label: 'Natal',
      discountType: 'PERCENT',
      discountValue: 10,
      appliesTo: 'FULL_CONTRACT',
      influencerId: null,
    });
    expect(inserted[0]).toMatchObject({
      code: 'NATAL10',
      label: 'Natal',
      influencerId: null,
      discountValue: 1000,
    });
    expect(audit.append).toHaveBeenCalled();
  });

  it('recusa dono que não é influenciador ativo', async () => {
    const { service } = setup([[]]);
    await expect(
      service.create(ACTOR as never, {
        code: 'MARIA15',
        discountType: 'PERCENT',
        discountValue: 15,
        appliesTo: 'FULL_CONTRACT',
        influencerId: '33333333-3333-4333-8333-333333333333',
      }),
    ).rejects.toThrow('Influenciador não encontrado.');
  });

  it('desativa e ativa o cupom, com auditoria', async () => {
    const off = setup([[COUPON_ROW]]);
    await off.service.setActive(ACTOR as never, COUPON_ROW.id, false);
    expect(off.updated[0]).toEqual({ active: false });
    expect(off.audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'marketing.coupon.deactivate' }),
    );
    const on = setup([[COUPON_ROW]]);
    await on.service.setActive(ACTOR as never, COUPON_ROW.id, true);
    expect(on.updated[0]).toEqual({ active: true });
  });

  it('não reativa cupom de influenciador excluído', async () => {
    const { service } = setup([
      [{ ...COUPON_ROW, influencerId: '33333333-3333-4333-8333-333333333333' }],
      [{ name: 'Teste Parceira Fit', archivedAt: new Date() }],
    ]);
    await expect(service.setActive(ACTOR as never, COUPON_ROW.id, true)).rejects.toThrow(
      'Este cupom é do influenciador Teste Parceira Fit, que foi excluído. Para usar de novo, edite o cupom e escolha "Movivo" como dono.',
    );
  });

  it('exclui de vez o cupom nunca usado', async () => {
    const { service, deleted, updated } = setup([[COUPON_ROW], [{ total: 0 }]]);
    await service.remove(ACTOR as never, COUPON_ROW.id);
    expect(deleted).toHaveLength(1);
    expect(updated).toHaveLength(0);
  });

  it('cupom já usado é arquivado: sai da lista e do checkout, histórico fica', async () => {
    const { service, deleted, updated, audit } = setup([[COUPON_ROW], [{ total: 3 }]]);
    await service.remove(ACTOR as never, COUPON_ROW.id);
    expect(deleted).toHaveLength(0);
    expect(updated[0]).toMatchObject({ active: false, deletedAt: expect.any(Date) });
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ changes: { code: 'BLACK20', keptHistory: true } }),
    );
  });

  it('cupom já excluído não é encontrado', async () => {
    const { service } = setup([[]]);
    await expect(service.remove(ACTOR as never, COUPON_ROW.id)).rejects.toThrow(
      'Cupom não encontrado.',
    );
  });

  it('editar cupom de influenciador excluído mantém o dono sem exigir que esteja ativo', async () => {
    const owner = '33333333-3333-4333-8333-333333333333';
    const { service, updated } = setup([[{ ...COUPON_ROW, influencerId: owner }]]);
    await service.update(ACTOR as never, COUPON_ROW.id, {
      code: 'BLACK20',
      discountType: 'PERCENT',
      discountValue: 25,
      appliesTo: 'FULL_CONTRACT',
      influencerId: owner,
    });
    expect(updated[0]).toMatchObject({ influencerId: owner, discountValue: 2500 });
  });
});
