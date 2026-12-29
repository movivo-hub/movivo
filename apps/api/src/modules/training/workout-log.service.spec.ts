import { describe, expect, it, vi } from 'vitest';

import {
  executionMetrics,
  executionSets,
  scheduledSessions,
  sessionExecutions,
} from '../../core/database/schema';
import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import type { WorkoutReport } from './workout-log';
import { WorkoutLogService } from './workout-log.service';

const USER = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-12-23T21:00:00Z');
const CLOCK = { now: NOW, today: '2026-12-23' };

const execution = (extra: object = {}) => ({
  id: 'execucao',
  userId: USER,
  scheduledSessionId: 'forca-a',
  modality: 'STRENGTH',
  performedOn: '2026-12-23',
  status: 'IN_PROGRESS',
  source: 'LINK',
  rpe: null,
  durationMinutes: null,
  load: null,
  ...extra,
});

const session = (extra: object = {}) => ({
  id: 'forca-a',
  scheduledOn: '2026-12-23',
  status: 'PLANNED',
  adjustment: null,
  planSessionId: 'plano-a',
  title: 'Força A',
  modality: 'STRENGTH',
  content: { modality: 'STRENGTH', exercises: [{ sets: 3 }, { sets: 3 }] },
  minutes: 60,
  load: 360,
  execution: null,
  ...extra,
});

const report = (extra: Partial<WorkoutReport> = {}): WorkoutReport => ({
  performedOn: '2026-12-23',
  plannedOn: '2026-12-23',
  modality: 'STRENGTH',
  partial: false,
  minutes: null,
  rpe: null,
  metrics: null,
  said: 'treinei hoje',
  ...extra,
});

function setup(answers: Parameters<typeof fakeTransaction>[0]) {
  const fake = fakeTransaction(answers);
  const events = { record: vi.fn(async () => 'evento') };
  const outbox = { flushSoon: vi.fn(async () => undefined) };
  const service = new WorkoutLogService(fake.db, events as never, outbox as never);
  return { ...fake, events, outbox, service };
}

