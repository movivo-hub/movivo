import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { cycleReassessments, exceptionCases } from '../../core/database/schema';
import { CycleRenewalService } from './cycle-renewal.service';
import { reassessmentAnswers } from './reassessment-answers.fixture';
import { cycleReviewTask, cycleWrapUpTask, type CycleReview } from './reassessment-tasks';
import { NO_STUDENT_CHANGES } from './student-changes';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const ID = '66666666-6666-4666-8666-666666666666';
const NOW = new Date('2027-01-10T19:00:00Z');
const SUBJECT = { source: 'CYCLE_REASSESSMENT', reassessmentId: ID };
const PAIN = { newPainOrInjury: true, newCondition: false, notes: 'Incômodo no joelho' };

const REVIEW: CycleReview = {
  summary: 'Ciclo consistente, com 85% das sessões feitas e carga bem tolerada.',
  achievements: ['85% das sessões feitas'],
  gaps: [],
  comparison: [],
  goalStatus: 'ON_TRACK',
  nextCycle: {
    training: {
      mesocycle: 'STRENGTH',
      focus: 'Força nos padrões principais',
      volume: 'MAINTAIN',
      changes: [],
      includeDeloadMesocycle: false,
    },
    nutrition: {
      focus: 'Refeições práticas e fibras',
      energy: 'MAINTAIN',
      healthFocus: [],
      changes: [],
    },
  },
  professionalFlags: [],
  studentChanges: NO_STUDENT_CHANGES,
};

interface Setup {
  row?: object | null;
  answers?: ReturnType<typeof reassessmentAnswers> | null;
  generated?: object;
  knownHealthCase?: boolean;
  failing?: Partial<Record<string, Error>>;
}

function build({
  row = {},
  answers = reassessmentAnswers(),
  generated = { status: 'AWAITING_REVIEW', exceptionCaseIds: [] },
  knownHealthCase = false,
  failing = {},
}: Setup = {}) {
  const store = fakeTransaction([[exceptionCases, knownHealthCase ? [{ id: 'caso' }] : []]]);
  const stored = {
    id: ID,
    status: 'SUBMITTED',
    analysis: null,
    trainingPlanId: null,
    cycleEndedOn: '2027-01-10',
    ...row,
  };
  const deps = {
    db: store.db,
    runner: {
      run: vi.fn(async (task: { id: string }, _input: unknown, _options: unknown) => {
        const error = failing[task.id];
        if (error) throw error;
        return {
          output: task.id === cycleReviewTask.id ? REVIEW : { messages: ['Fechamos o ciclo!'] },
          modelRunIds: [],
        };
      }),
    },
    cipher: {
      encryptHealth: vi.fn(async (text: string) => Buffer.from(text)),
      decryptHealth: vi.fn(async (content: Buffer) => content.toString()),
    },
    state: { read: vi.fn().mockResolvedValue({ slices: { identity: { biologicalSex: 'MALE' } } }) },
    methodology: { render: vi.fn().mockResolvedValue({ text: '', versions: {} }) },
    reassessments: {
      answersOf: vi.fn().mockResolvedValue(row === null ? null : { row: stored, answers }),
    },
    photos: {
      adopt: vi.fn().mockResolvedValue(['foto-1']),
      compare: vi.fn().mockResolvedValue(null),
    },
    changes: { apply: vi.fn().mockResolvedValue(['Objetivo atualizado']) },
    generation: { generate: vi.fn().mockResolvedValue(generated) },
    messenger: { send: vi.fn().mockResolvedValue(undefined) },
    store: { loadUser: vi.fn().mockResolvedValue({ firstName: 'Ana' }) },
    pipeline: { openCase: vi.fn().mockResolvedValue('caso-novo') },
    outbox: { flushSoon: vi.fn().mockResolvedValue(undefined) },
    logger: { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() },
  };
  const service = new CycleRenewalService(
    ...(Object.values(deps) as unknown as ConstructorParameters<typeof CycleRenewalService>),
  );
  const saved = () => store.written(cycleReassessments).map(({ values }) => values);
  const ran = () => deps.runner.run.mock.calls.map(([task]) => task.id);
  return { ...deps, service, saved, ran, tx: store.tx };
}

