import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { AgentRunner, AgentTaskError } from '../src/core/agents/agent-runner';
import {
  coachingDecisions,
  coachingProposals,
  domainEvents,
  exceptionCases,
  fuelingTrials,
  planSessions,
  raceFuelingProtocols,
  scheduledSessions,
  sessionExecutions,
  studentGoals,
  studentProfiles,
  studentRaces,
  trainingPlans,
  users,
} from '../src/core/database/schema';
import { TenantDatabase } from '../src/core/database/tenant-database.service';
import { ExceptionsService } from '../src/modules/exceptions/exceptions.service';
import { QueueManager } from '../src/modules/jobs/queue-manager.service';
import { RaceFuelingService } from '../src/modules/races/race-fueling.service';
import { RaceService, type FuelingJob } from '../src/modules/races/race.service';
import { createStudent } from './plan-fixtures';

let app: INestApplication;
let db: TenantDatabase;
let races: RaceService;
let fueling: RaceFuelingService;
let enqueue: ReturnType<typeof vi.fn>;
const created: string[] = [];

const DAY = 86_400_000;

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('registro esperado não encontrado');
  return value;
}
const isoIn = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

beforeAll(async () => {
  const runner = {
    run: async (task: { id: string }) => {
      const output = (() => {
        switch (task.id) {
          case 'races.intake':
            return {
              action: 'REGISTER',
              raceId: null,
              race: {
                kind: 'ROAD_RUN',
                name: 'Meia Maratona do Rio',
                date: '2027-06-13',
                distanceMeters: 21_097,
                goalType: 'TIME',
                targetSeconds: 5_400,
                startTime: '07:00',
                climate: null,
                elevationGainMeters: null,
                secondary: false,
              },
              reference: { distanceMeters: 21_097, seconds: 10_680, on: null },
              weeklyKm: 20,
              longestRunKm: null,
              bodyMassKg: null,
              resultSeconds: null,
              reply: '',
            };
          case 'races.explain_assessment':
            return { reply: 'Explicação da análise da prova.' };
          case 'races.read_fueling_feedback':
            return {
              complete: true,
              feedback: {
                followedPlan: 'FULL',
                giDistress: 7,
                symptoms: ['NAUSEA'],
                energyLate: 3,
                muscleCramps: false,
              },
              question: '',
            };
          default:
            throw new AgentTaskError(task.id, [], []);
        }
      })();
      return {
        output,
        modelRunIds: [],
        correctionRounds: 0,
        stateVersion: 0,
        methodologyVersions: {},
        costBrl: 0,
        promptVersion: 'test',
      };
    },
  };
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AgentRunner)
    .useValue(runner)
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  db = app.get(TenantDatabase);
  races = app.get(RaceService);
  fueling = app.get(RaceFuelingService);
  enqueue = vi.spyOn(app.get(QueueManager), 'enqueue').mockResolvedValue('job') as never;
});

afterAll(async () => {
  if (db && created.length > 0) {
    await db.runAsSystem(async (tx) => {
      await tx.delete(fuelingTrials).where(inArray(fuelingTrials.userId, created));
      await tx.delete(raceFuelingProtocols).where(inArray(raceFuelingProtocols.userId, created));
      await tx.delete(studentRaces).where(inArray(studentRaces.userId, created));
      await tx.delete(sessionExecutions).where(inArray(sessionExecutions.userId, created));
      await tx.delete(scheduledSessions).where(inArray(scheduledSessions.userId, created));
      await tx.delete(planSessions).where(inArray(planSessions.userId, created));
      await tx.delete(trainingPlans).where(inArray(trainingPlans.userId, created));
      await tx.delete(exceptionCases).where(inArray(exceptionCases.userId, created));
      await tx.delete(coachingDecisions).where(inArray(coachingDecisions.userId, created));
      await tx.delete(coachingProposals).where(inArray(coachingProposals.userId, created));
      await tx.delete(domainEvents).where(inArray(domainEvents.userId, created));
      await tx.delete(users).where(inArray(users.id, created));
    });
  }
  await app?.close();
});

