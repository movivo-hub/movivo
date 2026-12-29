import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { inArray } from 'drizzle-orm';
import { type Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { modelRuns } from '../src/core/database/schema';
import { TenantDatabase } from '../src/core/database/tenant-database.service';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../src/core/redis';
import { SystemOpsService } from '../src/modules/admin/system/system-ops.service';
import { SystemWatchService } from '../src/modules/admin/system/system-watch.service';
import { QUEUE } from '../src/modules/jobs/jobs.config';
import { QueueManager } from '../src/modules/jobs/queue-manager.service';
import { EVOLUTION_TRANSPORT } from '../src/modules/whatsapp/evolution-transport';

const MINUTE = 60_000;
const VENDOR = `VIGIA_${randomUUID().slice(0, 8).toUpperCase()}`;

let app: INestApplication;
let db: TenantDatabase;
let queues: QueueManager;
let watch: SystemWatchService;
let clearMemory: () => Promise<unknown>;
const created: string[] = [];
const told: string[] = [];

async function record(over: Partial<typeof modelRuns.$inferInsert>): Promise<void> {
  const rows = await db.runAsSystem((tx) =>
    tx
      .insert(modelRuns)
      .values({
        taskId: 'conversation.agent',
        promptVersion: 'v',
        tier: 'STANDARD',
        dataClass: 'HEALTH',
        status: 'COMPLETED',
        attempt: 1,
        costBrl: 0,
        latencyMs: 1,
        inputSnapshot: {},
        ...over,
      })
      .returning({ id: modelRuns.id }),
  );
  created.push(...rows.map(({ id }) => id));
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MINUTE);
const aboutVendor = () => told.filter((text) => text.includes(VENDOR));

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EVOLUTION_TRANSPORT)
    .useValue({ hasCredentials: () => false, currentInstanceName: async () => null })
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  db = app.get(TenantDatabase);
  queues = app.get(QueueManager);
  watch = app.get(SystemWatchService);
  vi.spyOn(queues, 'enqueue').mockImplementation(async (queue, _name, data) => {
    expect(queue).toBe(QUEUE.whatsappOutbound);
    told.push((data as { text: string }).text);
    return 'aviso';
  });
  const key = app.get<RedisKeyBuilder>(REDIS_KEY_BUILDER).global('system-watch', 'open');
  clearMemory = () => app.get<Redis>(REDIS_CLIENT).del(key);
  await clearMemory();
  await queues.deadLetterQueue().obliterate({ force: true });
});

afterEach(() => told.splice(0));

afterAll(async () => {
  await clearMemory();
  await queues.deadLetterQueue().obliterate({ force: true });
  if (created.length > 0) {
    await db.runAsSystem((tx) => tx.delete(modelRuns).where(inArray(modelRuns.id, created)));
  }
  await app.close();
});

describe('vigia do sistema com banco e filas de verdade', () => {
  it('recusa coberta por outro fornecedor avisa e aparece no painel', async () => {
    await record({ vendor: VENDOR, model: 'm', createdAt: minutesAgo(30) });
    await record({
      vendor: 'RESERVA',
      model: 'r',
      attempt: 2,
      inputSnapshot: { failover: `${VENDOR}:VENDOR_AUTH:m` },
      createdAt: minutesAgo(20),
    });

    await watch.check();

    expect(aboutVendor()).toHaveLength(1);
    expect(aboutVendor()[0]).toContain('está recusando as chamadas de IA');
    const { data } = await app.get(SystemOpsService).overview();
    expect(data.ai.errors).toContainEqual(
      expect.objectContaining({ vendor: VENDOR, model: 'm', errorCode: 'VENDOR_AUTH', count: 1 }),
    );
  });

  it('resposta do fornecedor depois da recusa encerra o aviso', async () => {
    await record({ vendor: VENDOR, model: 'm', createdAt: minutesAgo(10) });
    await watch.check();
    expect(aboutVendor()).toEqual([]);
  });

  it('duas falhas passageiras não avisam; a terceira seguida avisa', async () => {
    const timeout = { vendor: VENDOR, model: 'm', status: 'FAILED', errorCode: 'VENDOR_TIMEOUT' };
    await record({ ...timeout, createdAt: minutesAgo(6) });
    await record({ ...timeout, createdAt: minutesAgo(5) });
    await watch.check();
    expect(aboutVendor()).toEqual([]);

    await record({ ...timeout, createdAt: minutesAgo(4) });
    await watch.check();
    expect(aboutVendor()[0]).toContain('falhou nas últimas 3 chamadas de IA');
  });

  it('tarefa que falhou de vez avisa com o nome da fila, só uma vez por dia', async () => {
    const lost = (queue: string) =>
      queues.deadLetterQueue().add('dead-letter', { queue, jobId: '1', name: 'x', data: {} });
    await lost(QUEUE.planGeneration);
    await lost(QUEUE.whatsappOutbound);

    await watch.check();
    await watch.check();

    const lostJobs = told.filter((text) => text.includes('falharam de vez'));
    expect(lostJobs).toHaveLength(1);
    expect(lostJobs[0]).toContain('2 tarefas falharam de vez nas últimas 24 horas');
  });
});