describe('CycleRenewalService.handle', () => {
  it('reavaliação que não existe ou já terminou não gera nada', async () => {
    const missing = build({ row: null });
    await expect(missing.service.handle(USER, ID)).resolves.toEqual({
      status: 'SKIPPED',
      reason: 'NOT_FOUND',
    });
    const done = build({ row: { status: 'PLANNED' } });
    await expect(done.service.handle(USER, ID)).resolves.toEqual({
      status: 'SKIPPED',
      reason: 'ALREADY_HANDLED',
    });
    expect(done.generation.generate).not.toHaveBeenCalled();
  });

  it('analisa, conta ao aluno, aplica o que mudou e gera o próximo ciclo', async () => {
    const t = build({
      generated: { status: 'PUBLISHED', trainingPlanId: 'treino-2', nutritionPlanId: 'dieta-2' },
    });
    await expect(t.service.handle(USER, ID, NOW)).resolves.toEqual({
      status: 'PLANNED',
      generation: 'PUBLISHED',
    });
    expect(t.ran()).toEqual([cycleReviewTask.id, cycleWrapUpTask.id]);
    expect(t.photos.compare).toHaveBeenCalledWith(USER, ID, 'MALE', '2027-01-10', ['foto-1']);
    expect(t.runner.run.mock.calls[1]?.[1]).toMatchObject({ firstName: 'Ana', answered: true });
    expect(t.messenger.send).toHaveBeenCalledWith(
      USER,
      ['Fechamos o ciclo!'],
      `cycle_wrap_${USER}_2027-01-10`,
    );
    expect(t.changes.apply).toHaveBeenCalledWith(
      USER,
      reassessmentAnswers().routine,
      NO_STUDENT_CHANGES,
      NOW,
    );
    expect(t.generation.generate).toHaveBeenCalledWith(USER, {
      now: NOW,
      renewal: expect.objectContaining({
        notes: [expect.stringContaining('Ciclo consistente'), 'Objetivo atualizado'],
      }),
      failureSubject: SUBJECT,
    });
    expect(t.saved()).toEqual([
      expect.objectContaining({ status: 'ANALYZED' }),
      {
        status: 'PLANNED',
        failureReason: null,
        nextTrainingPlanId: 'treino-2',
        nextNutritionPlanId: 'dieta-2',
      },
    ]);

    const { sources } = t.runner.run.mock.calls[0]?.[2] as {
      sources: { methodology: (d: string[]) => unknown; state: (s: string[]) => unknown };
    };
    await sources.methodology(['STRENGTH']);
    await sources.state(['goals']);
    expect(t.methodology.render).toHaveBeenCalledWith(['STRENGTH']);
    expect(t.state.read).toHaveBeenLastCalledWith(USER, ['goals'], NOW);
  });

  it('retoma de onde parou: análise pronta não é refeita nem contada de novo ao aluno', async () => {
    const t = build({
      row: { status: 'ANALYZED', analysis: Buffer.from(JSON.stringify(REVIEW)) },
    });
    await expect(t.service.handle(USER, ID, NOW)).resolves.toMatchObject({ status: 'PLANNED' });
    expect(t.runner.run).not.toHaveBeenCalled();
    expect(t.messenger.send).not.toHaveBeenCalled();
    expect(t.saved()).toEqual([{ status: 'PLANNED', failureReason: null }]);
  });

  it('sem resposta do aluno o ciclo segue com os dados, e a mensagem sabe disso', async () => {
    const t = build({ answers: null });
    t.state.read.mockResolvedValue({ slices: {} });
    await t.service.handle(USER, ID, NOW);
    expect(t.runner.run.mock.calls[0]?.[1]).toMatchObject({ answers: null });
    expect(t.runner.run.mock.calls[1]?.[1]).toMatchObject({ answered: false });
    expect(t.changes.apply).toHaveBeenCalledWith(USER, null, NO_STUDENT_CHANGES, NOW);
    expect(t.pipeline.openCase).not.toHaveBeenCalled();
  });

  it('mensagem de fechamento que falha não segura o próximo ciclo', async () => {
    const t = build({ failing: { [cycleWrapUpTask.id]: new Error('fora do ar') } });
    await expect(t.service.handle(USER, ID, NOW)).resolves.toMatchObject({ status: 'PLANNED' });
    expect(t.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER }),
      'fechamento do ciclo sem mensagem ao aluno',
    );
  });

  it('análise sem saída válida fecha a reavaliação e abre um caso só', async () => {
    const t = build({ failing: { [cycleReviewTask.id]: new AgentTaskError('t', [], []) } });
    await expect(t.service.handle(USER, ID, NOW)).resolves.toMatchObject({ status: 'FAILED' });
    expect(t.generation.generate).not.toHaveBeenCalled();
    expect(t.saved()).toEqual([
      { status: 'FAILED', failureReason: 'a análise do ciclo não teve saída válida' },
    ]);
    expect(t.pipeline.openCase).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({ kind: 'DECISION_FAILURE', subject: SUBJECT, priority: 'HIGH' }),
    );
  });

  it('erro passageiro sobe para a fila tentar de novo, sem fechar a reavaliação', async () => {
    const t = build({ failing: { [cycleReviewTask.id]: new Error('fetch failed') } });
    await expect(t.service.handle(USER, ID, NOW)).rejects.toThrow('fetch failed');
    expect(t.saved()).toEqual([]);
    expect(t.pipeline.openCase).not.toHaveBeenCalled();
  });

  it('sinal de emergência aberto segura o ciclo com um caso que explica o que fazer', async () => {
    const t = build({ generated: { status: 'SKIPPED', reason: 'SAFETY_SIGNAL' } });
    await expect(t.service.handle(USER, ID, NOW)).resolves.toMatchObject({ status: 'FAILED' });
    expect(t.pipeline.openCase).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ summary: expect.stringContaining('encerre também este caso') }),
    );
  });

  it('plano que não saiu já tem o caso da geração: não abre um segundo', async () => {
    const t = build({ generated: { status: 'FAILED', reason: 'x'.repeat(300) } });
    await expect(t.service.handle(USER, ID, NOW)).resolves.toMatchObject({ status: 'FAILED' });
    expect(t.saved().at(-1)).toEqual({ status: 'FAILED', failureReason: 'x'.repeat(200) });
    expect(t.pipeline.openCase).not.toHaveBeenCalled();
  });
});

