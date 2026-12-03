import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import { AgentRunner } from '../src/core/agents/agent-runner';
import {
  accessLinkTokens,
  coachingDecisions,
  coachingProposals,
  decisionExecutions,
  domainEvents,
  exceptionCases,
  foodLogs,
  planSessions,
  safetyEvents,
  scheduledSessions,
  studentConstraints,
  users,
  trainingAccessTokens,
} from '../src/core/database/schema';
import { TenantDatabase } from '../src/core/database/tenant-database.service';
import { ConversationOrchestrator } from '../src/modules/conversation/orchestrator.service';
import { createStudent, fakeRunner, FOOD_ACK_COMMENT } from './plan-fixtures';
import { generatePublished } from './plan-publication';

let app: INestApplication;
let db: TenantDatabase;
let orchestrator: ConversationOrchestrator;
const created: string[] = [];
const NOW = new Date('2026-11-04T15:00:00.000Z');

async function studentWithPlan(): Promise<string> {
  const userId = await createStudent(db, created);
  expect(await generatePublished(app, userId, NOW)).toBe('PUBLISHED');
  return userId;
}

function say(userId: string, text: string, messageIds: string[] = [randomUUID()]) {
  return orchestrator.handle({ userId, text, messageIds, correlationId: randomUUID(), now: NOW });
}

const decisionsOf = (userId: string) =>
  db.runAsSystem((tx) =>
    tx.select().from(coachingDecisions).where(eq(coachingDecisions.userId, userId)),
  );

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AgentRunner)
    .useValue(fakeRunner)
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  db = app.get(TenantDatabase);
  orchestrator = app.get(ConversationOrchestrator);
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

describe('indisponibilidade da semana', () => {
  it('registra a exceção, reorganiza dentro dos dias informados e responde com a nova agenda', async () => {
    const userId = await studentWithPlan();
    const asked = await say(userId, 'Essa semana só posso quinta e sábado');
    expect(asked.status).toBe('ASKED');
    expect(asked.reply).toMatch(/quinta|sábado/i);
    const result = await say(userId, 'sim');
    expect(result.status).toBe('EXECUTED');
    expect(result.reply).toMatch(/quinta|sábado/i);

    const constraints = await db.runAsSystem((tx) =>
      tx.select().from(studentConstraints).where(eq(studentConstraints.userId, userId)),
    );
    expect(constraints.some((c) => c.constraint.kind === 'AVAILABILITY_OVERRIDE')).toBe(true);

    const upcoming = await db.runAsSystem((tx) =>
      tx
        .select()
        .from(scheduledSessions)
        .where(
          and(eq(scheduledSessions.userId, userId), eq(scheduledSessions.weekStart, '2026-11-02')),
        ),
    );
    const planned = upcoming.filter((s) => s.status === 'PLANNED' && s.scheduledOn >= '2026-11-04');
    for (const s of planned) {
      expect(['2026-11-05', '2026-11-07']).toContain(s.scheduledOn);
    }
  });
});

describe('pouco tempo hoje', () => {
  it('encurta a sessão de hoje e guarda o ajuste só nela', async () => {
    const userId = await studentWithPlan();
    const [first] = await db.runAsSystem((tx) =>
      tx
        .select()
        .from(scheduledSessions)
        .where(eq(scheduledSessions.userId, userId))
        .orderBy(scheduledSessions.scheduledOn),
    );
    await db.runAsSystem((tx) =>
      tx
        .update(scheduledSessions)
        .set({ scheduledOn: '2026-11-04', weekStart: '2026-11-02' })
        .where(eq(scheduledSessions.id, first?.id ?? '')),
    );
    const result = await say(userId, 'Hoje só tenho 20 minutos');
    expect(result.status).toBe('EXECUTED');
    const sessions = await db.runAsSystem((tx) =>
      tx.select().from(scheduledSessions).where(eq(scheduledSessions.userId, userId)),
    );
    const adjusted = sessions.filter((session) => session.adjustment);
    expect(adjusted).toHaveLength(1);
    expect(adjusted[0]?.scheduledOn).toBe('2026-11-04');
  });
});

