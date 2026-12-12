import { describe, expect, it, vi } from 'vitest';

import { ExceptionAlertHandler } from './exception-alert.handler';

function build(row: { kind: string; priority: string } | undefined) {
  const tx = {
    select: () => ({
      from: () => ({ where: () => Promise.resolve(row ? [row] : []) }),
    }),
  };
  const db = { runAsSystem: <T>(work: (t: typeof tx) => Promise<T>) => work(tx) };
  const queues = { enqueue: vi.fn().mockResolvedValue(undefined) };
  const handlers = { register: vi.fn() };
  const logger = { setContext: vi.fn(), warn: vi.fn() };
  const handler = new ExceptionAlertHandler(
    handlers as never,
    db as never,
    queues as never,
    logger as never,
  );
  return { handler, queues, handlers };
}

const event = (exceptionCaseId?: string) =>
  ({ payload: exceptionCaseId ? { exceptionCaseId } : {} }) as never;

describe('alerta da Fila no WhatsApp da equipe', () => {
  it('se registra nos eventos de caso aberto', () => {
    const { handler, handlers } = build(undefined);
    handler.onModuleInit();
    expect(handlers.register).toHaveBeenCalledWith(handler);
  });

  it('caso urgente ou de prioridade alta avisa a equipe', async () => {
    const { handler, queues } = build({ kind: 'SAFETY', priority: 'URGENT' });
    await handler.handle(event('caso-1'));
    expect(queues.enqueue).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(queues.enqueue.mock.calls[0])).toContain('sinal de segurança');
  });

  it('falha na criação do protocolo fica só na Fila, sem WhatsApp', async () => {
    const { handler, queues } = build({ kind: 'DECISION_FAILURE', priority: 'HIGH' });
    await handler.handle(event('caso-2'));
    expect(queues.enqueue).not.toHaveBeenCalled();
  });

  it('sem caso, caso sumido ou prioridade comum: nada é enviado', async () => {
    await build(undefined).handler.handle(event());
    const missing = build(undefined);
    await missing.handler.handle(event('caso-3'));
    expect(missing.queues.enqueue).not.toHaveBeenCalled();
    const normal = build({ kind: 'PROTOCOL_REVIEW', priority: 'NORMAL' });
    await normal.handler.handle(event('caso-4'));
    expect(normal.queues.enqueue).not.toHaveBeenCalled();
  });
});
