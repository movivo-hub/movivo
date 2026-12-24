import {
  AGENT_PROFILE_TASKS,
  AGENT_PROFILE_MAX_CHARS,
  AGENT_TASK_LABELS,
  agentOfTask,
  agentProfileUpdateSchema,
  DEFAULT_BEHAVIOR_FLAGS,
  type AgentProfileKey,
} from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { evalRuns, type EvalCaseResult } from '../../core/database/schema';
import { answerTask, specialistAnswerTasks, substituteTask } from '../conversation/tasks';
import { AgentProfilesService } from './agent-profiles.service';
import { foodLogTask } from '../nutrition/food-log-task';
import { agentTaskFor } from '../conversation/agent/agent-chat-task';
import { coordinatorTask } from '../planning/tasks/coordinator';
import { hybridTask } from '../planning/tasks/hybrid';
import { hyroxTask } from '../planning/tasks/hyrox';
import { nutritionTask } from '../planning/tasks/nutrition';
import { runningTask } from '../planning/tasks/running';
import { strategyTask } from '../planning/tasks/strategy';
import { strengthTask } from '../planning/tasks/strength';
import { habitsTask, recoveryTask } from '../progress/analyst-tasks';
import { cycleCareTask } from '../progress/cycle-care-tasks';
import { reviewTask } from '../progress/tasks';
import { commentExamTask, readExamTask } from '../medical/exam-tasks';
import { trainingPreferencesTask } from '../planning/tasks/training-preferences';
import { raceFuelingTask } from '../races/race-tasks';

const TASK_IDS = new Set(
  [
    answerTask,
    agentTaskFor({ topic: 'GENERAL', message: '' }),
    substituteTask,
    foodLogTask,
    coordinatorTask,
    hybridTask,
    hyroxTask,
    nutritionTask,
    runningTask,
    strategyTask,
    trainingPreferencesTask,
    strengthTask,
    reviewTask,
    recoveryTask,
    habitsTask,
    readExamTask,
    commentExamTask,
    specialistAnswerTasks.HEALTH,
    specialistAnswerTasks.RECOVERY,
    cycleCareTask,
    raceFuelingTask,
  ].map((t) => t.id),
);

describe('fichas dos agentes', () => {
  it('toda tarefa mapeada existe (senão o teste da ficha não avaliaria nada)', () => {
    for (const tasks of Object.values(AGENT_PROFILE_TASKS)) {
      for (const id of tasks) expect(TASK_IDS.has(id), id).toBe(true);
    }
    expect(agentOfTask('strength.build_block')).toBe('STRENGTH');
    expect(agentOfTask('safety.detect_risk_signals')).toBeNull();
  });

  it('toda tarefa de agente tem nome legível (o painel nunca mostra o id técnico)', () => {
    for (const id of TASK_IDS) expect(AGENT_TASK_LABELS[id], id).toBeTruthy();
  });
});

type CaseOutcome = Pick<EvalCaseResult, 'caseId' | 'pass' | 'safetyCritical'>;

const CASES = [
  { id: 'dor', title: 'Dor no ombro', safetyCritical: true },
  ...Array.from({ length: 20 }, (_, index) => ({
    id: `q${index}`,
    title: `Qualidade ${index}`,
    safetyCritical: false,
  })),
];

const approvedExcept =
  (...failed: string[]) =>
  (): CaseOutcome[] =>
    CASES.map(({ id, safetyCritical }) => ({
      caseId: id,
      safetyCritical,
      pass: !failed.includes(id),
    }));

const taskIds = AGENT_PROFILE_TASKS.STRENGTH;

