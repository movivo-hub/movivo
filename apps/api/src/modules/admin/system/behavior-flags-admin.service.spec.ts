import { ZodError } from 'zod';
import {
  behaviorFlagsResponseSchema,
  ControlCenterCapability as Capability,
  CAPABILITIES_BY_ROLE,
  DEFAULT_BEHAVIOR_FLAGS,
  type BehaviorFlags,
} from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { CAPABILITIES_KEY } from '../../auth/capabilities.decorator';
import { STEP_UP_KEY } from '../../auth/step-up.guard';
import { BehaviorFlagsAdminService } from './behavior-flags-admin.service';
import { BehaviorFlagsController } from './behavior-flags.controller';

const ADMIN = { userId: '22222222-2222-4222-8222-222222222222', role: 'ADMIN', jti: 'j' } as const;
const ENGINEERING = { ...ADMIN, role: 'ENGINEERING' } as const;

function setup(current: BehaviorFlags = DEFAULT_BEHAVIOR_FLAGS) {
  const upserts: unknown[] = [];
  const tx = {
    insert: vi.fn(() => ({
      values: (values: unknown) => ({
        onConflictDoUpdate: async (conflict: unknown) => {
          upserts.push({ values, conflict });
        },
      }),
    })),
  };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const reader = { current: vi.fn(async () => current), invalidate: vi.fn() };
  const audit = { append: vi.fn() };
  const service = new BehaviorFlagsAdminService(db as never, reader as never, audit as never);
  return { service, reader, audit, upserts };
}

describe('BehaviorFlagsAdminService.list', () => {
  it('mostra as chaves em vigor no contrato do painel', async () => {
    const { service } = setup();

    const response = behaviorFlagsResponseSchema.parse(await service.list(ADMIN as never));

    expect(response.data.flags).toEqual(DEFAULT_BEHAVIOR_FLAGS);
  });

  it.each([
    [ADMIN, true],
    [ENGINEERING, false],
  ] as const)('libera a troca só para quem pode (%o)', async (actor, canWrite) => {
    const { service } = setup();

    const response = await service.list(actor as never);

    expect(response.data.canWrite).toBe(canWrite);
  });
});

describe('BehaviorFlagsAdminService.update', () => {
  it('grava as chaves enviadas, registra na auditoria e invalida a leitura', async () => {
    const { service, reader, audit, upserts } = setup();

    await service.update(ADMIN as never, { conversationQuality: 'v2' });

    expect(upserts).toHaveLength(1);
    expect(upserts[0]).toMatchObject({
      values: { key: 'conversationQuality', value: 'v2', updatedBy: ADMIN.userId },
    });
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'system.behavior_flags.update',
        changes: { conversationQuality: 'legacy > v2' },
      }),
    );
    expect(reader.invalidate).toHaveBeenCalledTimes(1);
  });

  it('recusa corpo vazio', async () => {
    const { service, upserts } = setup();

    await expect(service.update(ADMIN as never, {})).rejects.toBeInstanceOf(ZodError);
    expect(upserts).toHaveLength(0);
  });

  it('recusa valor que não pertence à chave', async () => {
    const { service, upserts } = setup();

    await expect(
      service.update(ADMIN as never, { conversationContext: 'agent' }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(upserts).toHaveLength(0);
  });

  it('recusa chave desconhecida', async () => {
    const { service } = setup();

    await expect(service.update(ADMIN as never, { outraChave: 'v2' })).rejects.toBeInstanceOf(
      ZodError,
    );
  });
});

describe('BehaviorFlagsController', () => {
  const meta = (key: string, method: 'list' | 'update') =>
    Reflect.getMetadata(
      key,
      BehaviorFlagsController.prototype[method] as (...args: never[]) => unknown,
    ) as unknown;

  it('trocar exige BEHAVIOR_FLAGS_WRITE e reconfirmação; ler só SYSTEM_READ', () => {
    expect(meta(CAPABILITIES_KEY, 'list')).toEqual([Capability.SYSTEM_READ]);
    expect(meta(CAPABILITIES_KEY, 'update')).toEqual([
      Capability.SYSTEM_READ,
      Capability.BEHAVIOR_FLAGS_WRITE,
    ]);
    expect(meta(STEP_UP_KEY, 'update')).toBe(true);
    expect(meta(STEP_UP_KEY, 'list')).toBeUndefined();
  });

  it('só o ADMIN tem a capacidade de trocar as chaves', () => {
    const roles = Object.entries(CAPABILITIES_BY_ROLE)
      .filter(([, capabilities]) => capabilities.includes(Capability.BEHAVIOR_FLAGS_WRITE))
      .map(([role]) => role);

    expect(roles).toEqual(['ADMIN']);
  });

  it('repassa a leitura e a troca ao serviço', async () => {
    const service = { list: vi.fn(async () => 'lista'), update: vi.fn(async () => 'troca') };
    const controller = new BehaviorFlagsController(service as never);

    await expect(controller.list(ADMIN as never)).resolves.toBe('lista');
    await expect(controller.update(ADMIN as never, { conversationEngine: 'agent' })).resolves.toBe(
      'troca',
    );
  });
});
