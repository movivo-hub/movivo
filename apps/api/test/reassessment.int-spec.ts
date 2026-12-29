import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { AgentRunner, AgentTaskError } from '../src/core/agents/agent-runner';
import {
  accessLinkTokens,
  conversations,
  cycleReassessments,
  domainEvents,
  exceptionCases,
  sessionExecutions,
  studentConstraints,
  studentGoals,
  trainingAccessTokens,
  trainingPlans,
  users,
} from '../src/core/database/schema';
import { TenantDatabase } from '../src/core/database/tenant-database.service';
import { QUEUE } from '../src/modules/jobs/jobs.config';
import { QueueManager } from '../src/modules/jobs/queue-manager.service';
import { addDays } from '../src/modules/planning/calc/week-planner';
import { currentCycleOf } from '../src/modules/reassessment/current-cycle';
import { CycleRenewalService } from '../src/modules/reassessment/cycle-renewal.service';
import { reassessmentAnswers } from '../src/modules/reassessment/reassessment-answers.fixture';
import {
  cycleReviewTask,
  cycleWrapUpTask,
  type CycleReview,
  type CycleReviewInput,
} from '../src/modules/reassessment/reassessment-tasks';
import { ReassessmentService } from '../src/modules/reassessment/reassessment.service';
import { TrainingLinkService } from '../src/modules/training/training-link.service';
import { createStudent, fakeRunner } from './plan-fixtures';
import { generatePublished, releaseOptionalProtocols } from './plan-publication';

const ZONE = 'America/Sao_Paulo';
const START = new Date('2026-11-04T15:00:00.000Z');
const at = (day: string) => new Date(`${day}T19:00:00.000Z`);

const review = (studentChanges: CycleReview['studentChanges']): CycleReview => ({
  summary: 'Você fez a maior parte dos treinos e o peso caiu de 80 para 78 kg no ciclo.',
  achievements: ['Peso de 80 para 78 kg.'],
  gaps: [],
  comparison: [],
  goalStatus: studentChanges.goal ? 'CHANGED' : 'ON_TRACK',
  nextCycle: {
    training: {
      mesocycle: 'HYPERTROPHY',
      focus: 'Subir o volume aos poucos nos exercícios principais.',
      volume: 'MAINTAIN',
      changes: [],
      includeDeloadMesocycle: false,
    },
    nutrition: {
      focus: 'Proteína distribuída no dia e mais frutas.',
      energy: 'DECREASE',
      healthFocus: [],
      changes: [],
    },
  },
  professionalFlags: [],
  studentChanges,
});

let app: INestApplication;
let db: TenantDatabase;
let reassessments: ReassessmentService;
let renewal: CycleRenewalService;
let analysis: CycleReview | null = null;
const analyzed: CycleReviewInput[] = [];
const created: string[] = [];

const runner = {
  async run(...args: Parameters<typeof fakeRunner.run>) {
    const [task, input] = args;
    const base = { modelRunIds: [], correctionRounds: 0, stateVersion: 0, costBrl: 0 };
    if (task.id === cycleReviewTask.id) {
      analyzed.push(input as CycleReviewInput);
      if (!analysis) throw new AgentTaskError(task.id, [], []);
      return { ...base, output: analysis };
    }
    if (task.id === cycleWrapUpTask.id) {
      return { ...base, output: { messages: ['Fechamos mais um ciclo.', 'Já monto o próximo.'] } };
    }
    return fakeRunner.run(...args);
  },
};

const planOf = (userId: string) =>
  db.runAsSystem((tx) =>
    tx
      .select()
      .from(trainingPlans)
      .where(eq(trainingPlans.userId, userId))
      .orderBy(desc(trainingPlans.version)),
  );
const rowOf = async (userId: string) => {
  const [row] = await db.runAsSystem((tx) =>
    tx.select().from(cycleReassessments).where(eq(cycleReassessments.userId, userId)),
  );
  if (!row) throw new Error('reavaliação não encontrada');
  return row;
};

async function studentAtCycleEnd() {
  const userId = await createStudent(db, created);
  expect(await generatePublished(app, userId, START)).toBe('PUBLISHED');
  const cycle = await db.runAsUser(userId, 'USER', (tx) => currentCycleOf(tx, userId));
  if (!cycle) throw new Error('aluno sem ciclo');
  return { userId, lastDay: cycle.lastDay };
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AgentRunner)
    .useValue(runner)
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  db = app.get(TenantDatabase);
  reassessments = app.get(ReassessmentService);
  renewal = app.get(CycleRenewalService);
  const queues = app.get(QueueManager);
  const enqueue = queues.enqueue.bind(queues);
  vi.spyOn(queues, 'enqueue').mockImplementation(async (...args) => {
    if (args[0] !== QUEUE.cycleReassessment) await enqueue(...args);
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  if (db && created.length > 0) {
    await db.runAsSystem(async (tx) => {
      await tx.delete(domainEvents).where(inArray(domainEvents.userId, created));
      await tx.delete(conversations).where(inArray(conversations.userId, created));
      await tx.delete(accessLinkTokens).where(inArray(accessLinkTokens.userId, created));
      await tx.delete(trainingAccessTokens).where(inArray(trainingAccessTokens.userId, created));
      await tx.delete(users).where(inArray(users.id, created));
    });
  }
  await app?.close();
});

