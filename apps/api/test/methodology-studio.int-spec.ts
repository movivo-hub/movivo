import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { exampleParameters, methodologyDomainSpec } from '@movivo/shared';

import { AppModule } from '../src/app.module';
import { defineAgentTask } from '../src/core/agents/agent-task';
import { AgentTaskRegistry } from '../src/core/agents/agent-task-registry';
import {
  domainEvents,
  exceptionCases,
  methodologyDocuments,
  safetyEvents,
  staff,
  users,
} from '../src/core/database/schema';
import { TenantDatabase } from '../src/core/database/tenant-database.service';
import { SafetyService } from '../src/modules/coaching/safety/safety.service';
import { signalOf } from '../src/modules/coaching/safety/sentinel-rules';
import { EvaluationService } from '../src/modules/evaluation/evaluation.service';
import { MethodologyService } from '../src/modules/methodology/methodology.service';
import { PublishedMethodologyReader } from '../src/modules/methodology/published-methodology.reader';

let app: INestApplication;
let db: TenantDatabase;
let studio: MethodologyService;
let staffId: string;
let userId: string;
let evaluationPasses = true;
const evaluated: string[] = [];

const DOMAIN = 'RECOVERY';

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EvaluationService)
    .useValue({
      evaluate: async (taskId: string) => {
        evaluated.push(taskId);
        return {
          evalRunId: '00000000-0000-4000-8000-0000000000aa',
          taskId,
          passed: evaluationPasses,
          casesTotal: 1,
          casesPassed: evaluationPasses ? 1 : 0,
          costBrl: 0,
          results: [],
        };
      },
      panelTestModel: () => 'modelo-de-teste',
      panelTestRoute: () => undefined,
    })
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  db = app.get(TenantDatabase);
  studio = app.get(MethodologyService);
  app.get(AgentTaskRegistry).register(
    defineAgentTask({
      id: 'teste.recuperacao',
      role: 'r',
      instructions: 'i',
      tier: 'FAST',
      methodology: [DOMAIN],
      state: [],
      input: z.object({}),
      output: z.object({}),
      validators: [],
      maxCorrectionRounds: 0,
    }),
    [
      {
        id: 'teste.recuperacao.caso',
        taskId: 'teste.recuperacao',
        title: 'Caso de teste',
        safetyCritical: false,
        minScore: 1,
        state: {},
        input: {},
        assertions: [],
      },
    ],
  );
  [staffId, userId] = await db.runAsSystem(async (tx) => {
    await tx.delete(methodologyDocuments).where(eq(methodologyDocuments.domain, DOMAIN));
    const [member] = await tx
      .insert(staff)
      .values({
        name: 'Profissional de teste',
        email: `estudio-${Date.now()}@example.invalid`,
        phoneNumber: `+55119${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
        role: 'PROFESSIONAL',
        status: 'ACTIVE',
        passwordHash: 'x',
      })
      .returning({ id: staff.id });
    const phone = `+55119${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
    const [student] = await tx
      .insert(users)
      .values({ phoneNumber: phone, email: `${phone.replace(/\D/g, '')}@example.invalid` })
      .returning({ id: users.id });
    if (!member || !student) throw new Error('fixture');
    return [member.id, student.id];
  });
});

afterAll(async () => {
  if (db && staffId && userId) {
    await db.runAsSystem(async (tx) => {
      await tx.delete(methodologyDocuments).where(eq(methodologyDocuments.domain, DOMAIN));
      await tx.delete(exceptionCases).where(eq(exceptionCases.userId, userId));
      await tx.delete(safetyEvents).where(eq(safetyEvents.userId, userId));
      await tx.delete(users).where(eq(users.id, userId));
      await tx.delete(staff).where(eq(staff.id, staffId));
    });
  }
  await app?.close();
});

async function settled(documentId: string) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const progress = studio.testProgress(documentId);
    if (progress.state !== 'RUNNING') return progress;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('o teste da metodologia não terminou');
}

