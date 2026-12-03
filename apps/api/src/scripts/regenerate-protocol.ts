import 'reflect-metadata';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { and, eq } from 'drizzle-orm';
import { parseArgs } from 'node:util';

import { CoreModule } from '../core/core.module';
import { coachingProposals, exceptionCases } from '../core/database/schema';
import { TenantDatabase } from '../core/database/tenant-database.service';
import { AuditService } from '../modules/admin/audit.service';
import { QUEUE } from '../modules/jobs/jobs.config';
import { JobsModule } from '../modules/jobs/jobs.module';
import { QueueManager } from '../modules/jobs/queue-manager.service';
import type { PlanGenerationJob } from '../modules/planning/plan-generation.worker';

@Module({ imports: [CoreModule, JobsModule], providers: [AuditService] })
class RegenerateProtocolCliModule {}

const print = (line: string) => process.stdout.write(`${line}\n`);

const REGENERATION_NOTE = 'Regeneração completa do protocolo pedida pelo profissional.';

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`--${name} é obrigatório`);
  return value;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { user: { type: 'string' }, case: { type: 'string' }, actor: { type: 'string' } },
  });
  const userId = required('user', values.user);
  const caseId = required('case', values.case);
  const actorId = required('actor', values.actor);

  const app = await NestFactory.createApplicationContext(RegenerateProtocolCliModule, {
    logger: ['error'],
  });
  try {
    const db = app.get(TenantDatabase);
    const audit = app.get(AuditService);
    const kind = await db.runAsSystem(async (tx) => {
      const [locked] = await tx
        .select({
          status: exceptionCases.status,
          kind: exceptionCases.kind,
          subject: exceptionCases.subject,
          resolution: exceptionCases.resolution,
        })
        .from(exceptionCases)
        .where(and(eq(exceptionCases.id, caseId), eq(exceptionCases.userId, userId)))
        .for('update');
      if (!locked) throw new Error('caso não encontrado para este aluno');
      if (locked.kind !== 'PROTOCOL_REVIEW') {
        throw new Error(`o caso é ${locked.kind}; só protocolo em revisão (PROTOCOL_REVIEW)`);
      }
      if (locked.status === 'RESOLVED') {
        if (locked.resolution?.outcome === 'REGENERATION_REQUESTED') return 'REQUEUE' as const;
        throw new Error('o caso já está resolvido');
      }
      const proposalId = locked.subject.proposalId;
      const [proposal] = proposalId
        ? await tx
            .select({ action: coachingProposals.action })
            .from(coachingProposals)
            .where(eq(coachingProposals.id, proposalId))
        : [];
      const action = proposal?.action;
      if (
        !proposalId ||
        (action?.type !== 'PUBLISH_TRAINING_PLAN' && action?.type !== 'PUBLISH_NUTRITION_PLAN')
      ) {
        throw new Error('o caso não é de publicação de protocolo de treino ou alimentar');
      }
      const rejected = await tx
        .update(coachingProposals)
        .set({ status: 'REJECTED' })
        .where(and(eq(coachingProposals.id, proposalId), eq(coachingProposals.status, 'PENDING')))
        .returning({ id: coachingProposals.id });
      if (rejected.length === 0) throw new Error('a proposta não está mais pendente');
      await tx
        .update(exceptionCases)
        .set({
          status: 'RESOLVED',
          resolvedAt: new Date(),
          assignedStaffId: actorId,
          resolution: { outcome: 'REGENERATION_REQUESTED', note: REGENERATION_NOTE },
        })
        .where(eq(exceptionCases.id, caseId));
      const protocol = action.type === 'PUBLISH_TRAINING_PLAN' ? 'TRAINING' : 'NUTRITION';
      await audit.append(tx, {
        actorId,
        userId,
        action: 'exception.protocol_regenerate',
        entityType: 'exception_case',
        entityId: caseId,
        changes: {
          planId: action.planId,
          proposalId,
          kind: protocol,
          reason: 'FULL_REGENERATION',
          via: 'regenerate-protocol',
        },
      });
      return protocol;
    });

    const job: PlanGenerationJob = { userId, triggerEventId: null, exceptionCaseId: caseId };
    const requeue = kind === 'REQUEUE';
    const jobId = await app.get(QueueManager).enqueue(QUEUE.planGeneration, 'regenerate', job, {
      jobId: requeue
        ? `plan-regenerate-cli_${caseId}_${Date.now()}`
        : `plan-regenerate-cli_${caseId}`,
    });
    print(
      requeue
        ? `caso ${caseId} já tinha a regeneração pedida; job ${jobId} enfileirado de novo`
        : `caso ${caseId} (${kind}) encerrado; job ${jobId} enfileirado`,
    );
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
