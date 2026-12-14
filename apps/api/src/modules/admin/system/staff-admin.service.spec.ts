import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ControlCenterCapability as Capability, CAPABILITIES_BY_ROLE } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { CAPABILITIES_KEY } from '../../auth/capabilities.decorator';
import { STEP_UP_KEY } from '../../auth/step-up.guard';
import { StaffAdminController } from './staff-admin.controller';
import { StaffAdminService } from './staff-admin.service';

const ADMIN = { userId: '11111111-1111-4111-8111-111111111111', role: 'ADMIN', jti: 'j' } as const;
const OTHER = '22222222-2222-4222-8222-222222222222';

function chain(rows: unknown[]) {
  const value: Record<string, unknown> = {};
  for (const name of ['from', 'where', 'orderBy', 'groupBy', 'leftJoin']) value[name] = () => value;
  value.limit = () => Promise.resolve(rows);
  value.then = (resolve: (v: unknown[]) => unknown) => Promise.resolve(rows).then(resolve);
  return value;
}

function setup({ selects = [] as unknown[][], emailConfigured = false } = {}) {
  const queue = [...selects];
  const updates: unknown[] = [];
  const inserted: unknown[] = [];
  const tx = {
    select: vi.fn(() => chain(queue.shift() ?? [])),
    insert: vi.fn(() => ({
      values: (values: unknown) => {
        inserted.push(values);
        return { returning: async () => [{ id: OTHER }] };
      },
    })),
    update: vi.fn(() => ({
      set: (values: unknown) => {
        updates.push(values);
        const result = Promise.resolve([{ id: OTHER }]);
        return { where: () => Object.assign(result, { returning: () => result }) };
      },
    })),
  };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const store = new Map<string, string>();
  const redis = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => store.set(key, value)),
    del: vi.fn(async (key: string) => store.delete(key)),
  };
  const keys = { global: (...parts: string[]) => parts.join(':') };
  const email = {
    configured: emailConfigured,
    send: vi.fn(async () => ({ ok: true, providerMessageId: null })),
  };
  const service = new StaffAdminService(
    db as never,
    { siteUrl: 'https://movivo.com.br' } as never,
    { hash: vi.fn(async (value: string) => `hash:${value.length}`) } as never,
    { reset: vi.fn(async () => true) } as never,
    { append: vi.fn() } as never,
    email as never,
    redis as never,
    keys as never,
  );
  return { service, updates, inserted, store, email };
}

const member = (over: object = {}) => ({
  id: OTHER,
  name: 'Ana',
  email: 'ana@movivo.test',
  role: 'MARKETING',
  status: 'ACTIVE',
  ...over,
});