describe('treino do plano contado na conversa', () => {
  it('fica como feito, com o que ele disse e a carga prevista no que falta', async () => {
    const { service, written, events, outbox } = setup([[scheduledSessions, [session()]]]);

    const logged = await service.record(USER, report(), CLOCK);

    expect(logged).toEqual({
      title: 'Força A',
      performedOn: '2026-12-23',
      partial: false,
      minutes: null,
      rpe: null,
      metrics: null,
      known: false,
      moved: null,
      stillPlanned: null,
    });
    expect(written(sessionExecutions)[0]).toMatchObject({
      op: 'insert',
      values: {
        userId: USER,
        scheduledSessionId: 'forca-a',
        planSessionId: 'plano-a',
        status: 'COMPLETED',
        source: 'WHATSAPP_TEXT',
        load: 360,
        feedback: 'treinei hoje',
        loggedLate: false,
      },
    });
    expect(written(scheduledSessions)[0]?.values).toEqual({
      status: 'DONE',
      scheduledOn: '2026-12-23',
    });
    expect(events.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: 'SessionExecuted',
        payload: expect.objectContaining({ status: 'COMPLETED', quiet: true }),
      }),
    );
    expect(outbox.flushSoon).toHaveBeenCalledOnce();
  });

  it('fecha o treino que ficou aberto no link e avisa, porque há séries para ler', async () => {
    const { service, written, events } = setup([
      [scheduledSessions, [session({ execution: execution() })]],
      [executionSets, [{ id: 's1' }, { id: 's2' }]],
      [executionMetrics, [{ metrics: { movingSeconds: 3_000 } }]],
    ]);

    const logged = await service.record(USER, report({ partial: true, rpe: 7 }), CLOCK);

    expect(logged).toMatchObject({ partial: true, minutes: 50, rpe: 7 });
    expect(written(sessionExecutions)[0]).toMatchObject({
      op: 'update',
      values: { status: 'PARTIAL', rpe: 7, durationMinutes: 50, load: 350 },
    });
    expect(written(scheduledSessions)[0]?.values.status).toBe('PARTIAL');
    expect(events.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ payload: expect.objectContaining({ quiet: false }) }),
    );
  });

  it('com séries e sem números do relógio também avisa', async () => {
    const { service, events } = setup([
      [scheduledSessions, [session({ execution: execution() })]],
      [executionSets, [{ id: 's1' }]],
    ]);
    await service.record(USER, report({ minutes: 40, rpe: 6 }), CLOCK);
    expect(events.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ payload: expect.objectContaining({ quiet: false }) }),
    );
  });

  it('já registrado só ganha a duração e o esforço que ele contar depois', async () => {
    const done = session({ status: 'DONE', execution: execution({ status: 'COMPLETED' }) });
    const { service, written, events } = setup([[scheduledSessions, [done]]]);

    const again = await service.record(USER, report(), CLOCK);
    expect(again).toMatchObject({ title: 'Força A', known: true, minutes: null });
    expect(written(sessionExecutions)).toHaveLength(0);

    const completed = await service.record(USER, report({ minutes: 50, rpe: 8 }), CLOCK);
    expect(completed).toMatchObject({ known: true, minutes: 50, rpe: 8 });
    expect(written(sessionExecutions)[0]?.values).toEqual({
      rpe: 8,
      durationMinutes: 50,
      load: 400,
    });
    expect(events.record).not.toHaveBeenCalled();
  });

  it('feito antes da hora troca de dia com o que estava marcado para hoje', async () => {
    const legs = session({ id: 'forca-b', title: 'Força B', scheduledOn: '2026-12-26' });
    const { service, written } = setup([[scheduledSessions, [legs], [session()]]]);

    const logged = await service.record(USER, report({ plannedOn: '2026-12-26' }), CLOCK);

    expect(logged?.moved).toEqual({ title: 'Força A', to: '2026-12-26' });
    expect(written(scheduledSessions).map(({ values }) => values)).toEqual([
      { status: 'DONE', scheduledOn: '2026-12-23' },
      { status: 'PLANNED', scheduledOn: '2026-12-26', changeSource: 'STUDENT' },
    ]);
  });

  it('feito com atraso não mexe no resto da agenda', async () => {
    const lastWeek = session({ scheduledOn: '2026-12-19', status: 'MISSED' });
    const { service, written } = setup([[scheduledSessions, [lastWeek]]]);
    await service.record(USER, report({ plannedOn: '2026-12-19' }), CLOCK);
    expect(written(scheduledSessions)).toHaveLength(1);
    expect(written(scheduledSessions)[0]?.values.scheduledOn).toBe('2026-12-19');

    const yesterday = setup([
      [scheduledSessions, [session({ scheduledOn: '2026-12-22', status: 'MISSED' })]],
    ]);
    await yesterday.service.record(USER, report({ plannedOn: '2026-12-22' }), CLOCK);
    expect(yesterday.written(scheduledSessions).map(({ values }) => values)).toEqual([
      { status: 'DONE', scheduledOn: '2026-12-23' },
    ]);
  });

  it('sem treino do plano dessa modalidade no dia, nada é gravado', async () => {
    const { service, writes, outbox } = setup([[scheduledSessions, [session()]]]);
    expect(await service.record(USER, report({ modality: 'RUNNING' }), CLOCK)).toBeNull();
    expect(writes).toHaveLength(0);
    expect(outbox.flushSoon).not.toHaveBeenCalled();
  });

  it('falha de gravação não passa em silêncio', async () => {
    const { service, tx } = setup([[scheduledSessions, [session()]]]);
    tx.insert = (() => ({ values: () => ({ returning: async () => [] }) })) as never;
    await expect(service.record(USER, report(), CLOCK)).rejects.toThrow('falha ao registrar');
  });
});

