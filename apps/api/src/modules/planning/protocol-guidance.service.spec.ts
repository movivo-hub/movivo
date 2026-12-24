import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import {
  guidanceNote,
  ProtocolGuidanceService,
  type ComposedGuidance,
} from './protocol-guidance.service';

function fakeTx(selects: unknown[][]) {
  const calls = { updates: [] as unknown[], inserts: [] as unknown[] };
  const chain = (rows: unknown[]) => {
    const query: Record<string, unknown> = {};
    for (const method of ['from', 'where', 'orderBy', 'limit']) query[method] = () => query;
    query.then = (resolve: (value: unknown) => unknown) => resolve(rows);
    return query;
  };
  const tx = {
    select: () => chain(selects.shift() ?? []),
    update: () => ({
      set: (values: unknown) => {
        calls.updates.push(values);
        return { where: () => Promise.resolve() };
      },
    }),
    insert: () => ({
      values: (values: unknown) => {
        calls.inserts.push(values);
        return {
          onConflictDoUpdate: () => ({ returning: () => Promise.resolve([{ id: 'lacuna' }]) }),
          then: (resolve: (value: unknown) => unknown) => resolve(undefined),
        };
      },
    }),
  };
  return { tx, calls };
}

function build(options: {
  enabled?: boolean;
  selects?: unknown[][];
  outputs?: unknown[];
  evidence?: (query: string) => unknown[];
  failWith?: Error;
  engine?: 'routes' | 'agent';
}) {
  const { tx, calls } = fakeTx(options.selects ?? []);
  const db = { runAsSystem: <T>(work: (t: typeof tx) => Promise<T>) => work(tx) };
  const outputs = [...(options.outputs ?? [])];
  const runner = {
    run: vi.fn(async (_task: unknown, _input: unknown, context: { sources: never }) => {
      const sources = context.sources as {
        methodology: (d: string[]) => Promise<unknown>;
        state: (s: string[]) => Promise<unknown>;
      };
      await sources.methodology([]);
      await sources.state(['safety']);
      if (options.failWith) throw options.failWith;
      return { output: outputs.shift() };
    }),
  };
  const retrieval = {
    enabled: options.enabled ?? true,
    evidenceFor: vi.fn(async (query: string) => options.evidence?.(query) ?? []),
  };
  const stateReader = { read: vi.fn().mockResolvedValue({ slices: {}, version: 1 }) };
  const methodology = { render: vi.fn().mockResolvedValue({ text: '', versions: {} }) };
  const service = new ProtocolGuidanceService(
    db as never,
    runner as never,
    retrieval as never,
    stateReader as never,
    methodology as never,
    {
      current: async () => ({
        ...DEFAULT_BEHAVIOR_FLAGS,
        conversationEngine: options.engine ?? 'routes',
      }),
    } as never,
    { setContext: vi.fn(), warn: vi.fn() } as never,
  );
  return { service, runner, retrieval, calls, tx };
}

const protocol = { training: { summary: 'Treino', sessions: [] } };
const topic = {
  domain: 'TRAINING',
  concern: 'Acha que não pode treinar quadríceps',
  choice: 'Cadeira extensora com amplitude sem dor',
  query: 'exercício resistido na dor patelofemoral',
};
const NOW = new Date('2026-12-12T12:00:00Z');

