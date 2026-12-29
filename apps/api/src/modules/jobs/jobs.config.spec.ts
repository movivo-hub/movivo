import { describe, expect, it, vi } from 'vitest';

import {
  backoffDelay,
  buildBullConnection,
  bullPrefix,
  QUEUE,
  QUEUE_REGISTRY,
  type QueueName,
  resolveJobOptions,
} from './jobs.config';

vi.mock('../../core/redis', () => ({
  buildRedisOptions: () => ({ sentinels: [{ host: 'h', port: 1 }], maxRetriesPerRequest: 3 }),
}));

const config = { redis: { keyPrefix: 'movivo' } } as never;

describe('jobs.config', () => {
  it('registra as filas de negócio de §6 mais sanity e dead-letter', () => {
    expect(Object.keys(QUEUE_REGISTRY).sort()).toEqual(
      [
        'ai-response',
        'conversion-sequence',
        'payment-reconciliation',
        'subscription-period-scan',
        'knowledge-processing',
        'knowledge-research',
        'dead-letter',
        'sanity',
        'whatsapp-mirror',
        'whatsapp-outbound',
        'training-daily',
        'check-in',
        'weekly-review',
        'plan-rollover',
        'cycle-reassessment',
        'student-follow-up',
        'outbox-relay',
        'domain-events',
        'plan-generation',
        'protocol-auto-release',
        'medical-exam',
        'wearable-sync',
        'race-fueling',
        'system-watch',
      ].sort(),
    );
  });

  it('mantém os parâmetros fixos de §6 (concorrência, lock, retries, backoff, rate)', () => {
    expect(QUEUE_REGISTRY[QUEUE.planGeneration]).toMatchObject({
      attempts: 3,
      backoffMs: [10_000, 60_000, 300_000],
      concurrency: 3,
      lockMs: 600_000,
    });
    expect(QUEUE_REGISTRY[QUEUE.aiResponse].rateLimit).toEqual({ max: 80, durationMs: 1_000 });
    expect(QUEUE_REGISTRY[QUEUE.whatsappOutbound]).toMatchObject({ concurrency: 10 });
  });

  it('WhatsApp fora por horas não perde o envio, e a conversa insiste por quase meia hora', () => {
    const insistsForMinutes = (queue: QueueName) =>
      Array.from({ length: QUEUE_REGISTRY[queue].attempts - 1 }, (_, index) =>
        backoffDelay(queue, index + 1),
      ).reduce((sum, delay) => sum + delay, 0) / 60_000;
    expect(insistsForMinutes(QUEUE.whatsappOutbound)).toBeGreaterThan(180);
    expect(insistsForMinutes(QUEUE.aiResponse)).toBeGreaterThan(20);
    expect(insistsForMinutes(QUEUE.aiResponse)).toBeLessThan(30);
  });

  it('resolveJobOptions aplica attempts da fila e limpeza central', () => {
    const opts = resolveJobOptions(QUEUE.planGeneration);
    expect(opts.attempts).toBe(3);
    expect(opts.backoff).toEqual({ type: 'custom' });
    expect(opts.removeOnComplete.count).toBeGreaterThan(0);
    expect(opts.removeOnFail.count).toBeGreaterThan(0);
  });

  it('backoffDelay devolve o atraso da tentativa e satura no último', () => {
    expect(backoffDelay(QUEUE.planGeneration, 1)).toBe(10_000);
    expect(backoffDelay(QUEUE.planGeneration, 2)).toBe(60_000);
    expect(backoffDelay(QUEUE.planGeneration, 9)).toBe(300_000);
    expect(backoffDelay(QUEUE.conversionSequence, 1)).toBe(5_000);
  });

  it('buildBullConnection reusa a descoberta via Sentinel e força maxRetriesPerRequest null', () => {
    const conn = buildBullConnection(config);
    expect(conn.sentinels).toEqual([{ host: 'h', port: 1 }]);
    expect(conn.maxRetriesPerRequest).toBeNull();
  });

  it('bullPrefix é namespaced pelo REDIS_KEY_PREFIX', () => {
    expect(bullPrefix(config)).toBe('movivo:bull');
  });
});