describe('números da corrida', () => {
  const metrics = { distanceMeters: 5_020, movingSeconds: 1_694, avgPaceSecondsPerKm: 337 };
  const run = session({
    id: 'corrida',
    title: 'Corrida leve',
    modality: 'RUNNING',
    content: { modality: 'RUNNING', segments: [] },
  });
  const ran = report({ modality: 'RUNNING', metrics, minutes: 28 });

  it('o print vira treino do plano com os números, e o treinador comenta', async () => {
    const { service, written, events } = setup([[scheduledSessions, [run]]]);

    const logged = await service.record(USER, { ...ran, said: '', printed: true }, CLOCK);

    expect(logged).toMatchObject({ title: 'Corrida leve', minutes: 28, metrics });
    expect(written(sessionExecutions)[0]?.values).toMatchObject({
      source: 'WHATSAPP_SCREENSHOT',
      feedback: null,
    });
    expect(written(executionMetrics)[0]?.values).toMatchObject({
      userId: USER,
      metrics,
      confirmed: true,
    });
    expect(events.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ payload: expect.objectContaining({ quiet: false }) }),
    );
  });

  it('a distância contada por texto fica guardada, sem outra mensagem', async () => {
    const { service, written, events } = setup([[scheduledSessions, [run]]]);
    await service.record(USER, { ...ran, metrics: { distanceMeters: 5_000 } }, CLOCK);
    expect(written(executionMetrics)[0]?.values.metrics).toEqual({
      distanceMeters: 5_000,
      movingSeconds: 1_680,
      avgPaceSecondsPerKm: 336,
    });
    expect(events.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ payload: expect.objectContaining({ quiet: true }) }),
    );
  });

  it('a correção da distância muda o treino já registrado', async () => {
    const done = { ...run, status: 'DONE', execution: execution({ status: 'COMPLETED' }) };
    const { service, written } = setup([
      [scheduledSessions, [done]],
      [executionMetrics, [{ metrics }]],
    ]);
    const corrected = { ...ran, metrics: { distanceMeters: 7_000 }, minutes: null };
    const logged = await service.record(USER, corrected, CLOCK);
    expect(logged).toMatchObject({ known: true, metrics: { distanceMeters: 7_000 } });
    expect(written(executionMetrics)).toHaveLength(1);
  });

  it('o print de uma segunda corrida no mesmo dia vira outro treino', async () => {
    const done = { ...run, status: 'DONE', execution: execution({ status: 'COMPLETED' }) };
    const second = { ...ran, metrics: { distanceMeters: 10_000 }, minutes: 55, printed: true };
    const planned = setup([
      [scheduledSessions, [done]],
      [executionMetrics, [{ metrics }]],
    ]);
    expect(await planned.service.record(USER, second, CLOCK)).toBeNull();
    expect(planned.writes).toHaveLength(0);

    const own = setup([
      [sessionExecutions, [execution({ modality: 'RUNNING', status: 'COMPLETED' })]],
      [executionMetrics, [{ metrics }]],
    ]);
    const logged = await own.service.record(USER, { ...second, plannedOn: null }, CLOCK);
    expect(logged).toMatchObject({ known: false, metrics: { distanceMeters: 10_000 } });
    expect(own.written(sessionExecutions)[0]?.op).toBe('insert');
  });
});

describe('treino por conta própria contado na conversa', () => {
  const own = report({ plannedOn: null, minutes: 40, rpe: 6, said: 'treinei braço' });

  it('conta como treino e lembra o do plano que segue marcado', async () => {
    const { service, written } = setup([
      [sessionExecutions, []],
      [scheduledSessions, [session({ id: 'feito', status: 'DONE' }), session()]],
    ]);

    const logged = await service.record(USER, { ...own, performedOn: '2026-12-23' }, CLOCK);

    expect(logged).toMatchObject({ title: null, stillPlanned: 'Força A', known: false });
    expect(written(sessionExecutions)[0]?.values).toMatchObject({
      scheduledSessionId: null,
      planSessionId: null,
      load: 240,
      feedback: 'treinei braço',
    });
    expect(written(scheduledSessions)).toHaveLength(0);
  });

  it('de dias atrás entra como registro atrasado, sem nada marcado', async () => {
    const { service, written } = setup([]);
    const logged = await service.record(USER, { ...own, performedOn: '2026-12-21' }, CLOCK);
    expect(logged).toMatchObject({ stillPlanned: null, performedOn: '2026-12-21' });
    expect(written(sessionExecutions)[0]?.values.loggedLate).toBe(true);
  });

  it('a mesma modalidade no mesmo dia não vira dois treinos', async () => {
    const done = execution({ status: 'PARTIAL', scheduledSessionId: null, rpe: 5, load: 100 });
    const { service, written } = setup([[sessionExecutions, [done]]]);

    const logged = await service.record(USER, { ...own, rpe: null }, CLOCK);

    expect(logged).toMatchObject({ title: null, known: true, minutes: 40, rpe: 5, partial: true });
    expect(written(sessionExecutions)).toEqual([
      expect.objectContaining({
        op: 'update',
        values: { rpe: 5, durationMinutes: 40, load: 200 },
      }),
    ]);
  });

  it('sem base para calcular, a carga que já existia fica', async () => {
    const done = execution({ status: 'COMPLETED', scheduledSessionId: null, load: 90 });
    const { service, written } = setup([[sessionExecutions, [done]]]);
    await service.record(USER, { ...own, rpe: null }, CLOCK);
    expect(written(sessionExecutions)[0]?.values.load).toBe(90);
  });
});