async function longRuns(userId: string, days: number[]): Promise<string[]> {
  return db.runAsSystem(async (tx) => {
    const [plan] = await tx
      .insert(trainingPlans)
      .values({ userId, version: 1, status: 'ACTIVE', structure: {} as never, startsOn: isoIn(0) })
      .returning({ id: trainingPlans.id });
    const [session] = await tx
      .insert(planSessions)
      .values({
        userId,
        planId: must(plan).id,
        key: 'RUN_LONG',
        modality: 'RUNNING',
        title: 'Longão progressivo',
        priority: 'KEY',
        weeklyFrequency: 1,
        estimatedMinutes: 90,
        estimatedLoad: 450,
        content: { modality: 'RUNNING', kind: 'LONG', segments: [] } as never,
      })
      .returning({ id: planSessions.id });
    const ids: string[] = [];
    for (const [i, day] of days.entries()) {
      const [row] = await tx
        .insert(scheduledSessions)
        .values({
          userId,
          planId: must(plan).id,
          planSessionId: must(session).id,
          weekStart: isoIn(day),
          occurrence: i + 1,
          scheduledOn: isoIn(day),
        })
        .returning({ id: scheduledSessions.id });
      ids.push(must(row).id);
    }
    return ids;
  });
}

function sentTexts(): string[] {
  return enqueue.mock.calls
    .filter(([queue]) => queue === 'whatsapp-outbound')
    .map(([, , data]) => String((data as { text?: string }).text));
}

