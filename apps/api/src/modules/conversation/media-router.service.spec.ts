import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { MEDIA_EXAM_EVENT, MEDIA_INBOUND_EVENT } from '../../core/event-bus/events';
import {
  BODY_PHOTO_MESSAGE,
  MEAL_PHOTO_FAILED_MESSAGE,
  MediaRouterService,
  OTHER_IMAGE_MESSAGE,
  PHOTO_QUESTION_FALLBACK,
  WORKOUT_SCREEN_MESSAGE,
} from './media-router.service';

const USER = '11111111-1111-4111-8111-111111111111';
const event = (over: Record<string, unknown> = {}) => ({
  userId: USER,
  messageKey: 'msg-1',
  mediaType: 'image/jpeg' as const,
  bytes: Buffer.from('foto'),
  caption: null,
  ...over,
});
const PHOTO = { mediaType: 'image/jpeg', base64: Buffer.from('foto').toString('base64') };

function build(output: Record<string, unknown> | Error = { kind: 'MEAL', confidence: 'HIGH' }) {
  const events = {
    register: vi.fn(() => vi.fn()),
    request: vi.fn().mockResolvedValue(true),
  };
  const runner = {
    run:
      output instanceof Error
        ? vi.fn().mockRejectedValue(output)
        : vi.fn().mockResolvedValue({ output }),
  };
  const foodChat = {
    isExpecting: vi.fn().mockResolvedValue(true),
    logPhoto: vi.fn().mockResolvedValue({ status: 'LOGGED', messages: ['Registrei', 'Boa'] }),
    queryPhoto: vi
      .fn()
      .mockResolvedValue({ status: 'ANSWERED', messages: ['Pelos meus cálculos'] }),
    describePhoto: vi.fn().mockResolvedValue(['arroz (cerca de 150 g)']),
  };
  const store = { persistTurn: vi.fn().mockResolvedValue(undefined) };
  const queues = { enqueue: vi.fn().mockResolvedValue(undefined) };
  const orchestrator = { answerFoodPhoto: vi.fn().mockResolvedValue('Pode sim, com moderação.') };
  const logger = { setContext: vi.fn(), warn: vi.fn() };
  const router = new MediaRouterService(
    events as never,
    runner as never,
    foodChat as never,
    store as never,
    queues as never,
    orchestrator as never,
    logger as never,
  );
  const sent = () => queues.enqueue.mock.calls.map((call) => (call[2] as { text: string }).text);
  return { router, events, runner, foodChat, store, queues, orchestrator, sent };
}

