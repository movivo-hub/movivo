import { describe, expect, it, vi } from 'vitest';

import { RedisKeyBuilder } from '../../core/redis/redis-key.util';
import { StudentMessageQueue } from './student-message-queue';

const USER = '33333333-3333-4333-8333-333333333333';

function setup() {
  const taken = new Set<string>();
  const redis = {
    rpush: vi.fn(async () => 1),
    expire: vi.fn(async () => 1),
    set: vi.fn(async (key: string) => {
      if (taken.has(key)) return null;
      taken.add(key);
      return 'OK';
    }),
  };
  const enqueue = vi.fn(async () => 'job');
  const queue = new StudentMessageQueue(redis as never, new RedisKeyBuilder('movivo'), {
    enqueue,
  } as never);
  return { queue, redis, enqueue };
}

describe('fila de mensagens do aluno', () => {
  it('a primeira abre a janela de resposta e a segunda entra na mesma', async () => {
    const { queue, redis, enqueue } = setup();
    const first = { text: 'quero trocar', ts: 10, messageId: 'a', replyTo: 'Como foi?' };
    expect(await queue.push(USER, first)).toBe('ENQUEUED');
    expect(await queue.push(USER, { text: 'o leg press', ts: 11, messageId: 'b' })).toBe('JOINED');
    expect(redis.rpush).toHaveBeenNthCalledWith(1, expect.any(String), JSON.stringify(first));
    expect(redis.rpush).toHaveBeenCalledTimes(2);
    expect(enqueue).toHaveBeenCalledOnce();
    expect(enqueue).toHaveBeenCalledWith(
      'ai-response',
      'agent-response',
      {
        userId: USER,
        batchKey: expect.stringContaining('ai-response:batch'),
        correlationId: expect.any(String),
        enqueuedAt: 10,
      },
      { delay: 15_000 },
    );
  });
});
