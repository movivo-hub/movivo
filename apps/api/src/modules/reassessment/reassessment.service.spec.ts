import { describe, expect, it, vi } from 'vitest';

import type { CycleReassessmentAnswers } from '@movivo/shared';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import {
  bodyMeasurements,
  cycleReassessments,
  exceptionCases,
  foodLogs,
  nutritionPlans,
  sessionExecutions,
  users,
} from '../../core/database/schema';
import { nutritionLastDay } from './cycle-end';
import { reassessmentAnswers } from './reassessment-answers.fixture';
import { ReassessmentService, reassessmentSubject } from './reassessment.service';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const ID = '66666666-6666-4666-8666-666666666666';
const PHOTOS = { allowed: true, consent: 'GRANTED' };
const STARTS_ON = '2026-11-01';
const LAST_DAY = nutritionLastDay(STARTS_ON);
const at = (day: string) => new Date(`${day}T15:00:00Z`);
const afterEnd = (days: number) =>
  new Date(at(LAST_DAY).getTime() + days * 86_400_000).toISOString().slice(0, 10);

function build(rows: Parameters<typeof fakeTransaction>[0] = []) {
  const store = fakeTransaction(rows);
  const deps = {
    db: store.db,
    cipher: {
      encryptHealth: vi.fn(async (text: string) => Buffer.from(text)),
      decryptHealth: vi.fn(async (content: Buffer) => content.toString()),
    },
    links: { shortUrl: vi.fn().mockResolvedValue('https://movivo.com.br/r/x') },
    messenger: { send: vi.fn(), sendFixedText: vi.fn().mockResolvedValue(undefined) },
    store: { loadUser: vi.fn().mockResolvedValue({ firstName: 'Ana' }) },
    evolution: { addMeasurements: vi.fn().mockResolvedValue(undefined) },
    memory: { apply: vi.fn().mockResolvedValue(undefined) },
    photos: { state: vi.fn().mockResolvedValue(PHOTOS) },
    forms: { health: vi.fn().mockResolvedValue(undefined) },
    queues: { enqueue: vi.fn().mockResolvedValue(undefined) },
    logger: { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() },
  };
  const service = new ReassessmentService(
    ...(Object.values(deps) as unknown as ConstructorParameters<typeof ReassessmentService>),
  );
  const saved = () =>
    store.written(cycleReassessments).map(({ op, values }) => ({ op, ...values }));
  return { ...deps, service, saved, tx: store.tx };
}
const noneUpdated = (tx: object) =>
  vi.spyOn(tx as { update: () => unknown }, 'update').mockReturnValue({
    set: () => ({ where: () => ({ returning: async () => [] }) }),
  });

describe('ReassessmentService.current', () => {
  it('sem reavaliação devolve nada', async () => {
    await expect(build().service.current(USER)).resolves.toBeNull();
  });

  it('traz a última medida de cada tipo, o sexo e o estado das fotos', async () => {
    const { service, photos } = build([
      [cycleReassessments, [{ id: ID, status: 'SENT', cycleEndedOn: '2026-12-01' }]],
      [
        bodyMeasurements,
        [
          { kind: 'WEIGHT', value: 80, measuredOn: '2026-10-01' },
          { kind: 'WAIST', value: 90, measuredOn: '2026-10-01' },
          { kind: 'WEIGHT', value: 78, measuredOn: '2026-11-01' },
        ],
      ],
      [users, [{ sex: 'FEMALE' }]],
    ]);

    const view = await service.current(USER);

    expect(photos.state).toHaveBeenCalledWith(USER, ID);
    expect(view).toEqual({
      id: ID,
      photos: PHOTOS,
      status: 'SENT',
      cycleEndedOn: '2026-12-01',
      firstName: 'Ana',
      biologicalSex: 'FEMALE',
      latestMeasurements: [
        { kind: 'WEIGHT', value: 78, measuredOn: '2026-11-01' },
        { kind: 'WAIST', value: 90, measuredOn: '2026-10-01' },
      ],
    });
  });

  it('sexo não informado fica vazio', async () => {
    const { service } = build([
      [cycleReassessments, [{ id: ID, status: 'SUBMITTED', cycleEndedOn: '2026-12-01' }]],
    ]);
    await expect(service.current(USER)).resolves.toMatchObject({ biologicalSex: null });
  });
});