describe('fim de ciclo', () => {
  it('a resposta do aluno vira cadastro atualizado e próximo ciclo, uma vez só', async () => {
    const { userId, lastDay } = await studentAtCycleEnd();
    const closing = at(lastDay);
    await expect(reassessments.openDue(userId, ZONE, at(addDays(lastDay, -1)))).resolves.toEqual({
      status: 'SKIPPED',
      reason: 'NOT_DUE',
    });
    await expect(reassessments.openDue(userId, ZONE, closing)).resolves.toMatchObject({
      status: 'OPENED',
      cycleEndedOn: lastDay,
    });
    await expect(reassessments.openDue(userId, ZONE, closing)).resolves.toMatchObject({
      reason: 'ALREADY_OPENED',
    });
    await expect(app.get(TrainingLinkService).current(userId)).resolves.toMatchObject({
      reassessment: expect.stringContaining('/reavaliacao/'),
      checkIn: null,
    });

    const { id } = await rowOf(userId);
    await reassessments.submit(
      userId,
      id,
      reassessmentAnswers({
        measurements: [{ kind: 'WEIGHT', value: 78, method: 'SCALE', measuredOn: lastDay }],
        goals: { stillTheSame: false, notes: 'Agora quero emagrecer.' },
        nutrition: { difficulties: '', newRestrictions: 'Sem lactose.' },
      }),
      closing,
    );
    analysis = review({
      goal: 'FAT_LOSS',
      food: [{ type: 'DIETARY_RESTRICTION', restriction: 'LACTOSE_FREE' }],
    });
    await expect(renewal.handle(userId, id, closing)).resolves.toEqual({
      status: 'PLANNED',
      generation: 'PENDING_REVIEW',
    });
    await expect(renewal.handle(userId, id, closing)).resolves.toMatchObject({
      reason: 'ALREADY_HANDLED',
    });

    const goals = await db.runAsSystem((tx) =>
      tx
        .select()
        .from(studentGoals)
        .where(eq(studentGoals.userId, userId))
        .orderBy(desc(studentGoals.version)),
    );
    expect(goals[0]).toMatchObject({ version: 2, declared: { primary: 'FAT_LOSS' } });
    const restrictions = await db.runAsSystem((tx) =>
      tx
        .select({ constraint: studentConstraints.constraint })
        .from(studentConstraints)
        .where(
          and(
            eq(studentConstraints.userId, userId),
            eq(studentConstraints.kind, 'DIETARY_RESTRICTION'),
          ),
        ),
    );
    expect(JSON.stringify(restrictions)).toContain('LACTOSE_FREE');

    await releaseOptionalProtocols(app, userId, closing);
    const plans = await planOf(userId);
    expect(plans.map(({ version, status }) => `${version}:${status}`)).toEqual([
      '2:ACTIVE',
      '1:SUPERSEDED',
    ]);
    expect(plans[0]?.startsOn).toBe(addDays(lastDay, 1));
  });

  it('sem resposta, o ciclo de quem treinou é renovado com o que foi registrado', async () => {
    const { userId, lastDay } = await studentAtCycleEnd();
    await reassessments.openDue(userId, ZONE, at(lastDay));
    const deadline = at(addDays(lastDay, 7));
    await expect(reassessments.renewUnanswered(userId, ZONE, deadline)).resolves.toBe(false);

    await db.runAsSystem((tx) =>
      tx.insert(sessionExecutions).values({
        userId,
        modality: 'STRENGTH',
        performedOn: addDays(lastDay, 2),
        source: 'LINK',
        status: 'COMPLETED',
      }),
    );
    await expect(
      reassessments.renewUnanswered(userId, ZONE, at(addDays(lastDay, 6))),
    ).resolves.toBe(false);
    await expect(reassessments.renewUnanswered(userId, ZONE, deadline)).resolves.toBe(true);

    const { id, submittedAt } = await rowOf(userId);
    expect(submittedAt).toBeNull();
    analysis = review({ goal: null, food: [] });
    await expect(renewal.handle(userId, id, deadline)).resolves.toMatchObject({
      status: 'PLANNED',
    });
    expect(analyzed.at(-1)).toMatchObject({ answers: null });
    expect((await planOf(userId))[0]).toMatchObject({ version: 2, status: 'DRAFT' });
  });

  it('análise que falha abre um caso, e resolvê-lo retoma a mesma reavaliação', async () => {
    const { userId, lastDay } = await studentAtCycleEnd();
    const closing = at(lastDay);
    await reassessments.openDue(userId, ZONE, closing);
    const { id } = await rowOf(userId);
    await reassessments.submit(userId, id, reassessmentAnswers(), closing);
    analysis = null;
    await expect(renewal.handle(userId, id, closing)).resolves.toMatchObject({ status: 'FAILED' });
    const [failure] = await db.runAsSystem((tx) =>
      tx
        .select()
        .from(exceptionCases)
        .where(and(eq(exceptionCases.userId, userId), eq(exceptionCases.kind, 'DECISION_FAILURE'))),
    );
    expect(failure?.subject).toMatchObject({ reassessmentId: id });

    await expect(reassessments.retryFromCase(userId, failure?.id ?? '', 'tentativa')).resolves.toBe(
      true,
    );
    analysis = review({ goal: null, food: [] });
    await expect(renewal.handle(userId, id, closing)).resolves.toMatchObject({
      status: 'PLANNED',
    });
  });
});