function build(
  resultsBy: (taskId: string) => readonly CaseOutcome[],
  costBrl = 0.1,
  {
    agent = 'STRENGTH',
    engine = 'routes',
    status = 'DRAFT',
    runs = [],
  }: {
    agent?: AgentProfileKey;
    engine?: string;
    status?: string;
    runs?: { taskId: string; results: readonly CaseOutcome[] }[];
  } = {},
) {
  const row = { id: 'x', agent, version: 2, status, content: 'texto', evalRunIds: ['run-1'] };
  const chain: Record<string, unknown> = {};
  for (const name of ['where', 'orderBy', 'set', 'for']) chain[name] = () => chain;
  chain.from = (table: unknown) =>
    table === evalRuns ? { where: () => Promise.resolve(runs) } : chain;
  chain.returning = () => Promise.resolve([row]);
  chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve([row]).then(resolve);
  const tx = { select: () => chain, update: () => chain };
  const evaluate = vi.fn((taskId: string) =>
    Promise.resolve({
      evalRunId: `run-${taskId}`,
      taskId,
      passed: false,
      casesTotal: 20,
      casesPassed: 20,
      costBrl,
      results: resultsBy(taskId),
    }),
  );
  const append = vi.fn(async () => undefined);
  const registry = {
    list: () => AGENT_PROFILE_TASKS[agent].map((id) => ({ id, cases: 1 })),
    get: () => ({ cases: CASES }),
  };
  const service = new AgentProfilesService(
    { runAsSystem: (cb: (t: unknown) => unknown) => cb(tx) } as never,
    registry as never,
    {
      evaluate,
      panelTestRoute: () => ({ vendor: 'DEEPSEEK', model: 'deepseek-flash' }),
    } as never,
    { invalidate: vi.fn() } as never,
    { append } as never,
    { current: async () => ({ ...DEFAULT_BEHAVIOR_FLAGS, conversationEngine: engine }) } as never,
  );
  return { service, evaluate, append };
}

describe('teste da ficha não gasta à toa (sem chamar modelo: o avaliador é de mentira)', () => {
  it('avalia no modelo barato dos testes', async () => {
    const { service, evaluate } = build(approvedExcept());
    await service.test('x', 'staff');
    expect((evaluate.mock.calls[0] as unknown[] | undefined)?.[1]).toMatchObject({
      routeOverride: { vendor: 'DEEPSEEK', model: 'deepseek-flash' },
    });
  });

  it.each([
    ['routes', false],
    ['agent', true],
  ])('com o motor %s, o agente do chat entra no teste da ficha: %s', async (engine, included) => {
    const { service, evaluate } = build(approvedExcept(), 0.1, { agent: 'COMMUNICATION', engine });
    const result = await service.test('x', 'staff');
    const tested = evaluate.mock.calls.map(([taskId]) => taskId);
    expect(tested.includes('conversation.agent')).toBe(included);
    expect(result.passed).toBe(true);
  });

  it('caso de segurança reprovado para o teste na hora', async () => {
    const { service, evaluate } = build(approvedExcept('dor'));
    const result = await service.test('x', 'staff');
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(result.passed).toBe(false);
  });

  it('para ao passar do teto de gasto e não conta como aprovada', async () => {
    const { service, evaluate } = build(approvedExcept(), 3);
    const result = await service.test('x', 'staff');
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(result.passed).toBe(taskIds.length <= 2);
  });
});

describe('publicação da ficha em dois níveis', () => {
  it('falha de qualidade dentro dos 10% aprova e volta com o título para auditoria', async () => {
    const { service, evaluate } = build(approvedExcept('q0'));
    const result = await service.test('x', 'staff');
    expect(evaluate).toHaveBeenCalledTimes(taskIds.length);
    expect(result.passed).toBe(true);
    expect(result.evaluations[0]?.failures).toEqual([
      { title: 'Qualidade 0', safetyCritical: false },
    ]);
  });

  it('qualidade abaixo de 90% reprova e para assim que não dá mais para aprovar', async () => {
    const { service, evaluate } = build(approvedExcept('q0', 'q1', 'q2', 'q3', 'q4', 'q5', 'q6'));
    const result = await service.test('x', 'staff');
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(result.passed).toBe(false);
  });

  it('caso que saiu do catálogo aparece pelo identificador e conta como segurança', async () => {
    const { service } = build(() => [{ caseId: 'antigo', pass: false }]);
    const result = await service.test('x', 'staff');
    expect(result.passed).toBe(false);
    expect(result.evaluations[0]?.failures).toEqual([{ title: 'antigo', safetyCritical: true }]);
  });

  it('publicar grava na auditoria as falhas aceitas', async () => {
    const { service, append } = build(approvedExcept(), 0.1, {
      status: 'TESTING',
      runs: [{ taskId: 'strength.build_block', results: approvedExcept('q3')() }],
    });
    await service.publish('x', 'staff');
    expect(append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        changes: expect.objectContaining({
          acceptedFailures: [{ taskId: 'strength.build_block', caseId: 'q3' }],
        }),
      }),
    );
  });
});

