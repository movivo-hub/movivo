import { describe, expect, it, vi } from 'vitest';

import type { RecordOperation } from './record-update-task';
import {
  FOOD_CONTEXT_MESSAGE,
  FOOD_PLAN_REBUILD_MESSAGE,
  FOOD_PLAN_UNCHANGED_MESSAGE,
  RecordUpdateService,
} from './record-update.service';

const USER = '22222222-2222-4222-8222-222222222222';
const PLAN = { meals: [{ items: [{ name: 'Arroz branco cozido' }] }] };

function serviceWith(plans: unknown[], operations: RecordOperation[]) {
  const query: Record<string, unknown> = {};
  for (const step of ['select', 'from', 'where']) query[step] = vi.fn(() => query);
  query.limit = vi.fn(() => Promise.resolve(plans));
  const record = vi.fn().mockResolvedValue(undefined);
  const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() };
  const service = new RecordUpdateService(
    {
      runAsUser: vi.fn((_u: string, _r: string, run: (tx: unknown) => unknown) => run(query)),
    } as never,
    {
      run: vi.fn().mockResolvedValue({
        output: { operations, clarification: null, unsupported: null },
      }),
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { record } as never,
    logger as never,
  );
  const internals = service as unknown as Record<string, unknown>;
  internals.snapshot = vi.fn().mockResolvedValue({
    input: {},
    executionIds: new Map(),
    weightIds: new Map(),
  });
  internals.apply = vi.fn((_user: string, operation: RecordOperation) =>
    Promise.resolve(operation.type === 'WEIGHT' ? null : `registro ${operation.type}`),
  );
  return { service, record, logger };
}

describe('RecordUpdateService · mudança na alimentação pelo chat', () => {
  it('restrição nova pede para refazer o plano alimentar ativo', async () => {
    const { service, record, logger } = serviceWith(
      [{ structure: PLAN }],
      [{ type: 'DIETARY_RESTRICTION', restriction: 'VEGAN', description: null }],
    );

    const result = await service.handle(USER, 'virei vegano');

    expect(result.status).toBe('EXECUTED');
    expect(result.reply).toContain(FOOD_PLAN_REBUILD_MESSAGE);
    expect(record).toHaveBeenCalledWith(expect.anything(), {
      userId: USER,
      type: 'PreferenceObserved',
      payload: { domain: expect.any(String), change: 'passou a seguir alimentação vegana' },
    });
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'nutrition_rebuild_requested_by_food_change', changes: 1 }),
      expect.any(String),
    );
  });

  it('alimento que o plano não tem mantém o plano e avisa o aluno', async () => {
    const { service, record } = serviceWith(
      [{ structure: PLAN }],
      [{ type: 'FOOD_PREFERENCE', food: 'jiló', value: 'DISLIKES' }],
    );

    const result = await service.handle(USER, 'não como jiló');

    expect(result.reply).toContain(FOOD_PLAN_UNCHANGED_MESSAGE);
    expect(record).not.toHaveBeenCalled();
  });

  it('sem plano alimentar ativo, a mudança vale para os próximos', async () => {
    const { service, record } = serviceWith(
      [],
      [
        { type: 'FOOD_PREFERENCE', food: 'arroz', value: 'DISLIKES' },
        { type: 'WEIGHT', weightRef: null, valueKg: 80 } as unknown as RecordOperation,
      ],
    );

    const result = await service.handle(USER, 'não como arroz');

    expect(result.reply).toContain(FOOD_CONTEXT_MESSAGE);
    expect(record).not.toHaveBeenCalled();
  });

  it('gosto por um alimento não mexe no plano atual', async () => {
    const { service } = serviceWith(
      [{ structure: PLAN }],
      [{ type: 'FOOD_PREFERENCE', food: 'arroz', value: 'LIKES' }],
    );

    const result = await service.handle(USER, 'adoro arroz');

    expect(result.reply).toContain(FOOD_CONTEXT_MESSAGE);
  });
});

describe('RecordUpdateService · peso de hoje', () => {
  it.each([
    ['2026-11-11', 'P1'],
    ['2026-11-04', null],
  ])('último peso em %s: referência %s', async (date, weightRef) => {
    const { service } = serviceWith([], []);
    const internals = service as unknown as Record<string, unknown>;
    internals.snapshot = vi.fn(async () => ({
      input: { today: '2026-11-11', weights: [{ ref: 'P1', date, kg: 83 }] },
    }));
    internals.apply = vi.fn(async () => 'Peso de hoje: 82 kg');
    expect(await service.recordWeight(USER, 82)).toEqual({
      status: 'EXECUTED',
      reply: 'Peso de hoje: 82 kg',
    });
    expect(internals.apply).toHaveBeenCalledWith(
      USER,
      { type: 'WEIGHT', kg: 82, weightRef },
      expect.anything(),
    );
  });
});