describe('provas e suplementação', () => {
  it('do cadastro pelo WhatsApp ao retorno do teste, com a meta realista e a fila do nutricionista', async () => {
    const userId = await createStudent(db, created);
    const now = new Date();

    const intake = await races.inbound({
      userId,
      text: 'Quero correr a Meia do Rio em 13 de junho de 2027 e fazer em 1h30. Fiz minha meia em 2h58.',
      kind: 'INTAKE',
      persona: 'PERSONA_MALE',
      now: now.toISOString(),
    });
    expect(intake).toMatchObject({ handled: true, status: 'EXECUTED' });

    const [race] = await db.runAsSystem((tx) =>
      tx.select().from(studentRaces).where(eq(studentRaces.userId, userId)),
    );
    expect(race).toMatchObject({ status: 'ACTIVE', priority: 'A', source: 'WHATSAPP' });
    expect(race?.classification).toBe('INCOMPATIBLE');
    const recommended = race?.recommendedTargetSeconds ?? 0;
    expect(recommended).toBeGreaterThan(2 * 3600);

    const [goal] = await db.runAsSystem((tx) =>
      tx
        .select()
        .from(studentGoals)
        .where(and(eq(studentGoals.userId, userId), eq(studentGoals.status, 'ACTIVE')))
        .orderBy(desc(studentGoals.version)),
    );
    expect(goal?.version).toBe(2);
    expect(goal?.declared.primary).toBe('HYPERTROPHY');
    expect(goal?.declared.secondary).toContain('RACE_PREPARATION');
    expect(goal?.declared.targetEvent?.targetSeconds).toBe(recommended);
    const [profile] = await db.runAsSystem((tx) =>
      tx.select().from(studentProfiles).where(eq(studentProfiles.userId, userId)),
    );
    expect(profile?.profile.modalities.find((m) => m.modality === 'RUNNING')?.weeklyKm).toBe(20);
    const events = await db.runAsSystem((tx) =>
      tx.select().from(domainEvents).where(eq(domainEvents.userId, userId)),
    );
    expect(events.map((e) => e.type)).toContain('RaceRegistered');

    const job = enqueue.mock.calls.find(([queue]) => queue === 'race-fueling')?.[2] as FuelingJob;
    expect(job).toMatchObject({ userId, raceId: race?.id, stage: 'INITIAL' });
    expect(await fueling.generate(job)).toBe('ASK');
    const [pending] = await db.runAsSystem((tx) =>
      tx.select().from(raceFuelingProtocols).where(eq(raceFuelingProtocols.userId, userId)),
    );
    expect(pending?.status).toBe('PENDING_REVIEW');
    expect(pending?.protocol.trials).toHaveLength(3);
    const hours = ((pending?.releaseAt?.getTime() ?? 0) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23);
    const [exception] = await db.runAsSystem((tx) =>
      tx
        .select()
        .from(exceptionCases)
        .where(eq(exceptionCases.id, pending?.exceptionCaseId ?? '')),
    );
    expect(exception).toMatchObject({
      kind: 'PROTOCOL_REVIEW',
      domain: 'NUTRITION',
      reviewUrgency: 'OPTIONAL',
    });

    const runs = await longRuns(userId, [3, 10, 17]);
    expect((await app.get(ExceptionsService).autoRelease(must(exception).id)).released).toBe(true);
    const [resolved] = await db.runAsSystem((tx) =>
      tx
        .select()
        .from(exceptionCases)
        .where(eq(exceptionCases.id, must(exception).id)),
    );
    const decisionId = String((resolved?.resolution as { decisionId: string }).decisionId);
    enqueue.mockClear();
    expect(await fueling.onDecision(decisionId)).toBe(true);
    const delivery = enqueue.mock.calls.find(([, name]) => name === 'race-fueling')?.[2] as {
      documents?: { plan?: string }[];
    };
    expect(delivery.documents?.[0]?.plan).toBe('prova');
    const pdf = await fueling.renderPdf(userId);
    expect(pdf?.buffer.subarray(0, 4).toString()).toBe('%PDF');

    const trials = await db.runAsSystem((tx) =>
      tx.select().from(fuelingTrials).where(eq(fuelingTrials.userId, userId)),
    );
    expect(trials.map((t) => t.scheduledSessionId).sort()).toEqual([...runs].sort());

    enqueue.mockClear();
    expect(await fueling.remind(userId, { date: isoIn(2), hour: 19 })).toBe(1);
    expect(sentTexts().some((t) => t.includes('testar a suplementação'))).toBe(true);

    const [execution] = await db.runAsSystem((tx) =>
      tx
        .insert(sessionExecutions)
        .values({
          userId,
          scheduledSessionId: runs[0],
          modality: 'RUNNING',
          performedOn: isoIn(3),
          status: 'COMPLETED',
          source: 'LINK',
        })
        .returning({ id: sessionExecutions.id }),
    );
    expect(await fueling.onSessionExecuted(userId, must(execution).id)).toBe(true);
    const before = pending?.protocol.targets.carbGPerHour ?? 0;
    const answered = await races.inbound({
      userId,
      text: 'Fiz o teste com o gel, mas me deu enjoo no fim',
      kind: 'PENDING',
      persona: 'PERSONA_MALE',
      now: new Date().toISOString(),
    });
    expect(answered).toMatchObject({ handled: true, intent: 'FUELING_FEEDBACK' });
    expect(answered.reply).toMatch(/baixa de/);
    const [adapted] = await db.runAsSystem((tx) =>
      tx.select().from(raceFuelingProtocols).where(eq(raceFuelingProtocols.userId, userId)),
    );
    expect(adapted?.protocol.targets.carbGPerHour).toBe(before - 15);

    const reply = await races.cancel(userId, must(race).id, new Date());
    expect(reply).toMatch(/tirei/);
    const after = await db.runAsSystem(async (tx) => ({
      race: (
        await tx
          .select()
          .from(studentRaces)
          .where(eq(studentRaces.id, must(race).id))
      )[0],
      goal: (
        await tx
          .select()
          .from(studentGoals)
          .where(and(eq(studentGoals.userId, userId), eq(studentGoals.status, 'ACTIVE')))
      )[0],
      planned: await tx
        .select()
        .from(fuelingTrials)
        .where(and(eq(fuelingTrials.userId, userId), eq(fuelingTrials.status, 'PLANNED'))),
    }));
    expect(after.race?.status).toBe('CANCELED');
    expect(after.goal?.declared.targetEvent).toBeUndefined();
    expect(after.planned).toHaveLength(0);
  });
});