describe('ProtocolGuidanceService.compose', () => {
  it('sem a base ligada, não chama agente nenhum', async () => {
    const { service, runner } = build({ enabled: false });
    expect(await service.compose('u', protocol, NOW)).toBeNull();
    expect(runner.run).not.toHaveBeenCalled();
  });

  it('sem ponto que peça explicação, não manda mensagem', async () => {
    const { service, runner } = build({ selects: [[]], outputs: [{ topics: [] }] });
    expect(await service.compose('u', protocol)).toBeNull();
    expect(runner.run).toHaveBeenCalledTimes(1);
  });

  it('ponto sem evidência na base vira lacuna para a pesquisa e não vira mensagem', async () => {
    const { service, runner, calls } = build({
      selects: [[{ concerns: ['antigo', 'antigo'] }]],
      outputs: [{ topics: [topic] }],
    });
    expect(await service.compose('u', protocol, NOW)).toBeNull();
    expect(runner.run).toHaveBeenCalledTimes(1);
    expect(runner.run.mock.calls[0]?.[1]).toMatchObject({ alreadyExplained: ['antigo'] });
    expect(calls.inserts[0]).toMatchObject({
      query: 'exercício resistido na dor patelofemoral',
      domain: 'TRAINING',
    });
  });

  it('com o motor em agente, a explicação leva a metodologia do protocolo; sem ele, nenhuma', async () => {
    const strength = { training: { summary: 'Treino', sessions: [{ modality: 'STRENGTH' }] } };
    const domainsWith = async (engine: 'routes' | 'agent', delivered: unknown) => {
      const { service, runner } = build({
        evidence: () => [{ id: 't1', title: 'Consenso', text: 'x' }],
        outputs: [{ topics: [topic] }, { message: 'Os estudos indicam...', sourceIds: ['t1'] }],
        selects: [[], []],
        engine,
      });
      await service.compose('u', delivered as never, NOW);
      return (runner.run.mock.calls[1]?.[0] as { methodology: string[] }).methodology;
    };
    expect(await domainsWith('agent', strength)).toEqual(['STRENGTH', 'SAFETY']);
    expect(await domainsWith('agent', {})).toEqual(['SAFETY']);
    expect(await domainsWith('routes', strength)).toEqual([]);
  });

  it('com evidência, escreve a mensagem com o primeiro nome e as fontes', async () => {
    const evidence = [1, 2, 3, 4].map((n) => ({ id: `t${n}`, title: 'Consenso', text: 'x' }));
    const { service, runner } = build({
      selects: [[], [{ name: 'Giovana Souza' }]],
      outputs: [
        { topics: [topic, { ...topic, concern: 'Outro ponto', query: 'tema sem base' }] },
        { message: 'Giovana, os estudos indicam...', sourceIds: ['t1'] },
      ],
      evidence: (query) => (query === topic.query ? evidence : []),
    });
    const guidance = await service.compose('u', protocol, NOW);
    expect(guidance).toEqual({
      concerns: [topic.concern],
      message: 'Giovana, os estudos indicam...',
      sourceIds: ['t1'],
    });
    const written = runner.run.mock.calls[1]?.[1] as {
      firstName: string;
      topics: { evidence: unknown[] }[];
    };
    expect(written.firstName).toBe('Giovana');
    expect(written.topics[0]?.evidence).toHaveLength(3);
  });

  it('sem nome cadastrado, a mensagem sai sem nome', async () => {
    const { service, runner } = build({
      selects: [[], []],
      outputs: [{ topics: [topic] }, { message: 'Os estudos indicam...', sourceIds: ['t1'] }],
      evidence: () => [{ id: 't1', title: 'Consenso', text: 'x' }],
    });
    await service.compose('u', protocol, NOW);
    expect((runner.run.mock.calls[1]?.[1] as { firstName: null }).firstName).toBeNull();
  });

  it('agente sem resposta válida não trava a entrega; outro erro sobe', async () => {
    const invalid = build({
      selects: [[]],
      failWith: new AgentTaskError('coordination.find_explanations', [], []),
    });
    expect(await invalid.service.compose('u', protocol, NOW)).toBeNull();
    const broken = build({ selects: [[]], failWith: new Error('rede') });
    await expect(broken.service.compose('u', protocol, NOW)).rejects.toThrow('rede');
  });
});

describe('ProtocolGuidanceService: guardar, enviar e marcar', () => {
  const guidance: ComposedGuidance = {
    concerns: ['Acha que não pode treinar quadríceps'],
    message: 'Mensagem',
    sourceIds: ['t1'],
  };

  it('guardar substitui a orientação pendente anterior', async () => {
    const { service, calls, tx } = build({});
    await service.save(tx as never, 'u', guidance, { trainingPlanId: 'plano' });
    expect(calls.updates[0]).toEqual({ status: 'SUPERSEDED' });
    expect(calls.inserts[0]).toMatchObject({
      userId: 'u',
      trainingPlanId: 'plano',
      nutritionPlanId: null,
      message: 'Mensagem',
    });
    await service.save(tx as never, 'u', guidance, { nutritionPlanId: 'dieta' });
    expect(calls.inserts[1]).toMatchObject({ trainingPlanId: null, nutritionPlanId: 'dieta' });
  });

  it('só entrega a orientação quando os planos dela estão ativos', async () => {
    const pending = {
      id: 'g',
      message: 'Mensagem',
      trainingPlanId: 'plano',
      nutritionPlanId: null,
    };
    expect(await build({ selects: [[]] }).service.pendingFor('u')).toBeNull();
    expect(
      await build({ selects: [[pending], [{ id: 'plano' }]] }).service.pendingFor('u'),
    ).toEqual({ id: 'g', message: 'Mensagem' });
    expect(await build({ selects: [[pending], []] }).service.pendingFor('u')).toBeNull();
  });

  it('marca como enviada', async () => {
    const { service, calls } = build({});
    await service.markSent('g', NOW);
    expect(calls.updates[0]).toEqual({ status: 'SENT', sentAt: NOW });
    await service.markSent('g');
    expect(calls.updates[1]).toMatchObject({ status: 'SENT' });
  });

  it('a nota da Fila diz o que foi explicado ao aluno', () => {
    expect(guidanceNote(guidance)).toBe(
      'Orientação ao aluno na entrega (por mensagem, com base científica): Acha que não pode treinar quadríceps.',
    );
  });
});
