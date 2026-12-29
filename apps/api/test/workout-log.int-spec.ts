import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import { AgentRunner } from '../src/core/agents/agent-runner';
import {
  domainEvents,
  planSessions,
  scheduledSessions,
  sessionExecutions,
  users,
} from '../src/core/database/schema';
import { TenantDatabase } from '../src/core/database/tenant-database.service';
import { addDays } from '../src/modules/planning/calc/week-planner';
import { StudentStateReader } from '../src/modules/student-state/student-state.reader';
import { ExecutionService } from '../src/modules/training/execution.service';
import { ScheduleService } from '../src/modules/training/schedule.service';
import type { WorkoutReport } from '../src/modules/training/workout-log';
import { WorkoutLogService } from '../src/modules/training/workout-log.service';
import { createStudent, fakeRunner } from './plan-fixtures';
import { generatePublished } from './plan-publication';

let app: INestApplication;
let db: TenantDatabase;
let workouts: WorkoutLogService;
let executions: ExecutionService;
let schedule: ScheduleService;
let state: StudentStateReader;
const created: string[] = [];
const NOW = new Date('2026-11-04T15:00:00.000Z');

const agendaOf = (userId: string) =>
  db.runAsSystem((tx) =>
    tx
      .select({
        id: scheduledSessions.id,
        day: scheduledSessions.scheduledOn,
        status: scheduledSessions.status,
        title: planSessions.title,
        modality: planSessions.modality,
      })
      .from(scheduledSessions)
      .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
      .where(eq(scheduledSessions.userId, userId))
      .orderBy(scheduledSessions.scheduledOn),
  );
const executionsOf = (userId: string) =>
  db.runAsSystem((tx) =>
    tx.select().from(sessionExecutions).where(eq(sessionExecutions.userId, userId)),
  );
const lastEvent = async (userId: string) => {
  const [event] = await db.runAsSystem((tx) =>
    tx
      .select({ payload: domainEvents.payload })
      .from(domainEvents)
      .where(and(eq(domainEvents.userId, userId), eq(domainEvents.type, 'SessionExecuted')))
      .orderBy(desc(domainEvents.occurredAt))
      .limit(1),
  );
  return event?.payload;
};
const report = (performedOn: string, extra: Partial<WorkoutReport> = {}): WorkoutReport => ({
  performedOn,
  plannedOn: performedOn,
  modality: 'STRENGTH',
  partial: false,
  minutes: null,
  rpe: null,
  said: 'treinei',
  ...extra,
});
const at = (day: string) => ({ now: new Date(`${day}T21:00:00.000Z`), today: day });

async function studentWithAgenda() {
  const userId = await createStudent(db, created);
  expect(await generatePublished(app, userId, NOW)).toBe('PUBLISHED');
  const agenda = await agendaOf(userId);
  const [first, second] = agenda;
  if (!first || !second) throw new Error('plano sem dois treinos');
  return { userId, agenda, first, second };
}

const oneSet = {
  exerciseId: 'agachamento_barra',
  setNumber: 1,
  reps: 10,
  loadKg: 60,
  durationSeconds: null,
  rir: 2,
  completed: true,
};

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AgentRunner)
    .useValue(fakeRunner)
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  db = app.get(TenantDatabase);
  workouts = app.get(WorkoutLogService);
  executions = app.get(ExecutionService);
  schedule = app.get(ScheduleService);
  state = app.get(StudentStateReader);
});

afterAll(async () => {
  if (db && created.length > 0) {
    await db.runAsSystem(async (tx) => {
      await tx.delete(domainEvents).where(inArray(domainEvents.userId, created));
      await tx.delete(users).where(inArray(users.id, created));
    });
  }
  await app?.close();
});

