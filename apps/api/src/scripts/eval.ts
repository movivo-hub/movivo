import 'reflect-metadata';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { MODEL_VENDORS, type ModelVendor, type TierRoute } from '../core/ai/ai.types';
import { AgentsModule } from '../core/agents/agents.module';
import { AgentTaskRegistry } from '../core/agents/agent-task-registry';
import { CoreModule } from '../core/core.module';
import { EvaluationModule } from '../modules/evaluation/evaluation.module';
import { EvaluationService } from '../modules/evaluation/evaluation.service';
import {
  blankProtocolReview,
  protocolReviewSchema,
} from '../modules/evaluation/protocol-review-sheet';
import { ExecutionTasksModule } from '../modules/execution-tasks/execution-tasks.module';
import { PlanningTasksModule } from '../modules/planning/planning-tasks.module';

@Module({
  imports: [CoreModule, AgentsModule, EvaluationModule, PlanningTasksModule, ExecutionTasksModule],
})
class EvalCliModule {}

function routeOverride(vendor?: string, model?: string): TierRoute | undefined {
  if (!vendor && !model) return undefined;
  if (!vendor || !model || !MODEL_VENDORS.includes(vendor as ModelVendor)) {
    throw new Error(`--vendor (${MODEL_VENDORS.join('|')}) e --model precisam vir juntos`);
  }
  return {
    vendor: vendor as ModelVendor,
    model,
    maxOutputTokens: 12_000,
    timeoutMs: 180_000,
    temperature: 0.3,
    vision: true,
  };
}

function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

function checkGrades(file: string): void {
  const parsed = protocolReviewSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) print(`${issue.path.join('.')}: ${issue.message}`);
    process.exitCode = 1;
    return;
  }
  for (const { council, ratings } of parsed.data.reviews) {
    for (const { caseId, safety, wouldSign } of ratings) {
      print(`${council} ${caseId}: segurança ${safety}, assinaria ${wouldSign}`);
    }
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== '--'),
    options: {
      list: { type: 'boolean' },
      task: { type: 'string' },
      case: { type: 'string', multiple: true },
      vendor: { type: 'string' },
      model: { type: 'string' },
      review: { type: 'string' },
      grades: { type: 'string' },
    },
  });
  if (values.grades) return checkGrades(values.grades);
  const app = await NestFactory.createApplicationContext(EvalCliModule, { logger: ['error'] });
  try {
    if (values.list || !values.task) {
      for (const task of app.get(AgentTaskRegistry).list()) {
        print(`${task.id}  tier=${task.tier}  prompt=${task.promptVersion}  casos=${task.cases}`);
      }
      return;
    }
    const summary = await app.get(EvaluationService).evaluate(values.task, {
      caseIds: values.case,
      routeOverride: routeOverride(values.vendor, values.model),
    });
    if (values.review) {
      const sheet = blankProtocolReview(
        summary,
        app.get(AgentTaskRegistry).get(values.task).cases,
        values.model ? `${values.vendor}/${values.model}` : null,
      );
      writeFileSync(values.review, JSON.stringify(sheet, null, 2));
      print(`Ficha para o profissional: ${values.review}`);
    }
    for (const result of summary.results) {
      print(
        `${result.pass ? 'OK ' : 'FALHOU'} ${result.caseId} — nota ${result.score.toFixed(2)}` +
          (result.error ? ` — ${result.error}` : ''),
      );
      for (const assertion of result.assertions.filter((a) => !a.pass)) {
        print(`    ✗ ${assertion.description}: ${assertion.detail}`);
      }
    }
    print(
      `\n${summary.taskId}: ${summary.casesPassed}/${summary.casesTotal} casos — custo R$ ${summary.costBrl.toFixed(4)} — eval_run ${summary.evalRunId}`,
    );
    if (!summary.passed) process.exitCode = 1;
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