describe('ReassessmentService.openDue', () => {
  const plan = [nutritionPlans, [{ id: 'dieta-1', startsOn: STARTS_ON }]] as const;

  it('o convite da reavaliação é texto fixo e não vai para a auditoria de qualidade', async () => {
    const { service, messenger, links } = build([plan]);
    await expect(service.openDue(USER, 'UTC', at(LAST_DAY))).resolves.toMatchObject({
      status: 'OPENED',
      cycleEndedOn: LAST_DAY,
    });
    expect(links.shortUrl).toHaveBeenCalledWith(USER, { next: '/reavaliacao' });
    expect(messenger.sendFixedText).toHaveBeenCalledWith(
      USER,
      [expect.stringMatching(/^Oi, Ana!/), expect.stringContaining('https://movivo.com.br/r/x')],
      expect.stringMatching(/^cycle_reassessment_/),
    );
    expect(messenger.send).not.toHaveBeenCalled();
  });

  it('sem plano, antes do fim do ciclo ou já aberta, não manda nada', async () => {
    const none = build();
    await expect(none.service.openDue(USER, 'UTC', at(LAST_DAY))).resolves.toEqual({
      status: 'SKIPPED',
      reason: 'NO_ACTIVE_PLAN',
    });
    const early = build([plan]);
    await expect(early.service.openDue(USER, 'UTC', at(afterEnd(-1)))).resolves.toEqual({
      status: 'SKIPPED',
      reason: 'NOT_DUE',
    });
    const again = build([plan]);
    vi.spyOn(again.tx, 'insert').mockReturnValue({
      values: () => ({ onConflictDoNothing: () => ({ returning: async () => [] }) }),
    } as never);
    await expect(again.service.openDue(USER, 'UTC', at(LAST_DAY))).resolves.toEqual({
      status: 'SKIPPED',
      reason: 'ALREADY_OPENED',
    });
    expect(again.messenger.sendFixedText).not.toHaveBeenCalled();
  });
});

describe('ReassessmentService.submit', () => {
  const open = [cycleReassessments, [{ id: ID, status: 'SENT' }]] as const;
  const health = { newPainOrInjury: true, newCondition: false, notes: 'Incômodo no joelho' };

  it('guarda a resposta cifrada, segue para o próximo ciclo e leva a dor à conversa', async () => {
    const t = build([open]);
    const answers: CycleReassessmentAnswers = reassessmentAnswers({ health });
    await t.service.submit(USER, ID, answers, at(LAST_DAY));
    expect(t.saved()).toEqual([
      {
        op: 'update',
        answers: Buffer.from(JSON.stringify(answers)),
        status: 'SUBMITTED',
        submittedAt: at(LAST_DAY),
      },
    ]);
    expect(t.queues.enqueue).toHaveBeenCalledWith(
      'cycle-reassessment',
      'renew',
      { kind: 'RENEW', userId: USER, reassessmentId: ID },
      { jobId: `cycle-renew_${ID}` },
    );
    expect(t.forms.health).toHaveBeenCalledWith(USER, ID, health);
  });

  it('reavaliação de outro aluno ou já fechada não aceita resposta', async () => {
    const answers = reassessmentAnswers();
    await expect(build().service.submit(USER, ID, answers)).rejects.toThrow('Not Found');
    const closed = build([[cycleReassessments, [{ id: ID, status: 'ANALYZED' }]]]);
    await expect(closed.service.submit(USER, ID, answers)).rejects.toThrow(/já respondida/);
    const raced = build([open]);
    noneUpdated(raced.tx);
    await expect(raced.service.submit(USER, ID, answers)).rejects.toThrow(/já respondida/);
    expect(raced.queues.enqueue).not.toHaveBeenCalled();
  });
});