describe('treino contado por engano', () => {
  it('sai do histórico, e o do plano volta para a agenda', async () => {
    const { service, written } = setup([[sessionExecutions, [{ scheduledSessionId: 'forca-a' }]]]);
    expect(await service.remove(USER, 'execucao')).toBe(true);
    expect(written(sessionExecutions)[0]?.op).toBe('delete');
    expect(written(scheduledSessions)[0]?.values).toEqual({ status: 'PLANNED' });
  });

  it('por conta própria não mexe na agenda, e o que não existe não é apagado', async () => {
    const own = setup([[sessionExecutions, [{ scheduledSessionId: null }]]]);
    expect(await own.service.remove(USER, 'execucao')).toBe(true);
    expect(own.written(scheduledSessions)).toHaveLength(0);
    const none = setup([]);
    expect(await none.service.remove(USER, 'execucao')).toBe(false);
  });
});

describe('treino aberto e esquecido', () => {
  const open = (id: string, performedOn: string) => ({
    id,
    userId: USER,
    performedOn,
    timezone: 'America/Sao_Paulo',
  });

  it('com séries feitas vira treino feito no dia seguinte, sem mensagem', async () => {
    const { service, written, events, outbox } = setup([
      [
        sessionExecutions,
        [open('execucao', '2026-12-22'), open('de-hoje', '2026-12-23')],
        [execution({ performedOn: '2026-12-22' })],
      ],
      [scheduledSessions, [session({ scheduledOn: '2026-12-22', status: 'MISSED' })]],
      [executionSets, [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }, { id: '5' }]],
    ]);

    expect(await service.closeForgotten(NOW)).toBe(1);

    expect(written(sessionExecutions)[0]?.values).toMatchObject({
      status: 'PARTIAL',
      load: null,
      finishedAt: NOW,
    });
    expect(written(scheduledSessions)[0]?.values).toEqual({
      status: 'PARTIAL',
      scheduledOn: '2026-12-22',
    });
    expect(events.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ payload: expect.objectContaining({ quiet: true }) }),
    );
    expect(outbox.flushSoon).toHaveBeenCalledOnce();
  });

  it('fora da agenda, fecha com os números do arquivo', async () => {
    const { service, written } = setup([
      [
        sessionExecutions,
        [open('execucao', '2026-12-22')],
        [execution({ modality: 'RUNNING', scheduledSessionId: null })],
      ],
      [executionMetrics, [{ metrics: { movingSeconds: 1_800 } }]],
    ]);
    expect(await service.closeForgotten(NOW)).toBe(1);
    expect(written(sessionExecutions)[0]?.values).toMatchObject({
      status: 'COMPLETED',
      durationMinutes: 30,
      load: null,
    });
    expect(written(scheduledSessions)).toHaveLength(0);
  });

  it('se ele encerrou no meio do caminho, nada muda', async () => {
    const { service, writes } = setup([[sessionExecutions, [open('execucao', '2026-12-22')], []]]);
    expect(await service.closeForgotten(NOW)).toBe(1);
    expect(writes).toHaveLength(0);
  });

  it('sem treino esquecido, não acorda ninguém', async () => {
    const { service, outbox } = setup([[sessionExecutions, []]]);
    expect(await service.closeForgotten()).toBe(0);
    expect(outbox.flushSoon).not.toHaveBeenCalled();
  });
});