describe('estúdio de metodologia', () => {
  it('rascunho → teste → publicação, com substituição da versão anterior', async () => {
    const spec = methodologyDomainSpec(DOMAIN);
    const draft = await studio.openDraft(DOMAIN, staffId);
    expect(draft).toMatchObject({ version: 1, status: 'DRAFT' });
    expect((await studio.openDraft(DOMAIN, staffId)).id).toBe(draft.id);

    const valid = exampleParameters(spec);
    await expect(
      studio.updateDraft(draft.id, {
        parameters: { flags: { ...valid.flags, minSleepHours: 20 } },
        guidance: {},
        justifications: {},
        changeNote: 'fora do limite duro',
      }),
    ).rejects.toMatchObject({
      response: {
        issues: [
          expect.objectContaining({
            path: 'flags.minSleepHours',
            message: expect.stringContaining('acima do limite máximo'),
          }),
        ],
      },
    });

    await studio.updateDraft(draft.id, {
      parameters: { flags: { ...valid.flags, minSleepHours: 8 } },
      guidance: { principles: 'Tendência importa mais que uma noite ruim.' },
      justifications: {},
      changeNote: 'v1',
    });
    const unjustified = await studio.startTest(draft.id, staffId, 5);
    expect(unjustified).toMatchObject({ state: 'FINISHED', outcome: { passed: false } });
    expect(unjustified.outcome?.unjustified.map((issue) => issue.path)).toEqual([
      'flags.minSleepHours',
    ]);
    await expect(studio.publish(draft.id, staffId)).rejects.toThrow('sem justificativa');

    await studio.updateDraft(draft.id, {
      parameters: { flags: { ...valid.flags, minSleepHours: 8 } },
      guidance: { principles: 'Tendência importa mais que uma noite ruim.' },
      justifications: { 'flags.minSleepHours': 'Alunos com rotina de turno: margem maior.' },
      changeNote: 'v1',
    });
    const v1 = await studio.publish(draft.id, staffId);
    expect(v1).toMatchObject({ status: 'PUBLISHED', publishedBy: staffId });

    const rendered = await app.get(PublishedMethodologyReader).render([DOMAIN]);
    expect(rendered.versions).toEqual({ [DOMAIN]: 1 });
    expect(rendered.text).toContain('Sono abaixo de: 8 h');
    expect(rendered.text).toContain('Tendência importa mais que uma noite ruim.');

    const v2Draft = await studio.openDraft(DOMAIN, staffId);
    expect(v2Draft.version).toBe(2);
    expect(await studio.diff(v2Draft.id)).toEqual([]);
    await expect(studio.publish(v2Draft.id, staffId)).rejects.toThrow('passou nos testes');

    const tasksUsing = vi
      .spyOn(app.get(AgentTaskRegistry), 'tasksUsing')
      .mockReturnValue(['teste.recuperacao']);
    evaluationPasses = false;
    await studio.startTest(v2Draft.id, staffId, 5);
    const failed = await settled(v2Draft.id);
    expect(failed).toMatchObject({ state: 'FINISHED', outcome: { passed: false } });
    await expect(studio.publish(v2Draft.id, staffId)).rejects.toThrow('passou nos testes');

    evaluationPasses = true;
    evaluated.length = 0;
    await studio.startTest(v2Draft.id, staffId, 5);
    expect(await settled(v2Draft.id)).toMatchObject({
      state: 'FINISHED',
      outcome: { passed: true },
    });
    expect(evaluated).toEqual(['teste.recuperacao']);
    tasksUsing.mockRestore();
    await studio.publish(v2Draft.id, staffId);
    const versions = await studio.listDocuments(DOMAIN);
    expect(versions.map((v) => [v.version, v.status])).toEqual([
      [2, 'PUBLISHED'],
      [1, 'SUPERSEDED'],
    ]);

    const published = await db.runAsSystem((tx) =>
      tx
        .select({ payload: domainEvents.payload })
        .from(domainEvents)
        .where(eq(domainEvents.type, 'MethodologyPublished')),
    );
    expect(published.some((e) => e.payload.documentId === v1.id)).toBe(true);
  });
});

describe('sentinela de segurança', () => {
  it('sinal urgente abre caso na fila; o mesmo tipo ativo não duplica', async () => {
    const safety = app.get(SafetyService);
    const signal = signalOf('SEVERE_PAIN', 'dor 8/10 no joelho durante o agachamento', null);
    const first = await safety.raise(userId, [signal], 'RULE');
    const second = await safety.raise(userId, [signal], 'RULE');
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);
    expect(await safety.activeSignals(userId)).toEqual([
      expect.objectContaining({ kind: 'SEVERE_PAIN', severity: 'URGENT', scope: 'TRAINING' }),
    ]);
    const cases = await db.runAsSystem((tx) =>
      tx
        .select()
        .from(exceptionCases)
        .where(and(eq(exceptionCases.userId, userId), eq(exceptionCases.kind, 'SAFETY'))),
    );
    expect(cases).toEqual([expect.objectContaining({ priority: 'HIGH', domain: 'TRAINING' })]);

    await safety.resolve(first[0] as string, staffId, 'Avaliado: dor muscular, liberado.');
    expect(await safety.activeSignals(userId)).toEqual([]);
    const resolved = await db.runAsSystem((tx) =>
      tx.select().from(safetyEvents).where(inArray(safetyEvents.id, first)),
    );
    expect(resolved[0]).toMatchObject({ status: 'RESOLVED', resolvedBy: staffId });
  });
});