describe('ReassessmentService.renewUnanswered', () => {
  const open = [cycleReassessments, [{ id: ID, cycleEndedOn: LAST_DAY }]] as const;
  const workout = [sessionExecutions, [{ id: 'treino' }]] as const;
  const meal = [foodLogs, [{ id: 'refeicao' }]] as const;

  it.each([
    ['treinou', workout],
    ['registrou refeição', meal],
  ])('quem não respondeu mas %s depois do ciclo ganha o próximo', async (_label, activity) => {
    const { service, queues, saved } = build([open, activity]);
    await expect(service.renewUnanswered(USER, 'UTC', at(afterEnd(7)))).resolves.toBe(true);
    expect(saved()).toEqual([{ op: 'update', status: 'SUBMITTED' }]);
    expect(queues.enqueue).toHaveBeenCalledOnce();
  });

  it('sem reavaliação vencida ou sem atividade, nada é gerado', async () => {
    const silent = build([open]);
    await expect(silent.service.renewUnanswered(USER, 'UTC', at(afterEnd(7)))).resolves.toBe(false);
    const none = build([workout]);
    await expect(none.service.renewUnanswered(USER, null)).resolves.toBe(false);
    for (const { queues, saved } of [silent, none]) {
      expect(saved()).toEqual([]);
      expect(queues.enqueue).not.toHaveBeenCalled();
    }
  });
});

describe('ReassessmentService · próximo ciclo que não saiu', () => {
  const now = at(LAST_DAY);
  const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

  it('o que ficou parado é retomado, e depois de três dias é dado como perdido', async () => {
    const { service } = build([
      [
        cycleReassessments,
        [
          { id: 'recente', userId: USER, updatedAt: hoursAgo(2) },
          { id: 'antigo', userId: USER, updatedAt: hoursAgo(73) },
        ],
      ],
    ]);
    const attempt = String(Math.floor(now.getTime() / (6 * 3_600_000)));
    await expect(service.stuckRenewals(now)).resolves.toEqual([
      { id: 'recente', userId: USER, attempt, expired: false },
      { id: 'antigo', userId: USER, attempt, expired: true },
    ]);
  });

  it('cada nova tentativa entra na fila com a própria chave', async () => {
    const { service, queues } = build();
    await service.enqueueRenewal(USER, ID, '42');
    expect(queues.enqueue.mock.calls[0]?.[3]).toEqual({ jobId: `cycle-renew_${ID}_42` });
  });

  it.each([
    [Buffer.from('{}'), 'ANALYZED'],
    [null, 'SUBMITTED'],
  ])('"tentar de novo" da equipe reabre de onde parou', async (analysis, status) => {
    const { service, saved, queues } = build([
      [exceptionCases, [{ subject: reassessmentSubject(ID) }]],
      [cycleReassessments, [{ analysis }]],
    ]);
    await expect(service.retryFromCase(USER, 'caso-1', 'evt-1')).resolves.toBe(true);
    expect(saved()).toEqual([{ op: 'update', status, failureReason: null }]);
    expect(queues.enqueue.mock.calls[0]?.[3]).toEqual({ jobId: `cycle-renew_${ID}_evt-1` });
  });

  it('caso de outro assunto, ou reavaliação que já andou, não é reaberta', async () => {
    for (const rows of [
      [],
      [[exceptionCases, [{ subject: { triggerEventId: 'evt' } }]]],
      [[exceptionCases, [{ subject: reassessmentSubject(ID) }]]],
    ] as Parameters<typeof fakeTransaction>[0][]) {
      const { service, saved, queues } = build(rows);
      await expect(service.retryFromCase(USER, 'caso-1', 'evt-1')).resolves.toBe(false);
      expect(saved()).toEqual([]);
      expect(queues.enqueue).not.toHaveBeenCalled();
    }
  });
});

describe('ReassessmentService.answersOf', () => {
  it('devolve a resposta aberta, vazia quando ele não respondeu, e nada quando não existe', async () => {
    const answers = reassessmentAnswers({ freeText: 'Foi bom' });
    const answered = build([
      [cycleReassessments, [{ id: ID, answers: Buffer.from(JSON.stringify(answers)) }]],
    ]);
    await expect(answered.service.answersOf(USER, ID)).resolves.toMatchObject({ answers });
    const silent = build([[cycleReassessments, [{ id: ID, answers: null }]]]);
    await expect(silent.service.answersOf(USER, ID)).resolves.toMatchObject({ answers: null });
    await expect(build().service.answersOf(USER, ID)).resolves.toBeNull();
  });
});