describe('texto da ficha', () => {
  const note = 'Ajuste de tom';

  it('aceita até 20.000 caracteres e recusa mais que isso', () => {
    expect(AGENT_PROFILE_MAX_CHARS).toBe(20_000);
    const content = (size: number) => 'a'.repeat(size);
    expect(
      agentProfileUpdateSchema.safeParse({ content: content(20_000), changeNote: note }).success,
    ).toBe(true);
    expect(
      agentProfileUpdateSchema.safeParse({ content: content(20_001), changeNote: note }).success,
    ).toBe(false);
  });

  it('salva a ficha sem passar pelo filtro de linguagem (os limites são do próprio texto)', async () => {
    const row = { id: 'x', agent: 'PERSONA_FEMALE', version: 1, status: 'DRAFT', content: 'x' };
    const chain: Record<string, unknown> = {};
    for (const name of ['from', 'where', 'set']) chain[name] = () => chain;
    chain.returning = () => Promise.resolve([row]);
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve([row]).then(resolve);
    const tx = { select: () => chain, update: () => chain };
    const service = new AgentProfilesService(
      { runAsSystem: (cb: (t: unknown) => unknown) => cb(tx) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const content = `Nunca devo diagnosticar nem indicar tratamento. ${'a'.repeat(80)}`;
    await expect(service.updateDraft('x', { content, changeNote: note })).resolves.toBe(row);
  });
});

describe('publicação da ficha com a conversa nova ligada', () => {
  function publishing(content: string, quality: 'legacy' | 'v2', status = 'TESTING') {
    const row = { id: 'x', agent: 'COMMUNICATION', version: 2, status, content };
    const chain: Record<string, unknown> = {};
    for (const name of ['from', 'where', 'set']) chain[name] = () => chain;
    chain.for = () => Promise.resolve([row]);
    chain.returning = () => Promise.resolve([{ ...row, status: 'PUBLISHED' }]);
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve([]).then(resolve);
    const tx = { select: () => chain, update: () => chain };
    const invalidate = vi.fn();
    const service = new AgentProfilesService(
      { runAsSystem: (cb: (t: unknown) => unknown) => cb(tx) } as never,
      {} as never,
      {} as never,
      { invalidate } as never,
      { append: vi.fn(async () => undefined) } as never,
      {
        current: async () => ({ ...DEFAULT_BEHAVIOR_FLAGS, conversationQuality: quality }),
      } as never,
    );
    return { publish: () => service.publish('x', 'staff'), invalidate };
  }

  const contradictory = 'Respondo em no máximo 3 ou 4 frases curtas.';

  it('em v2, ficha com contradição não é publicada e o trecho aparece no erro', async () => {
    const { publish, invalidate } = publishing(contradictory, 'v2');

    await expect(publish()).rejects.toThrow(
      /contradiz a conversa nova: "Respondo em no máximo 3 ou 4/,
    );
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('ficha que não passou nos testes não é publicada', async () => {
    const { publish, invalidate } = publishing('Texto.', 'legacy', 'DRAFT');

    await expect(publish()).rejects.toThrow('precisa passar nos testes');
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('em legacy, publica como hoje', async () => {
    const { publish, invalidate } = publishing(contradictory, 'legacy');

    await expect(publish()).resolves.toMatchObject({ status: 'PUBLISHED' });
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('em v2, ficha sem contradição é publicada', async () => {
    const { publish } = publishing('Respondo do tamanho que a pergunta pede.', 'v2');

    await expect(publish()).resolves.toMatchObject({ status: 'PUBLISHED' });
  });
});
