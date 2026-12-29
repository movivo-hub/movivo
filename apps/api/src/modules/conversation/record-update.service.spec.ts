import { describe, expect, it, vi } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { sessionExecutions } from '../../core/database/schema';
import type { DecisionExecutor } from '../coaching/decision/decision-executor.service';
import type { RecordOperation, RecordUpdateInput } from './record-update-task';
import {
  FOOD_CONTEXT_MESSAGE,
  FOOD_PLAN_REBUILD_MESSAGE,
  FOOD_PLAN_UNCHANGED_MESSAGE,
  leaveOutMessage,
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
    {} as never,
    {} as never,
    {} as never,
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

  it('alergia nova refaz a dieta que tem o alimento e avisa para não comer até lá', async () => {
    const nuts = { type: 'FOOD_ALLERGY', allergen: 'castanhas', severity: 'ALLERGY' } as const;
    const shrimp = { ...nuts, allergen: 'camarão' };
    const plan = { meals: [{ items: [{ name: 'Castanha-de-caju, torrada' }] }] };
    const { service, record } = serviceWith([{ structure: plan }], [nuts, shrimp]);

    const result = await service.handle(USER, 'tenho alergia a castanhas e camarão');

    expect(result.reply).toContain(
      `${FOOD_PLAN_REBUILD_MESSAGE} ${leaveOutMessage(['castanhas', 'camarão'])}`,
    );
    expect(leaveOutMessage(['castanhas', 'camarão'])).toContain('nada com castanhas e camarão');
    expect(record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        payload: { domain: 'FOOD', change: 'não pode comer castanhas' },
      }),
    );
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

describe('RecordUpdateService · alimentação contada na reavaliação', () => {
  it('grava cada item e devolve o que mudou, sem pedir outra dieta além da do novo ciclo', async () => {
    const { service, record } = serviceWith([{ structure: PLAN }], []);
    (service as unknown as Record<string, unknown>).apply = vi.fn(
      async (_user: string, operation: RecordOperation) =>
        operation.type === 'FOOD_PREFERENCE' && operation.food === 'jiló' ? null : 'gravado',
    );
    await expect(
      service.recordFood(USER, [
        { type: 'DIETARY_RESTRICTION', restriction: 'VEGAN', description: null },
        { type: 'FOOD_ALLERGY', allergen: 'camarão', severity: 'ALLERGY' },
        { type: 'FOOD_PREFERENCE', food: 'arroz', value: 'DISLIKES' },
        { type: 'FOOD_PREFERENCE', food: 'aveia', value: 'LIKES' },
        { type: 'FOOD_PREFERENCE', food: 'jiló', value: 'DISLIKES' },
      ]),
    ).resolves.toEqual([
      'passou a seguir alimentação vegana',
      'não pode comer camarão',
      'não come arroz',
      'gosta de aveia',
    ]);
    expect(record).not.toHaveBeenCalled();
  });
});

describe('RecordUpdateService · restrição alimentar', () => {
  const apply = (verdict: string, description: string | null) => {
    const recordConstraint = vi.fn();
    const executor = {
      decideAndRun: vi.fn(
        async (_u: string, _t: string, _p: unknown, run: (tx: unknown) => unknown) => {
          await run('tx');
          return { verdict };
        },
      ),
    };
    const { service } = serviceWith([], []);
    const internals = service as unknown as Record<string, unknown>;
    internals.executor = executor;
    internals.commands = { recordConstraint };
    const real = Object.getPrototypeOf(service) as {
      apply(user: string, operation: RecordOperation, snapshot: unknown): Promise<string | null>;
    };
    const line = real.apply.call(
      service,
      USER,
      { type: 'DIETARY_RESTRICTION', restriction: 'VEGAN', description },
      { input: { today: '2026-11-11' } },
    );
    return { line, recordConstraint };
  };

  it('fica guardada com as palavras do aluno, ou com o nome dela', async () => {
    const plain = apply('EXECUTE', null);
    await expect(plain.line).resolves.toBe('Registrei a sua restrição: alimentação vegana');
    expect(plain.recordConstraint).toHaveBeenCalledWith(
      'tx',
      USER,
      {
        type: 'RECORD_CONSTRAINT',
        constraint: { kind: 'DIETARY_RESTRICTION', restriction: 'VEGAN' },
      },
      '2026-11-11',
    );
    await expect(apply('EXECUTE', 'vegana, sem mel').line).resolves.toBe(
      'Registrei a sua restrição: vegana, sem mel',
    );
  });

  it('decisão que não executa não diz que registrou', async () => {
    await expect(apply('ESCALATE', null).line).resolves.toBeNull();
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

const internalsOf = (service: RecordUpdateService) => service as unknown as Record<string, unknown>;

describe('RecordUpdateService · treino contado e check-in', () => {
  const NOW = new Date('2026-12-22T15:00:00Z');
  const told = {
    id: 'contado',
    date: '2026-12-22',
    modality: 'RUNNING',
    rpe: null,
    durationMinutes: 30,
    source: 'WHATSAPP_TEXT',
    title: null,
  };

  function setup(
    operations: RecordOperation[],
    removed = true,
    verdict = 'EXECUTE',
    consented = true,
  ) {
    const { db } = fakeTransaction([
      [sessionExecutions, [told, { ...told, id: 'do-link', source: 'LINK' }]],
    ]);
    const inputs: RecordUpdateInput[] = [];
    const remove = vi.fn(async () => removed);
    const drop = vi.fn(async () => undefined);
    const addAllergy = vi.fn(async () => consented);
    const recordPreference = vi.fn(async () => undefined);
    const decideAndRun = vi.fn(
      async (...[, , , run]: Parameters<DecisionExecutor['decideAndRun']>) => {
        if (verdict === 'EXECUTE') await run({} as never, {} as never);
        return { verdict };
      },
    );
    const service = new RecordUpdateService(
      db,
      {
        run: async (_task: unknown, given: RecordUpdateInput) => {
          inputs.push(given);
          return { output: { operations, clarification: null, unsupported: null } };
        },
      } as never,
      { read: async () => ({ slices: { identity: { timezone: 'America/Sao_Paulo' } } }) } as never,
      {} as never,
      { decideAndRun } as never,
      { recordPreference } as never,
      { getById: () => null } as never,
      {} as never,
      { remove } as never,
      { drop } as never,
      { add: addAllergy } as never,
      { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() } as never,
    );
    return { service, inputs, remove, drop, recordPreference, addAllergy };
  }

  it.each([
    ['ALLERGY', 'Alergia a camarão: anotada'],
    ['INTOLERANCE', 'Intolerância a camarão: anotada'],
  ] as const)('alergia contada na conversa entra na ficha (%s)', async (severity, line) => {
    const { service, addAllergy, recordPreference } = setup([
      { type: 'FOOD_ALLERGY', allergen: 'camarão', severity },
    ]);
    internalsOf(service).requestFoodRebuild = vi.fn(async () => null);
    expect((await service.handle(USER, 'tenho alergia a camarão', NOW)).reply).toContain(line);
    expect(addAllergy).toHaveBeenCalledWith(USER, { allergen: 'camarão', severity });
    expect(recordPreference).not.toHaveBeenCalled();
  });

  it('sem autorização de saúde, o alimento sai como o que ele não come', async () => {
    const allergy = { type: 'FOOD_ALLERGY', allergen: 'camarão', severity: 'ALLERGY' } as const;
    const { service, recordPreference } = setup([allergy], true, 'EXECUTE', false);
    internalsOf(service).requestFoodRebuild = vi.fn(async () => null);
    expect((await service.handle(USER, 'tenho alergia a camarão', NOW)).reply).toContain(
      'Anotei que você não come camarão',
    );
    expect((recordPreference.mock.calls as unknown[][])[0]?.[2]).toMatchObject({
      key: 'food:camarao',
      value: 'DISLIKES',
    });
    const refused = setup([allergy], true, 'REVIEW', false);
    expect((await refused.service.handle(USER, 'tenho alergia', NOW)).status).toBe('ASKED');
  });

  it('apaga o treino que ele contou por engano e sabe qual veio da conversa', async () => {
    const { service, inputs, remove } = setup([{ type: 'WORKOUT_REMOVE', workoutRef: 'T1' }]);
    const result = await service.handle(USER, 'não corri hoje, pode apagar', NOW);
    expect(inputs[0]?.workouts.map(({ toldInChat }) => toldInChat)).toEqual([true, false]);
    expect(remove).toHaveBeenCalledWith(USER, 'contado');
    expect(result).toMatchObject({
      status: 'EXECUTED',
      reply: 'Pronto, atualizei:\n- Treino de 22/12: apaguei o registro',
    });
  });

  it('guarda o pedido de menos mensagens e de deixar a alimentação de fora', async () => {
    const { service, drop, recordPreference } = setup([
      { type: 'CONTACT_PREFERENCE', messages: 'FEWER', nutrition: 'OFF' },
    ]);
    const result = await service.handle(USER, 'menos mensagens e nada de dieta', NOW);
    const saved = recordPreference.mock.calls.map((call) => (call as unknown[])[2]);
    expect(saved).toEqual([
      expect.objectContaining({ domain: 'COMMUNICATION', key: 'message_volume', value: 'FEWER' }),
      expect.objectContaining({
        domain: 'COMMUNICATION',
        key: 'nutrition_follow_up',
        value: 'OFF',
      }),
    ]);
    expect(drop).toHaveBeenCalledWith(USER, 'NUTRITION');
    expect(result.reply).toMatch(/menos mensagens.*Não pergunto mais sobre a sua alimentação/s);
  });

  it('voltar a acompanhar a alimentação não mexe no resto; sem autorização, nada é prometido', async () => {
    const back: RecordOperation = { type: 'CONTACT_PREFERENCE', nutrition: 'ON' };
    const { service, drop } = setup([back]);
    expect((await service.handle(USER, 'pode voltar com a dieta', NOW)).reply).toBe(
      'Pronto, atualizei:\n- Volto a acompanhar a sua alimentação com você',
    );
    expect(drop).not.toHaveBeenCalled();
    const refused = setup([back], true, 'REVIEW');
    expect((await refused.service.handle(USER, 'pode voltar', NOW)).status).toBe('ASKED');
  });

  it('o que não dá para apagar não é contado como feito', async () => {
    const unknown = setup([{ type: 'WORKOUT_REMOVE', workoutRef: 'T9' }]);
    expect((await unknown.service.handle(USER, 'apaga', NOW)).status).toBe('ASKED');
    expect(unknown.remove).not.toHaveBeenCalled();
    const kept = setup([{ type: 'WORKOUT_REMOVE', workoutRef: 'T2' }], false);
    expect((await kept.service.handle(USER, 'apaga', NOW)).status).toBe('ASKED');
  });

  it('confirma o check-in com a tranquilidade que ele respondeu', async () => {
    const { service } = setup([
      { type: 'DAILY_CHECKIN', date: '2026-12-22', energy: 3, stress: 1 },
    ]);
    const { reply } = await service.handle(USER, 'minha tranquilidade é 5 e energia 3', NOW);
    expect(reply).toContain('Check-in de 22/12: disposição 3, tranquilidade 5');
  });
});
