import { describe, expect, it, vi } from 'vitest';

import { domainEvents } from '../../core/database/schema';
import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { PlanGenerationService } from './plan-generation.service';

function setup() {
  const { db } = fakeTransaction([
    [
      domainEvents,
      [
        { id: 'evt-2', payload: { instruction: 'Blocos de 3 semanas por ênfase.' } },
        { id: 'evt-1', payload: { instruction: 'Quatro dias por semana.' } },
      ],
    ],
  ]);
  const unused = {} as never;
  const service = new PlanGenerationService(
    db,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    { setContext: vi.fn() } as never,
  );
  const generate = vi
    .spyOn(service, 'generate')
    .mockResolvedValue({ status: 'PENDING_REVIEW', exceptionCaseIds: ['caso'] });
  return { service, generate };
}

describe('PlanGenerationService.regenerateForRoutine', () => {
  it('o pedido mais novo refaz o plano com todos os que ainda não foram entregues', async () => {
    const { service, generate } = setup();
    expect((await service.regenerateForRoutine('aluno', 'evt-2')).status).toBe('PENDING_REVIEW');
    expect(generate).toHaveBeenCalledTimes(1);
    const notes = generate.mock.calls[0]?.[1]?.renewal?.notes ?? [];
    expect(notes[0]).toContain('Quatro dias por semana.');
    expect(notes[0]).toContain('Blocos de 3 semanas por ênfase.');
  });

  it('pedido já superado por outro não gera uma versão só dele', async () => {
    const { service, generate } = setup();
    expect(await service.regenerateForRoutine('aluno', 'evt-1')).toEqual({
      status: 'SKIPPED',
      reason: 'NO_ADJUSTMENT',
    });
    expect(generate).not.toHaveBeenCalled();
  });
});