describe('dor ou condição nova contada na reavaliação', () => {
  it('avisa a equipe uma vez, com o que ele contou', async () => {
    const t = build({ answers: reassessmentAnswers({ health: PAIN }) });
    await t.service.handle(USER, ID, NOW);
    expect(t.pipeline.openCase).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({
        kind: 'NO_APPLICABLE_POLICY',
        domain: 'MEDICAL',
        summary: 'Na reavaliação do ciclo o aluno relatou dor ou lesão nova: Incômodo no joelho',
        subject: SUBJECT,
      }),
    );
  });

  it('nova tentativa não repete o aviso, e condição sem detalhe também conta', async () => {
    const again = build({
      answers: reassessmentAnswers({ health: PAIN }),
      knownHealthCase: true,
    });
    await again.service.handle(USER, ID, NOW);
    expect(again.pipeline.openCase).not.toHaveBeenCalled();

    const condition = build({
      answers: reassessmentAnswers({
        health: { newPainOrInjury: false, newCondition: true, notes: '' },
      }),
    });
    await condition.service.handle(USER, ID, NOW);
    expect(condition.pipeline.openCase).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        summary: expect.stringContaining('condição de saúde ou medicação nova: sem detalhes'),
      }),
    );
  });
});

describe('CycleRenewalService.fail', () => {
  it('reavaliação que já foi fechada não ganha outro caso', async () => {
    const t = build();
    vi.spyOn(t.tx, 'update').mockReturnValue({
      set: () => ({ where: () => ({ returning: async () => [] }) }),
    } as never);
    await expect(t.service.fail(USER, ID, 'três dias')).resolves.toMatchObject({
      status: 'FAILED',
    });
    expect(t.pipeline.openCase).not.toHaveBeenCalled();
  });
});