describe('treino contado na conversa', () => {
  it('fica como feito, entra na leitura da equipe e não duplica', async () => {
    const { userId, first } = await studentWithAgenda();
    const told = report(first.day, { minutes: 50 });
    const logged = await workouts.record(userId, told, at(first.day));
    expect(logged).toMatchObject({ title: first.title, minutes: 50, rpe: null, known: false });
    const again = await workouts.record(userId, report(first.day, { rpe: 8 }), at(first.day));
    expect(again).toMatchObject({ minutes: 50, rpe: 8, known: true });

    const saved = await executionsOf(userId);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      status: 'COMPLETED',
      source: 'WHATSAPP_TEXT',
      load: 400,
      feedback: 'treinei',
    });
    expect((await agendaOf(userId)).find(({ id }) => id === first.id)?.status).toBe('DONE');
    expect(await lastEvent(userId)).toMatchObject({ status: 'COMPLETED', quiet: true });

    const read = await state.read(userId, ['training'], at(first.day).now);
    expect(read.slices.training).toMatchObject({
      last21Days: [expect.objectContaining({ session: first.title, said: 'treinei' })],
    });
  });

  it('contado por engano sai, e o treino volta para a agenda', async () => {
    const { userId, first } = await studentWithAgenda();
    await workouts.record(userId, report(first.day), at(first.day));
    const [told] = await executionsOf(userId);
    expect(await workouts.remove(userId, told?.id ?? '')).toBe(true);
    expect(await executionsOf(userId)).toHaveLength(0);
    expect((await agendaOf(userId)).find(({ id }) => id === first.id)?.status).toBe('PLANNED');

    const opened = await executions.start(userId, first.id, at(first.day).now);
    expect(await workouts.remove(userId, opened.id)).toBe(false);
    expect(await executionsOf(userId)).toHaveLength(1);
  });

  it('feito antes da hora, troca de dia com o que estava marcado', async () => {
    const { userId, first, second } = await studentWithAgenda();
    const logged = await workouts.record(
      userId,
      report(first.day, { plannedOn: second.day, modality: second.modality as 'STRENGTH' }),
      at(first.day),
    );
    expect(logged).toMatchObject({ title: second.title });
    const agenda = await agendaOf(userId);
    expect(agenda.find(({ id }) => id === second.id)).toMatchObject({
      day: first.day,
      status: 'DONE',
    });
    expect(agenda.find(({ id }) => id === first.id)).toMatchObject({
      day: second.day,
      status: 'PLANNED',
    });
  });

  it('por conta própria conta sem mexer na agenda, e o do plano segue marcado', async () => {
    const { userId, first } = await studentWithAgenda();
    const logged = await workouts.record(
      userId,
      report(first.day, { plannedOn: null, modality: 'EXTERNAL_SPORT', minutes: 60, rpe: 6 }),
      at(first.day),
    );
    expect(logged).toMatchObject({ title: null, stillPlanned: first.title });
    expect((await executionsOf(userId))[0]).toMatchObject({ load: 360, scheduledSessionId: null });
    expect((await agendaOf(userId)).find(({ id }) => id === first.id)?.status).toBe('PLANNED');
  });

  it('sem treino daquela modalidade no dia, nada é gravado', async () => {
    const { userId, first } = await studentWithAgenda();
    expect(
      await workouts.record(userId, report(first.day, { modality: 'HYROX' }), at(first.day)),
    ).toBeNull();
    expect(await executionsOf(userId)).toHaveLength(0);
  });
});

describe('treino aberto no link e não encerrado', () => {
  it('com séries feitas vale como treino feito; sem nada, segue como não feito', async () => {
    const { userId, first, second } = await studentWithAgenda();
    const opened = await executions.start(userId, first.id, at(first.day).now);
    await executions.saveSets(userId, opened.id, { sets: [oneSet] });
    await executions.start(userId, second.id, at(second.day).now);

    const dayAfter = at(addDays(second.day, 1)).now;
    await workouts.closeForgotten(dayAfter);
    await schedule.markMissed(dayAfter);

    const saved = await executionsOf(userId);
    expect(saved.find(({ id }) => id === opened.id)).toMatchObject({ status: 'PARTIAL' });
    const agenda = await agendaOf(userId);
    expect(agenda.find(({ id }) => id === first.id)?.status).toBe('PARTIAL');
    expect(agenda.find(({ id }) => id === second.id)?.status).toBe('MISSED');
    expect(await lastEvent(userId)).toMatchObject({ status: 'PARTIAL', quiet: true });

    const read = await state.read(userId, ['training'], dayAfter);
    expect(read.slices.training).toMatchObject({
      notDoneLast7Days: [
        expect.objectContaining({ session: second.title, openedNotFinished: true }),
      ],
    });
  });

  it('no mesmo dia o treino continua aberto', async () => {
    const { userId, first } = await studentWithAgenda();
    const opened = await executions.start(userId, first.id, at(first.day).now);
    await executions.saveSets(userId, opened.id, { sets: [oneSet] });
    await workouts.closeForgotten(at(first.day).now);
    expect((await executionsOf(userId))[0]?.status).toBe('IN_PROGRESS');
  });

  it('"não consegui" com séries feitas vale como treino em parte', async () => {
    const { userId, first } = await studentWithAgenda();
    const opened = await executions.start(userId, first.id, at(first.day).now);
    await executions.saveSets(userId, opened.id, { sets: [oneSet] });
    const finished = await executions.finish(
      userId,
      opened.id,
      { status: 'ABANDONED', rpe: null, durationMinutes: null, painReports: [], enjoyment: null },
      at(first.day).now,
    );
    expect(finished.status).toBe('PARTIAL');
    expect((await agendaOf(userId)).find(({ id }) => id === first.id)?.status).toBe('PARTIAL');
  });
});
