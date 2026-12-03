import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { ExceptionsSandboxController } from './exceptions-sandbox.controller';

const ACTOR = '687fff6b-3d5d-49bf-9c71-4918b714e3ac';

function controllerWith(prefix: string | null, rows: unknown[]) {
  const config = { whatsappSandboxPrefix: prefix, evolution: { webhookToken: 'segredo' } };
  const db = {
    runAsSystem: vi.fn(async () => rows),
  };
  const exceptions = {
    approve: vi.fn(async (_u: unknown, id: string) => ({ id, command: 'PUBLISH' })),
    resolve: vi.fn(async (_u: unknown, _id: string, _note: string) => undefined),
  };
  return {
    exceptions,
    controller: new ExceptionsSandboxController(config as never, db as never, exceptions as never),
  };
}

describe('aprovação da Fila no sandbox', () => {
  it('sem sandbox a rota não existe; token errado é recusado', async () => {
    await expect(
      controllerWith(null, []).controller.approvePending({ actorId: ACTOR }, 'segredo'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      controllerWith('5511900000', []).controller.approvePending({ actorId: ACTOR }, 'outro'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('aprova só casos com proposta de alunos do sandbox, em nome do profissional', async () => {
    const { controller, exceptions } = controllerWith('5511900000', [
      { id: 'c1', kind: 'PROTOCOL_REVIEW', subject: { proposalId: 'p1' }, phone: '+5511900000001' },
      { id: 'c2', kind: 'PROTOCOL_REVIEW', subject: { proposalId: 'p2' }, phone: '+5511987654321' },
      { id: 'c3', kind: 'SAFETY', subject: { safetyEventId: 's1' }, phone: '+5511900000002' },
    ]);
    const result = await controller.approvePending({ actorId: ACTOR }, 'segredo');
    expect(result.approved).toEqual([{ id: 'c1', kind: 'PROTOCOL_REVIEW', command: 'PUBLISH' }]);
    expect(exceptions.approve).toHaveBeenCalledTimes(1);
    expect(exceptions.approve.mock.calls[0]?.[0]).toMatchObject({ userId: ACTOR });
  });

  it('encerra só as falhas de geração de alunos do sandbox (e, se pedido, só dos alunos dados)', async () => {
    const U1 = '11111111-1111-4111-8111-111111111111';
    const U2 = '22222222-2222-4222-8222-222222222222';
    const { controller, exceptions } = controllerWith('5511900000', [
      { id: 'f1', userId: U1, phone: '+5511900000006' },
      { id: 'f2', userId: U2, phone: '+5511900000008' },
      { id: 'f3', userId: U1, phone: '+5511987654321' },
    ]);
    const all = await controller.resolveFailures({ actorId: ACTOR }, 'segredo');
    expect(all.resolved).toEqual(['f1', 'f2']);
    exceptions.resolve.mockClear();
    const one = await controller.resolveFailures({ actorId: ACTOR, userIds: [U2] }, 'segredo');
    expect(one.resolved).toEqual(['f2']);
    expect(exceptions.resolve.mock.calls[0]?.[0]).toMatchObject({ userId: ACTOR, role: 'ADMIN' });
    await expect(
      controllerWith(null, []).controller.resolveFailures({ actorId: ACTOR }, 'segredo'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
