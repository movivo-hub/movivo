import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import {
  conversations,
  messageQualityReviews,
  modelRuns,
  users,
} from '../src/core/database/schema';
import { TenantDatabase } from '../src/core/database/tenant-database.service';
import { AiQualityService } from '../src/modules/admin/system/ai-quality.service';
import { AgentsPanelService } from '../src/modules/agents-panel/agents-panel.service';

const NOW = new Date('2041-03-15T15:00:00.000Z');
const SUNDAY_NIGHT = new Date('2041-03-11T02:00:00.000Z');
const TUESDAY = new Date('2041-03-12T15:00:00.000Z');
const BEFORE_PERIOD = new Date('2041-01-01T15:00:00.000Z');

let app: INestApplication;
let db: TenantDatabase;
const created: string[] = [];

const run = (userId: string | null, over: Partial<typeof modelRuns.$inferInsert>) => ({
  userId,
  taskId: 'conversation.agent',
  promptVersion: 'v',
  tier: 'STANDARD',
  dataClass: 'HEALTH',
  status: 'COMPLETED',
  attempt: 1,
  costBrl: 0.1,
  latencyMs: 1_000,
  inputSnapshot: {},
  createdAt: TUESDAY,
  ...over,
});

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  db = app.get(TenantDatabase);
  const rows = await db.runAsSystem((tx) =>
    tx
      .insert(users)
      .values(
        ['a', 'b'].map((name) => ({
          name: `Aluno ${name}`,
          email: `ai-quality-${name}-${Date.now()}@example.invalid`,
          phoneNumber: `+55119${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
        })),
      )
      .returning({ id: users.id }),
  );
  created.push(...rows.map(({ id }) => id));
  const [a, b] = created as [string, string];
  await db.runAsSystem(async (tx) => {
    await tx
      .insert(modelRuns)
      .values([
        run(a, { inputSnapshot: { loopId: 'l1', step: 1 } }),
        run(a, { inputSnapshot: { loopId: 'l1', step: 2, correction: 1 }, latencyMs: 2_000 }),
        run(b, { inputSnapshot: { loopId: 'l2', step: 1 }, costBrl: 0.4 }),
        run(b, { taskId: 'nutrition.resolve_food', status: 'FAILED', latencyMs: 0, costBrl: 0 }),
        run(a, { createdAt: BEFORE_PERIOD, costBrl: 9 }),
      ]);
    const review = (over: Partial<typeof messageQualityReviews.$inferInsert>) => ({
      userId: a,
      dedupeId: 'q',
      flow: 'training',
      checks: {},
      verdict: 'OK',
      createdAt: TUESDAY,
      ...over,
    });
    await tx.insert(messageQualityReviews).values([
      review({ dedupeId: 'q1', judged: true, scores: { accuracy: 5, depth: 3, clarity: 4 } }),
      review({
        dedupeId: 'q2',
        judged: true,
        scores: { accuracy: 4, depth: 2, clarity: 4 },
        createdAt: SUNDAY_NIGHT,
      }),
      review({ dedupeId: 'q3', flow: 'nutrition', verdict: 'REVIEW' }),
    ]);
    const turn = (sourceType: string | null, direction: 'INBOUND' | 'OUTBOUND' = 'OUTBOUND') => ({
      userId: a,
      direction,
      content: 'x',
      sourceType,
      createdAt: TUESDAY,
    });
    await tx
      .insert(conversations)
      .values([
        turn('CHAT_REPLY'),
        turn('CHAT_REPLY'),
        turn('FIXED_TECHNICAL'),
        turn('TRAINING_LINK'),
        turn(null),
        turn('GUARDED_TURN', 'INBOUND'),
      ]);
  });
});

afterAll(async () => {
  await db.runAsSystem(async (tx) => {
    await tx.delete(modelRuns).where(inArray(modelRuns.userId, created));
    await tx.delete(messageQualityReviews).where(inArray(messageQualityReviews.userId, created));
    await tx.delete(conversations).where(inArray(conversations.userId, created));
    await tx.delete(users).where(inArray(users.id, created));
  });
  await app.close();
});

describe('painel de qualidade da IA', () => {
  it('soma só o período, por semana de São Paulo, e junta os passos da mesma execução', async () => {
    const { data } = await app.get(AiQualityService).overview(30, NOW);

    expect(data.chat).toEqual({ replies: 3, fixed: [{ kind: 'FIXED_TECHNICAL', total: 1 }] });
    expect(data.weeks).toEqual([
      {
        week: '2041-03-11',
        replies: 3,
        fixedReplies: 1,
        calls: 4,
        corrections: 1,
        costBrl: 0.6,
        students: 2,
      },
    ]);
    expect(data.tasks).toEqual([
      {
        taskId: 'conversation.agent',
        calls: 3,
        failed: 0,
        corrections: 1,
        p50Ms: 2_000,
        p95Ms: 2_900,
        costBrl: 0.6,
      },
      {
        taskId: 'nutrition.resolve_food',
        calls: 1,
        failed: 1,
        corrections: 0,
        p50Ms: null,
        p95Ms: null,
        costBrl: 0,
      },
    ]);
    expect(data.cost).toMatchObject({ totalBrl: 0.6, students: 2 });
    expect(data.cost.averageBrl).toBeCloseTo(0.3);
    expect(data.cost.medianBrl).toBeCloseTo(0.3);

    const training = data.scores.filter((row) => row.flow === 'training');
    expect(training).toEqual([
      expect.objectContaining({ week: null, reviewed: 2, accuracy: 4.5, depth: 2.5, clarity: 4 }),
      expect.objectContaining({ week: '2041-03-11', accuracy: 5 }),
      expect.objectContaining({ week: '2041-03-04', accuracy: 4 }),
    ]);
    expect(data.scores).toContainEqual({
      week: '2041-03-11',
      flow: null,
      reviewed: 2,
      judged: 1,
      needsReview: 1,
      accuracy: 5,
      depth: 3,
      clarity: 4,
    });
  });

  it('a tela de custos dos agentes só conta como falha a chamada que falhou', async () => {
    const { byTask } = await app.get(AgentsPanelService).costs(30, NOW);
    expect(byTask.map(({ taskId, calls, failed }) => [taskId, calls, failed])).toEqual([
      ['conversation.agent', 3, 0],
      ['nutrition.resolve_food', 1, 1],
    ]);
  });
});
