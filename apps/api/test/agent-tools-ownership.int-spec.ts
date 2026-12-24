import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { ToolGate } from '../src/core/agents/tool-gate';
import { RedisToolLedger } from '../src/core/agents/tool-ledger';
import { AgentRunner } from '../src/core/agents/agent-runner';
import { BehaviorFlagsReader } from '../src/core/behavior-flags/behavior-flags.reader';
import {
  accessLinkTokens,
  bodyMeasurements,
  coachingDecisions,
  domainEvents,
  exceptionCases,
  foodLogs,
  scheduledSessions,
  trainingAccessTokens,
  users,
} from '../src/core/database/schema';
import { TenantDatabase } from '../src/core/database/tenant-database.service';
import {
  agentTools,
  type AgentToolPorts,
  type FlowReply,
} from '../src/modules/conversation/agent/agent-tools';
import {
  ConversationAgentService,
  type AgentTurnRequest,
} from '../src/modules/conversation/agent/conversation-agent.service';
import { ConversationOrchestrator } from '../src/modules/conversation/orchestrator.service';
import { TrainingDailyScheduler } from '../src/modules/training/training-daily.scheduler';
import { createStudent, fakeRunner } from './plan-fixtures';
import { generatePublished } from './plan-publication';

const NOW = new Date('2026-11-04T15:00:00.000Z');
const TODAY = '2026-11-04';
const WEEK_START = '2026-11-02';
const DAY_OF_A = '2026-11-05';
const DAY_OF_B = '2026-11-06';
const TARGET = '2026-11-08';

type Action = (ports: AgentToolPorts) => Promise<FlowReply>;

const routedRunner = {
  run: async (task: { id: string }, ...rest: unknown[]) => {
    const items = [{ intent: 'TRAINING_QUESTION', text: 'x' }];
    return task.id === 'conversation.route_inbound'
      ? { output: { items, primary: 0, reports: [], reasoning: 'low', confidence: 'HIGH' } }
      : (fakeRunner.run as (...args: unknown[]) => Promise<unknown>)(task, ...rest);
  },
};

let app: INestApplication;
let db: TenantDatabase;
let action: Action;
let acted: FlowReply;
let studentA = '';
let studentB = '';
const created: string[] = [];

const agent = {
  reply: async ({ ports }: AgentTurnRequest) => {
    acted = await action(ports);
    return {
      kind: 'ANSWERED',
      topic: 'TRAINING',
      reply: 'ok',
      needsProfessional: false,
      effects: {
        writesAttempted: 1,
        writesCompleted: 1,
        asked: false,
        forwarded: false,
        literals: [],
        confirmations: [],
        settled: [],
        unsettled: [],
      },
    };
  },
};

async function act(userId: string, text: string, next: Action): Promise<FlowReply> {
  action = next;
  await app.get(ConversationOrchestrator).handle({
    userId,
    text,
    messageIds: [randomUUID()],
    correlationId: randomUUID(),
    now: NOW,
  });
  return acted;
}

async function studentTrainingOn(date: string): Promise<string> {
  const userId = await createStudent(db, created);
  expect(await generatePublished(app, userId, NOW)).toBe('PUBLISHED');
  await db.runAsSystem(async (tx) => {
    const [first] = await tx
      .select({ id: scheduledSessions.id })
      .from(scheduledSessions)
      .where(eq(scheduledSessions.userId, userId))
      .orderBy(asc(scheduledSessions.scheduledOn));
    await tx
      .delete(scheduledSessions)
      .where(and(eq(scheduledSessions.userId, userId), ne(scheduledSessions.id, first?.id ?? '')));
    await tx
      .update(scheduledSessions)
      .set({ status: 'PLANNED', scheduledOn: date, weekStart: WEEK_START })
      .where(eq(scheduledSessions.id, first?.id ?? ''));
  });
  return userId;
}

const snapshotOf = (userId: string) =>
  db.runAsSystem(async (tx) => ({
    sessions: await tx
      .select()
      .from(scheduledSessions)
      .where(eq(scheduledSessions.userId, userId))
      .orderBy(asc(scheduledSessions.id)),
    weights: await tx.select().from(bodyMeasurements).where(eq(bodyMeasurements.userId, userId)),
    meals: await tx.select().from(foodLogs).where(eq(foodLogs.userId, userId)),
    cases: await tx.select().from(exceptionCases).where(eq(exceptionCases.userId, userId)),
    decisions: await tx
      .select()
      .from(coachingDecisions)
      .where(eq(coachingDecisions.userId, userId)),
  }));

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AgentRunner)
    .useValue(routedRunner)
    .overrideProvider(ConversationAgentService)
    .useValue(agent)
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  vi.spyOn(app.get(TrainingDailyScheduler), 'scan').mockResolvedValue({
    status: 'SCANNED',
    eligible: 0,
    sent: 0,
    missed: 0,
  });
  await app.init();
  db = app.get(TenantDatabase);
  vi.spyOn(app.get(BehaviorFlagsReader), 'current').mockResolvedValue({
    ...DEFAULT_BEHAVIOR_FLAGS,
    conversationQuality: 'v2',
    conversationContext: 'turns',
    conversationEngine: 'agent',
  });
  studentA = await studentTrainingOn(DAY_OF_A);
  studentB = await studentTrainingOn(DAY_OF_B);
});

