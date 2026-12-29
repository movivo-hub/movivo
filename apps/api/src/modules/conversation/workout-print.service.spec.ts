import { describe, expect, it, vi } from 'vitest';

import { WHATSAPP_BUBBLE_SEPARATOR } from '../jobs/whatsapp-outbound.contract';
import type { LoggedWorkout, WorkoutReport } from '../training/workout-log';
import { CHECK_PRINT_MESSAGE, oldPrintMessage, UNREADABLE_PRINT_MESSAGE } from './messages';
import { WorkoutPrintService } from './workout-print.service';

const USER = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-12-23T21:00:00Z');
const IMAGE = { mediaType: 'image/png' as const, base64: 'AAAA' };
const METRICS = { distanceMeters: 5_020, movingSeconds: 1_694, avgPaceSecondsPerKm: 337 };
const PRINT = {
  kind: 'RUNNING',
  metrics: METRICS,
  date: null as string | null,
  confidence: 'HIGH',
};
const LOGGED: LoggedWorkout = {
  title: 'Corrida leve',
  performedOn: '2026-12-23',
  partial: false,
  minutes: 28,
  rpe: null,
  metrics: METRICS,
  known: false,
  moved: null,
  stillPlanned: null,
};

function setup(print: object = {}) {
  const runner = { run: vi.fn().mockResolvedValue({ output: { ...PRINT, ...print } }) };
  const store = { loadUser: vi.fn().mockResolvedValue({ timezone: 'America/Sao_Paulo' }) };
  const workouts = {
    record: vi.fn(
      async (_userId: string, _report: WorkoutReport): Promise<LoggedWorkout | null> => LOGGED,
    ),
  };
  const chat = { push: vi.fn().mockResolvedValue('ENQUEUED') };
  const service = new WorkoutPrintService(
    runner as never,
    store as never,
    workouts as never,
    chat as never,
  );
  const record = (caption: string | null = null, now = NOW) =>
    service.record(USER, { image: IMAGE, caption, messageKey: 'm1' }, now);
  const reports = () => workouts.record.mock.calls.map(([, report]) => report);
  return { service, runner, workouts, chat, record, reports };
}

describe('print do relógio mandado na conversa', () => {
  it('vira treino registrado com os números lidos', async () => {
    const { runner, record, reports } = setup();
    expect(await record('corrida de hoje')).toContain('5,02 km, 28 minutos, ritmo de 5:37 por km');
    expect(runner.run.mock.calls[0]?.[1]).toEqual({ expectedModality: null, today: '2026-12-23' });
    expect(reports()).toEqual([
      {
        performedOn: '2026-12-23',
        plannedOn: '2026-12-23',
        modality: 'RUNNING',
        partial: false,
        minutes: 28,
        rpe: null,
        said: 'corrida de hoje',
        metrics: METRICS,
        printed: true,
      },
    ]);
  });

  it.each([
    ['a data que aparece no print', '2026-12-21', null, '2026-12-21'],
    ['o ontem da legenda', null, 'essa foi ontem', '2026-12-22'],
    ['hoje, quando a data do print é impossível', '2026-12-30', null, '2026-12-23'],
    ['hoje, quando a data do print não é uma data', '2 de nov.', null, '2026-12-23'],
  ])('o dia é %s', async (_title, date, caption, day) => {
    const { record, reports } = setup({ date });
    await record(caption);
    expect(reports()[0]).toMatchObject({ performedOn: day, plannedOn: day });
  });

  it('treino de semanas atrás não entra na semana de agora', async () => {
    const { workouts, record } = setup({ date: '2026-12-10' });
    expect(await record()).toBe(oldPrintMessage('2026-12-10'));
    expect(workouts.record).not.toHaveBeenCalled();
  });

  it('sem treino do plano dessa modalidade no dia, fica como treino por conta própria', async () => {
    const { workouts, record, reports } = setup({
      kind: 'CYCLING',
      metrics: { elapsedSeconds: 20 },
    });
    workouts.record.mockResolvedValueOnce(null);
    expect(await record()).toContain('Corrida leve');
    expect(reports()).toEqual([
      expect.objectContaining({ plannedOn: '2026-12-23', modality: 'EXTERNAL_SPORT', minutes: 1 }),
      expect.objectContaining({ plannedOn: null }),
    ]);
  });

  it('a pergunta da legenda vai para a conversa e não vira comentário do treino', async () => {
    const { chat, record, reports } = setup({ metrics: { distanceMeters: 5_020 } });
    const reply = await record('meu ritmo foi bom?');
    expect(reports()[0]).toMatchObject({ said: '', minutes: null });
    expect(chat.push).toHaveBeenCalledWith(USER, {
      text: 'meu ritmo foi bom?',
      ts: NOW.getTime(),
      messageId: 'print_m1',
      replyTo: reply,
    });
  });

  it('leitura com dúvida registra e pede para conferir', async () => {
    const { chat, record } = setup({ confidence: 'MEDIUM' });
    const reply = await record();
    expect(reply.split(WHATSAPP_BUBBLE_SEPARATOR)[1]).toBe(CHECK_PRINT_MESSAGE);
    expect(chat.push).not.toHaveBeenCalled();
  });

  it.each([
    ['não é treino', { kind: 'NOT_A_WORKOUT' }],
    ['não tem números', { metrics: {} }],
    ['está ilegível', { confidence: 'LOW' }],
  ])('print que %s pede os números por texto', async (_title, print) => {
    const { workouts, record } = setup(print);
    expect(await record()).toBe(UNREADABLE_PRINT_MESSAGE);
    expect(workouts.record).not.toHaveBeenCalled();
  });

  it('se nada pôde ser registrado, não diz que registrou', async () => {
    const { service, workouts } = setup();
    workouts.record.mockResolvedValue(null);
    expect(await service.record(USER, { image: IMAGE, caption: null, messageKey: 'm1' })).toBe(
      UNREADABLE_PRINT_MESSAGE,
    );
  });
});