describe('troca de exercício', () => {
  async function firstExercise(userId: string): Promise<string> {
    const [session] = await db.runAsSystem((tx) =>
      tx
        .select({ content: planSessions.content })
        .from(planSessions)
        .where(eq(planSessions.userId, userId))
        .limit(1),
    );
    const content = session?.content;
    const name = content?.modality === 'STRENGTH' ? (content.exercises[0]?.name ?? '') : '';
    expect(name).not.toBe('');
    return name;
  }

  it('só no próximo treino: orienta a troca e mantém o protocolo', async () => {
    const userId = await studentWithPlan();
    const name = await firstExercise(userId);
    const asked = await say(userId, `Troca ${name.toLowerCase()}, não tenho esse equipamento`);
    expect(asked.status).toBe('ASKED');
    const result = await say(userId, 'Só no próximo treino');
    expect(result.status).toBe('INFORMED');
    expect(result.reply).toContain(name);
    expect(result.reply).toMatch(/protocolo continua como está/);
    expect(await firstExercise(userId)).toBe(name);
  });

  it('no protocolo: a troca entra na fila do profissional com liberação automática', async () => {
    const userId = await studentWithPlan();
    const name = await firstExercise(userId);
    const asked = await say(userId, `Troca ${name.toLowerCase()}, não tenho esse equipamento`);
    expect(asked.status).toBe('ASKED');
    const result = await say(userId, 'No protocolo todo');
    expect(result.status).toBe('ESCALATED');
    expect(result.reply).toContain(name);
    const [proposal] = await db.runAsSystem((tx) =>
      tx
        .select({ actionType: coachingProposals.actionType, status: coachingProposals.status })
        .from(coachingProposals)
        .where(
          and(
            eq(coachingProposals.userId, userId),
            eq(coachingProposals.actionType, 'SUBSTITUTE_EXERCISE'),
          ),
        ),
    );
    expect(proposal).toMatchObject({ status: 'PENDING' });
  });
});

describe('registro alimentar por texto', () => {
  it('conta no diário e responde com as calorias e os macros da refeição', async () => {
    const userId = await studentWithPlan();
    const result = await say(userId, 'Almocei arroz e feijão');
    expect(result.status).toBe('INFORMED');
    expect(result.reply).toMatch(/Registrei seu almoço/);
    expect(result.reply).toMatch(/Calorias: \d+ kcal/);
    expect(result.reply).toMatch(/Proteínas: \d+ g/);
    expect(result.reply).toContain(FOOD_ACK_COMMENT);
    const logs = await db.runAsSystem((tx) =>
      tx.select().from(foodLogs).where(eq(foodLogs.userId, userId)),
    );
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.every((l) => l.confirmed)).toBe(true);
  });
});

describe('segurança', () => {
  it('dor no peito encerra o fluxo com a orientação de emergência e registra o sinal', async () => {
    const userId = await studentWithPlan();
    const before = (await decisionsOf(userId)).length;
    const result = await say(userId, 'Estou com dor no peito e falta de ar');
    expect(result.status).toBe('EMERGENCY');
    expect(result.reply).toMatch(/192|emergência|SAMU/i);
    const events = await db.runAsSystem((tx) =>
      tx.select().from(safetyEvents).where(eq(safetyEvents.userId, userId)),
    );
    expect(events.some((e) => e.severity === 'EMERGENCY')).toBe(true);
    expect((await decisionsOf(userId)).length).toBe(before);
  });
});

describe('revisão humana', () => {
  it('abre caso na fila e avisa o aluno', async () => {
    const userId = await studentWithPlan();
    const result = await say(userId, 'Quero falar com um humano sobre meu plano');
    expect(result.status).toBe('ESCALATED');
    const cases = await db.runAsSystem((tx) =>
      tx.select().from(exceptionCases).where(eq(exceptionCases.userId, userId)),
    );
    expect(cases.some((c) => c.kind === 'STUDENT_REVIEW_REQUEST')).toBe(true);
  });
});

describe('idempotência e auditoria', () => {
  it('a mesma mensagem reentregue não decide duas vezes', async () => {
    const userId = await studentWithPlan();
    expect((await say(userId, 'Essa semana só posso quinta e sábado')).status).toBe('ASKED');
    const ids = [randomUUID()];
    const first = await say(userId, 'sim', ids);
    expect(first.status).toBe('EXECUTED');
    const afterFirst = (await decisionsOf(userId)).length;
    const second = await say(userId, 'sim', ids);
    expect(second.status).toBe('DUPLICATE');
    expect((await decisionsOf(userId)).length).toBe(afterFirst);
  });

  it('toda decisão executada tem proposta, política e execução registradas', async () => {
    const userId = await studentWithPlan();
    await say(userId, 'Essa semana só posso quinta e sábado');
    await say(userId, 'sim');
    const rows = await db.runAsSystem((tx) =>
      tx
        .select({
          verdict: coachingDecisions.verdict,
          decidedBy: coachingDecisions.decidedBy,
          staffId: coachingDecisions.staffId,
          policy: coachingDecisions.policyVersionId,
          proposalId: coachingProposals.id,
          executionId: decisionExecutions.id,
        })
        .from(coachingDecisions)
        .leftJoin(coachingProposals, eq(coachingProposals.id, coachingDecisions.proposalId))
        .leftJoin(decisionExecutions, eq(decisionExecutions.decisionId, coachingDecisions.id))
        .where(and(eq(coachingDecisions.userId, userId), eq(coachingDecisions.verdict, 'EXECUTE'))),
    );
    expect(rows.some((row) => row.decidedBy === 'POLICY_ENGINE')).toBe(true);
    for (const row of rows) {
      expect(row.proposalId).toBeTruthy();
      expect(row.executionId).toBeTruthy();
      if (row.decidedBy === 'POLICY_ENGINE') expect(row.policy).toBeTruthy();
      if (row.decidedBy === 'STAFF') expect(row.staffId).toBeTruthy();
    }
  });
});
