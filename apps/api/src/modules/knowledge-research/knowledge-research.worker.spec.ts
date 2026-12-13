import { describe, expect, it, vi } from 'vitest';

import { KnowledgeResearchController } from './knowledge-research.controller';
import { KnowledgeResearchWorker, RESEARCH_SCHEDULE } from './knowledge-research.worker';

describe('KnowledgeResearchWorker', () => {
  it('agenda a pesquisa toda segunda de manhã e processa o job pedido', async () => {
    let handler: ((job: { data?: unknown }) => unknown) | undefined;
    const workers = {
      create: vi.fn((_queue: string, fn: typeof handler) => {
        handler = fn;
      }),
    };
    const scheduler = { upsertJobScheduler: vi.fn().mockResolvedValue(undefined) };
    const queues = { get: vi.fn().mockReturnValue(scheduler) };
    const research = { research: vi.fn().mockResolvedValue({ suggestions: 0 }) };
    const worker = new KnowledgeResearchWorker(
      workers as never,
      queues as never,
      research as never,
    );

    await worker.onModuleInit();

    expect(workers.create.mock.calls[0]?.[0]).toBe('knowledge-research');
    expect(scheduler.upsertJobScheduler).toHaveBeenCalledWith(
      'knowledge-research-weekly',
      RESEARCH_SCHEDULE,
      { name: 'research', data: {} },
    );
    await handler?.({ data: { gapId: 'g' } });
    await handler?.({});
    expect(research.research.mock.calls).toEqual([[{ gapId: 'g' }], [{}]]);
  });
});

describe('KnowledgeResearchController', () => {
  it('repassa listagem, pedido de tema e decisão ao serviço', async () => {
    const research = {
      list: vi.fn().mockResolvedValue('lista'),
      requestTopic: vi.fn().mockResolvedValue('tema'),
      review: vi.fn().mockResolvedValue('decisão'),
    };
    const controller = new KnowledgeResearchController(research as never);
    const actor = { userId: 'u' } as never;
    expect(await controller.list(actor)).toBe('lista');
    expect(await controller.requestTopic(actor, { topic: 't' })).toBe('tema');
    expect(await controller.review(actor, { suggestionId: 's' })).toBe('decisão');
    expect(research.review).toHaveBeenCalledWith(actor, { suggestionId: 's' });
  });
});
