import { describe, expect, it, vi } from 'vitest';

import { PlanGenerationService } from './plan-generation.service';

type EventRow = { id: string; payload: Record<string, unknown>; occurredAt: Date };

function setup(rows: EventRow[]) {
  const tx = {
    select: () => {
      const chain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: () => Promise.resolve(rows),
      };
      return chain;
    },
  };
  const db = { runAsSystem: <T>(work: (t: typeof tx) => Promise<T>) => work(tx) };
  const unused = {} as never;
  const service = new PlanGenerationService(
    db as never,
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
  const adjust = vi
    .spyOn(service as unknown as { adjust: (...args: unknown[]) => unknown }, 'adjust')
    .mockResolvedValue({ status: 'PENDING_REVIEW', exceptionCaseIds: ['caso'] });
  return { service, adjust };
}

const at = (minutesAgo: number) => new Date(Date.UTC(2026, 11, 4, 20, 0) - minutesAgo * 60_000);
const now = at(0);

describe('PlanGenerationService.regenerateNutritionForFood', () => {
  it('refaz só a dieta com todas as mudanças recentes, da mais antiga para a mais nova', async () => {
    const { service, adjust } = setup([
      {
        id: 'evt-2',
        payload: { domain: 'FOOD', change: 'passou a seguir sem lactose' },
        occurredAt: at(3),
      },
      { id: 'evt-1', payload: { domain: 'FOOD', change: 'não come peixe' }, occurredAt: at(5) },
      { id: 'evt-0', payload: { domain: 'FOOD', change: 'não come ovo' }, occurredAt: at(300) },
    ]);
    const result = await service.regenerateNutritionForFood('aluno-1', 'evt-2', { now });
    expect(result.status).toBe('PENDING_REVIEW');
    expect(adjust).toHaveBeenCalledTimes(1);
    const [userId, domain, instruction, options] = adjust.mock.calls[0] as [
      string,
      string,
      string,
      { triggerEventId: string },
    ];
    expect(userId).toBe('aluno-1');
    expect(domain).toBe('NUTRITION');
    expect(instruction).toContain('não come peixe; passou a seguir sem lactose');
    expect(instruction).not.toContain('ovo');
    expect(options.triggerEventId).toBe('evt-2');
  });

  it('evento já superado por um mais novo não refaz (o job do mais novo cobre os dois)', async () => {
    const { service, adjust } = setup([
      { id: 'evt-2', payload: { domain: 'FOOD', change: 'não come peixe' }, occurredAt: at(1) },
      { id: 'evt-1', payload: { domain: 'FOOD', change: 'não come ovo' }, occurredAt: at(2) },
    ]);
    const result = await service.regenerateNutritionForFood('aluno-1', 'evt-1', { now });
    expect(result).toEqual({ status: 'SKIPPED', reason: 'NO_ADJUSTMENT' });
    expect(adjust).not.toHaveBeenCalled();
  });
});