afterAll(async () => {
  if (db && created.length > 0) {
    await db.runAsSystem(async (tx) => {
      await tx.delete(domainEvents).where(inArray(domainEvents.userId, created));
      await tx.delete(accessLinkTokens).where(inArray(accessLinkTokens.userId, created));
      await tx.delete(trainingAccessTokens).where(inArray(trainingAccessTokens.userId, created));
      await tx.delete(users).where(inArray(users.id, created));
    });
  }
  await app?.close();
});

describe('ferramentas do agente com dois alunos', () => {
  it('o dia de treino de B não existe para A', async () => {
    const before = await snapshotOf(studentB);
    const result = await act(studentA, 'passa o de sexta para domingo', (ports) =>
      ports.moveSession(DAY_OF_B, TARGET),
    );
    expect(result.status).toBe('ANSWERED');
    expect(await snapshotOf(studentB)).toEqual(before);
  });

  it('mover, pesar, registrar comida e abrir caso para A só muda A', async () => {
    const before = await snapshotOf(studentB);
    const own = await snapshotOf(studentA);
    const moved = await act(studentA, 'passa o de quinta para domingo', (ports) =>
      ports.moveSession(DAY_OF_A, TARGET),
    );
    expect(moved.status).toBe('EXECUTED');
    await act(studentA, 'pesei 82,5', (ports) => ports.recordWeight(82.5));
    await act(studentA, 'pesei 82', (ports) => ports.recordWeight(82));
    await act(studentA, 'almocei arroz e feijão', (ports) =>
      ports.flow({ intent: 'FOOD_LOG' }, 'Almocei arroz e feijão'),
    );
    await act(studentA, 'quero falar da assinatura', (ports) =>
      ports.openCase('Quer falar sobre a assinatura.'),
    );

    const after = await snapshotOf(studentA);
    expect(
      after.sessions.filter((s) => s.status === 'PLANNED' && s.scheduledOn === TARGET),
    ).toHaveLength(1);
    expect(
      after.weights
        .filter((w) => w.kind === 'WEIGHT' && w.measuredOn === TODAY)
        .map((w) => w.value),
    ).toEqual([82]);
    expect(after.meals.length).toBeGreaterThan(own.meals.length);
    expect(after.cases.length).toBe(own.cases.length + 1);
    expect(await snapshotOf(studentB)).toEqual(before);
  });

  it('pelo portão real: trecho inventado não grava, repetição não duplica e B não muda', async () => {
    const before = await snapshotOf(studentB);
    const weights = async () =>
      (await snapshotOf(studentA)).weights
        .filter((w) => w.kind === 'WEIGHT' && w.measuredOn === TODAY)
        .map((w) => w.value);
    const message = 'pesei 81,4kg hoje';
    const outcomes: string[] = [];
    await act(studentA, message, async (ports) => {
      const gate = new ToolGate(
        agentTools(ports),
        {
          userId: studentA,
          correlationId: randomUUID(),
          today: TODAY,
          now: NOW,
          timezone: 'America/Sao_Paulo',
          currentMessage: message,
        },
        app.get(RedisToolLedger).forStudent(studentA),
        { info: () => undefined },
      );
      const weigh = async (step: number, trecho: string, kg: number) => {
        const args = JSON.stringify({ trecho, kg });
        const answer = await gate.call(
          { id: `p${step}`, name: 'registrar_peso', arguments: args },
          step,
          1_000,
        );
        outcomes.push((JSON.parse(answer) as { status: string }).status);
      };
      await weigh(1, 'pesei 70kg hoje', 70);
      await weigh(2, message, 70);
      await weigh(3, message, 81.4);
      await weigh(4, message, 81.4);
      return { status: 'ANSWERED', reply: null };
    });
    expect(outcomes).toEqual(['INVALIDO', 'INVALIDO', 'DONE', 'ALREADY_DONE']);
    expect(await weights()).toEqual([81.4]);
    expect(await snapshotOf(studentB)).toEqual(before);
  });

  it('a proposta de A não é aplicada pelo sim de B', async () => {
    const agenda = await snapshotOf(studentB);
    action = async () => ({ status: 'ANSWERED', reply: null });
    const orchestrator = app.get(ConversationOrchestrator) as unknown as {
      redis: { set: (key: string, value: string) => Promise<unknown> };
      scheduleProposalKey: (userId: string) => string;
    };
    await orchestrator.redis.set(
      orchestrator.scheduleProposalKey(studentA),
      JSON.stringify({
        intent: 'SESSION_MOVE',
        request: 'MOVE',
        message: 'passa para sábado',
        decided: { decision: 'DECLINE', reply: 'proposta de A', rationale: 'teste' },
        question: 'Posso passar para sábado?',
        askedAt: Date.now(),
      }),
    );
    await act(studentB, 'sim', async () => ({ status: 'ANSWERED', reply: null }));
    expect(await snapshotOf(studentB)).toEqual(agenda);
    const answer = await app.get(ConversationOrchestrator).handle({
      userId: studentA,
      text: 'sim',
      messageIds: [randomUUID()],
      correlationId: randomUUID(),
      now: NOW,
    });
    expect(answer.reply).toBe('proposta de A');
  });
});