describe('convite', () => {
  it('cria conta INVITED com senha inutilizável e devolve o link uma vez (sem e-mail)', async () => {
    const { service, inserted, store } = setup({ selects: [[]] });
    const result = await service.invite(ADMIN as never, {
      name: 'Ana Souza',
      email: 'Ana@Movivo.test',
      phone: '+55 (11) 91234-5678',
      role: 'MARKETING',
    });
    expect(inserted[0]).toMatchObject({
      email: 'ana@movivo.test',
      phoneNumber: '5511912345678',
      status: 'INVITED',
    });
    expect(result.data.inviteLink).toMatch(/^https:\/\/movivo\.com\.br\/convite\/[\w-]{40,}$/);
    const token = result.data.inviteLink?.split('/').pop() ?? '';
    expect([...store.keys()].some((key) => key.includes(token))).toBe(false);
  });

  it('com e-mail configurado, envia e não mostra o link', async () => {
    const { service, email } = setup({ selects: [[]], emailConfigured: true });
    const result = await service.invite(ADMIN as never, {
      name: 'Ana',
      email: 'ana@movivo.test',
      phone: '5511912345678',
      role: 'FINANCE',
    });
    expect(email.send).toHaveBeenCalled();
    expect(result.data.inviteLink).toBeNull();
  });

  it('e-mail ou telefone repetido é recusado', async () => {
    const { service } = setup({ selects: [[{ id: OTHER }]] });
    await expect(
      service.invite(ADMIN as never, {
        name: 'Ana',
        email: 'a@b.co',
        phone: '5511912345678',
        role: 'ADMIN',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('aceitar cria a senha, ativa e queima o token', async () => {
    const { service, store, updates } = setup({ selects: [[]] });
    const invited = await service.invite(ADMIN as never, {
      name: 'Ana',
      email: 'ana@movivo.test',
      phone: '5511912345678',
      role: 'MARKETING',
    });
    const token = invited.data.inviteLink?.split('/').pop() ?? '';
    await service.acceptInvite({ token, password: 'senhaforte123' });
    expect(updates.at(-1)).toMatchObject({ status: 'ACTIVE', passwordHash: 'hash:13' });
    expect([...store.keys()].filter((key) => key.startsWith('staff-invite:'))).toEqual([]);
    await expect(service.acceptInvite({ token, password: 'senhaforte123' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('senha fraca é recusada', async () => {
    const { service } = setup();
    await expect(
      service.acceptInvite({ token: 'x'.repeat(40), password: 'curta' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('travas', () => {
  it('não mexe no próprio papel nem desativa a si mesmo', async () => {
    const { service } = setup();
    await expect(
      service.changeRole(ADMIN as never, ADMIN.userId, { role: 'SUPPORT' }),
    ).rejects.toThrow(/próprio papel/);
    await expect(service.setActive(ADMIN as never, ADMIN.userId, false)).rejects.toThrow(
      /própria conta/,
    );
  });

  it('não rebaixa nem desativa o último ADMIN ativo', async () => {
    const { service } = setup({ selects: [[member({ role: 'ADMIN' })], [{ total: 0 }]] });
    await expect(service.changeRole(ADMIN as never, OTHER, { role: 'SUPPORT' })).rejects.toThrow(
      /pelo menos um ADMIN/,
    );
  });

  it('desativar derruba as sessões', async () => {
    const { service, updates } = setup({ selects: [[member()]] });
    await service.setActive(ADMIN as never, OTHER, false);
    expect(updates).toEqual([{ status: 'INACTIVE' }, { revokedAt: expect.any(Date) }]);
  });

  it('reativar quem nunca aceitou o convite volta para INVITED e libera o reenvio', async () => {
    const { service, updates, store, email } = setup({
      selects: [
        [member({ status: 'INACTIVE', mfaEnabledAt: null })],
        [],
        [member({ status: 'INVITED' })],
      ],
      emailConfigured: true,
    });
    const result = await service.setActive(ADMIN as never, OTHER, true);
    expect(updates).toEqual([{ status: 'INVITED' }]);
    expect(result.data.message).toMatch(/Reenviar convite/);
    await service.resendInvite(ADMIN as never, OTHER);
    expect(email.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'ana@movivo.test' }));
    expect([...store.keys()].some((key) => key.startsWith('staff-invite:'))).toBe(true);
  });

  it('reativar quem já aceitou o convite volta para ACTIVE', async () => {
    const { service, updates } = setup({
      selects: [[member({ status: 'INACTIVE', mfaEnabledAt: null })], [{ id: 1 }]],
    });
    const result = await service.setActive(ADMIN as never, OTHER, true);
    expect(updates).toEqual([{ status: 'ACTIVE' }]);
    expect(result.data.message).toBe('Conta reativada.');
  });

  it('reativar quem já usa o autenticador volta para ACTIVE sem consultar o convite', async () => {
    const { service, updates } = setup({
      selects: [[member({ status: 'INACTIVE', mfaEnabledAt: new Date() })]],
    });
    await service.setActive(ADMIN as never, OTHER, true);
    expect(updates).toEqual([{ status: 'ACTIVE' }]);
  });

  it('mudar papel derruba as sessões', async () => {
    const { service, updates } = setup({ selects: [[member()]] });
    await service.changeRole(ADMIN as never, OTHER, { role: 'FINANCE' });
    expect(updates).toEqual([{ role: 'FINANCE' }, { revokedAt: expect.any(Date) }]);
  });
});

describe('RBAC', () => {
  it('toda escrita exige STAFF_MANAGE e reconfirmação; só ADMIN tem STAFF_MANAGE', () => {
    for (const method of [
      'invite',
      'changeRole',
      'activate',
      'deactivate',
      'resetMfa',
      'revokeSessions',
    ] as const) {
      const handler = StaffAdminController.prototype[method] as (...args: never[]) => unknown;
      expect(Reflect.getMetadata(CAPABILITIES_KEY, handler)).toEqual([Capability.STAFF_MANAGE]);
      expect(Reflect.getMetadata(STEP_UP_KEY, handler)).toBe(true);
    }
    for (const [role, granted] of Object.entries(CAPABILITIES_BY_ROLE)) {
      expect(granted.includes(Capability.STAFF_MANAGE)).toBe(role === 'ADMIN');
      expect(granted.includes(Capability.SYSTEM_SECRETS_WRITE)).toBe(role === 'ADMIN');
      expect(granted.includes(Capability.SYSTEM_DEPLOY)).toBe(role === 'ADMIN');
    }
  });
});