describe('MediaRouterService', () => {
  it('escuta as mídias recebidas e para de escutar ao desligar', () => {
    const { router, events } = build();
    router.onModuleInit();
    expect(events.register).toHaveBeenCalledWith(MEDIA_INBOUND_EVENT, expect.any(Function));
    const handler = (events.register.mock.calls[0] as unknown[])[1] as (e: unknown) => unknown;
    handler(event({ mediaType: 'application/pdf' }));
    expect(events.request).toHaveBeenCalledWith(MEDIA_EXAM_EVENT, expect.anything());
    router.onModuleDestroy();
    const unregister = events.register.mock.results[0]?.value as ReturnType<typeof vi.fn>;
    expect(unregister).toHaveBeenCalled();
  });

  it('foto de prato sem legenda vai para o registro, sabendo se havia lembrete', async () => {
    const { router, runner, foodChat, sent } = build();
    expect(await router.route(event())).toBe(true);
    expect(runner.run.mock.calls[0]?.[1]).toEqual({ caption: null, expectingMeal: true });
    expect(runner.run.mock.calls[0]?.[2]).toMatchObject({ images: [{ type: 'image', ...PHOTO }] });
    expect(foodChat.logPhoto).toHaveBeenCalledWith(USER, PHOTO, null);
    expect(sent()[0]).toMatch(/^Registrei[\s\S]+Boa$/);
  });

  it('pergunta só os números: consulta sem registrar', async () => {
    const { router, foodChat, queues } = build({
      kind: 'MEAL',
      confidence: 'HIGH',
      mealIntent: 'QUERY',
    });
    await router.route(event({ caption: 'quantas calorias tem isso?' }));
    expect(foodChat.queryPhoto).toHaveBeenCalledWith(USER, PHOTO, 'quantas calorias tem isso?');
    expect(foodChat.logPhoto).not.toHaveBeenCalled();
    expect(queues.enqueue.mock.calls[0]?.[3]).toEqual({ jobId: 'agent-message_meal-query_msg-1' });
  });

  it('dúvida sobre a foto vai para a nutricionista e não registra nada', async () => {
    const { router, foodChat, orchestrator, sent } = build({
      kind: 'MEAL',
      confidence: 'HIGH',
      mealIntent: 'ASK',
    });
    await router.route(event({ caption: 'posso comer isso?' }));
    expect(foodChat.describePhoto).toHaveBeenCalledWith(USER, PHOTO, 'posso comer isso?');
    expect(orchestrator.answerFoodPhoto).toHaveBeenCalledWith(USER, 'posso comer isso?', [
      'arroz (cerca de 150 g)',
    ]);
    expect(foodChat.logPhoto).not.toHaveBeenCalled();
    expect(sent()).toEqual(['Pode sim, com moderação.']);
  });

  it('dúvida sem legenda chega à nutricionista com pergunta vazia', async () => {
    const { router, orchestrator } = build({ kind: 'MEAL', confidence: 'HIGH', mealIntent: 'ASK' });
    await router.route(event());
    expect(orchestrator.answerFoodPhoto).toHaveBeenCalledWith(USER, '', ['arroz (cerca de 150 g)']);
  });

  it('dúvida sem alimentos visíveis pede para contar por texto', async () => {
    const { router, foodChat, orchestrator, sent } = build({
      kind: 'MEAL',
      confidence: 'LOW',
      mealIntent: 'ASK',
    });
    foodChat.describePhoto.mockResolvedValueOnce([]);
    await router.route(event());
    expect(orchestrator.answerFoodPhoto).not.toHaveBeenCalled();
    expect(sent()).toEqual([PHOTO_QUESTION_FALLBACK]);
  });

  it('falha ao ler o prato vira um pedido educado de texto ou áudio', async () => {
    const { router, foodChat, sent } = build();
    foodChat.logPhoto.mockRejectedValueOnce(new Error('visão fora'));
    await router.route(event());
    foodChat.logPhoto.mockRejectedValueOnce('falha sem Error');
    await router.route(event({ messageKey: 'msg-2' }));
    expect(sent()).toEqual([MEAL_PHOTO_FAILED_MESSAGE, MEAL_PHOTO_FAILED_MESSAGE]);
  });

  it.each([
    ['WORKOUT_SCREEN', WORKOUT_SCREEN_MESSAGE],
    ['BODY', BODY_PHOTO_MESSAGE],
    ['OTHER', OTHER_IMAGE_MESSAGE],
  ])('%s responde com a orientação fixa', async (kind, text) => {
    const { router, sent, store } = build({ kind, confidence: 'HIGH' });
    expect(await router.route(event())).toBe(true);
    expect(sent()).toEqual([text]);
    expect(store.persistTurn).toHaveBeenCalledWith(
      expect.objectContaining({ direction: 'OUTBOUND', content: text }),
    );
  });

  it('exame e classificação que falha seguem para a leitura de exame', async () => {
    const exam = build({ kind: 'EXAM', confidence: 'HIGH' });
    expect(await exam.router.route(event())).toBe(true);
    expect(exam.events.request).toHaveBeenCalledWith(MEDIA_EXAM_EVENT, expect.anything());
    const failed = build(new AgentTaskError('vision.classify_whatsapp_image', [], []));
    failed.events.request.mockResolvedValueOnce(false);
    expect(await failed.router.route(event())).toBe(false);
  });

  it('erro inesperado na classificação não é engolido', async () => {
    const { router } = build(new Error('rede'));
    await expect(router.route(event())).rejects.toThrow('rede');
  });
});
