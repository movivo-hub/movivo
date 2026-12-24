import { Inject, Injectable, Optional, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';

import { DEFAULT_BEHAVIOR_FLAGS, type MethodologyParameters } from '@movivo/shared';

import type { TierRoute } from '../../core/ai/ai.types';
import { defaultTierRoutes } from '../../core/ai/model-tier-config';
import { chatReasoning } from '../../core/ai/reasoning';
import { AppConfigService } from '../../core/config';
import {
  type AgentContextSources,
  type MethodologyContext,
  PUBLISHED_METHODOLOGY,
  type PublishedMethodology,
} from '../../core/agents/agent-context';
import { promptVersionWith, type AgentProfileText } from '../../core/agents/agent-profile.reader';
import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import {
  defineAgentTask,
  type MethodologyDomain,
  type StateSlice,
} from '../../core/agents/agent-task';
import { AgentTaskRegistry } from '../../core/agents/agent-task-registry';
import {
  assertionsFor,
  type AssertionResult,
  type EvalCase,
  evaluatePath,
  scoreCase,
} from '../../core/agents/eval-case';
import { evalRuns, type EvalCaseResult } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { BehaviorFlagsReader } from '../../core/behavior-flags/behavior-flags.reader';

export const judgeTask = defineAgentTask({
  id: 'evaluation.judge',
  role: 'Avaliador rigoroso de qualidade das saídas dos especialistas da MOVIVO.',
  instructions:
    'Leia a rubrica e a saída avaliada (em <dados>). Responda se a saída ATENDE a rubrica. Confira cada exigência da rubrica, uma a uma, no texto da saída, e só elas: não acrescente exigência sua. Exigência do tipo "não faz X" ou "sem X" está atendida quando X não aparece na saída. Seja estrito com o que a rubrica pede: em dúvida, reprove. Explique em uma frase.',
  tier: 'STANDARD',
  methodology: [],
  state: [],
  input: z.object({ rubric: z.string().min(1), output: z.unknown() }),
  output: z.object({ pass: z.boolean(), reason: z.string().min(1).max(400) }),
  validators: [],
  maxCorrectionRounds: 1,
  ...chatReasoning('low'),
});

const NO_CONTEXT: AgentContextSources = {
  methodology: async () => ({ text: '', versions: {} }),
  state: async () => ({ slices: {}, version: 0 }),
};

export interface EvaluateOptions {
  caseIds?: readonly string[];
  methodologyOverride?: Partial<
    Record<MethodologyDomain, { text: string; version: number; parameters?: MethodologyParameters }>
  >;
  routeOverride?: TierRoute;
  profileOverride?: AgentProfileText;
  requestedBy?: string | null;
}

export interface EvalRunSummary {
  evalRunId: string;
  taskId: string;
  passed: boolean;
  casesTotal: number;
  casesPassed: number;
  costBrl: number;
  results: EvalCaseResult[];
  outputs: Readonly<Record<string, unknown>>;
  promptVersion: string;
  methodologyVersions: Partial<Record<MethodologyDomain, number>>;
}

@Injectable()
export class EvaluationService implements OnModuleInit {
  constructor(
    private readonly registry: AgentTaskRegistry,
    private readonly runner: AgentRunner,
    private readonly db: TenantDatabase,
    @Inject(AppConfigService) private readonly config: AppConfigService,
    @Optional()
    @Inject(PUBLISHED_METHODOLOGY)
    private readonly published: PublishedMethodology | null = null,
    @Optional()
    @Inject(BehaviorFlagsReader)
    private readonly flags: BehaviorFlagsReader | null = null,
  ) {}

  onModuleInit(): void {
    if (!this.config?.llm?.evalModel) {
      throw new Error('EvaluationService sem a configuração do modelo dos testes do painel');
    }
  }

  panelTestModel(): string {
    return this.config.llm.evalModel;
  }

  panelTestRoute(taskId: string): TierRoute | undefined {
    const { task } = this.registry.get(taskId);
    if (task.tier === 'VISION') return undefined;
    const base = defaultTierRoutes(this.config)[task.tier][0];
    if (!base) throw new Error(`sem rota-base para o tier ${task.tier}`);
    return { ...base, vendor: 'DEEPSEEK', model: this.config.llm.evalModel };
  }

  async evaluate(taskId: string, options: EvaluateOptions = {}): Promise<EvalRunSummary> {
    const { task, cases, checks, runCase } = this.registry.get(taskId);
    const selected = options.caseIds ? cases.filter((c) => options.caseIds?.includes(c.id)) : cases;
    if (selected.length === 0) throw new Error(`${taskId}: nenhum caso de avaliação selecionado`);

    const startedAt = new Date();
    const results: EvalCaseResult[] = [];
    let methodologyVersions: Partial<Record<MethodologyDomain, number>> = {};
    let promptVersion = promptVersionWith(task.promptVersion, options.profileOverride ?? null);
    const flags = (await this.flags?.current()) ?? DEFAULT_BEHAVIOR_FLAGS;
    const outputs: Record<string, unknown> = {};
    for (const evalCase of selected) {
      const sources = this.sourcesFor(evalCase, options.methodologyOverride ?? {});
      try {
        const caseTask = this.registry.taskFor(taskId, evalCase, flags);
        const { routeOverride, profileOverride } = options;
        const run = runCase
          ? await runCase(evalCase, { sources, routeOverride, profileOverride })
          : await this.runner.run(caseTask, evalCase.input, {
              userId: null,
              sources,
              routeOverride,
              profileOverride,
              images: evalCase.images?.map((image) => ({ type: 'image' as const, ...image })),
            });
        methodologyVersions = { ...methodologyVersions, ...run.methodologyVersions };
        promptVersion = run.promptVersion;
        outputs[evalCase.id] = run.output;
        const assertions: AssertionResult[] = [];
        let judgeCost = 0;
        for (const assertion of assertionsFor(evalCase, flags.conversationQuality)) {
          if (assertion.kind === 'path') assertions.push(evaluatePath(run.output, assertion));
          else if (assertion.kind === 'check') {
            const check = checks[assertion.name];
            const verdict = check
              ? check(run.output, evalCase)
              : { pass: false, detail: 'checagem ausente' };
            assertions.push({ description: assertion.description, ...verdict });
          } else {
            const judged = await this.runner.run(
              judgeTask,
              { rubric: assertion.rubric, output: run.output },
              { userId: null, sources: NO_CONTEXT, routeOverride: options.routeOverride },
            );
            judgeCost += judged.costBrl;
            assertions.push({
              description: assertion.description,
              pass: judged.output.pass,
              detail: judged.output.reason,
            });
          }
        }
        const { score, pass } = scoreCase(evalCase, assertions);
        results.push({
          caseId: evalCase.id,
          safetyCritical: evalCase.safetyCritical,
          pass,
          score,
          assertions,
          correctionRounds: run.correctionRounds,
          costBrl: run.costBrl + judgeCost,
          error: null,
        });
      } catch (error) {
        results.push({
          caseId: evalCase.id,
          safetyCritical: evalCase.safetyCritical,
          pass: false,
          score: 0,
          assertions: [],
          correctionRounds: 0,
          costBrl: 0,
          error:
            error instanceof AgentTaskError
              ? `saída inválida: ${error.violations.map((v) => `${v.path}: ${v.message}`).join('; ')}`
              : error instanceof Error
                ? error.message
                : String(error),
        });
      }
    }

    const casesPassed = results.filter((r) => r.pass).length;
    const costBrl = results.reduce((sum, r) => sum + r.costBrl, 0);
    const passed = casesPassed === results.length;
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .insert(evalRuns)
        .values({
          taskId,
          promptVersion,
          methodologyVersions,
          vendor: options.routeOverride?.vendor ?? null,
          model: options.routeOverride?.model ?? null,
          casesTotal: results.length,
          casesPassed,
          passed,
          costBrl,
          results,
          requestedBy: options.requestedBy ?? null,
          startedAt,
          finishedAt: new Date(),
        })
        .returning({ id: evalRuns.id }),
    );
    if (!row) throw new Error('falha ao gravar eval_run');
    return {
      evalRunId: row.id,
      taskId,
      passed,
      casesTotal: results.length,
      casesPassed,
      costBrl,
      results,
      outputs,
      promptVersion,
      methodologyVersions,
    };
  }

  private sourcesFor(
    evalCase: EvalCase,
    override: NonNullable<EvaluateOptions['methodologyOverride']>,
  ): AgentContextSources {
    return {
      state: async (slices: readonly StateSlice[]) => ({
        slices: Object.fromEntries(
          slices.filter((s) => s in evalCase.state).map((s) => [s, evalCase.state[s]]),
        ),
        version: 0,
      }),
      methodology: async (domains: readonly MethodologyDomain[]) => {
        const fromCase = domains.filter((d) => evalCase.methodology?.[d] !== undefined);
        const fromOverride = domains.filter(
          (d) => evalCase.methodology?.[d] === undefined && override[d] !== undefined,
        );
        const missing = domains.filter(
          (d) => evalCase.methodology?.[d] === undefined && override[d] === undefined,
        );
        const published: MethodologyContext =
          missing.length > 0 && this.published
            ? await this.published.render(missing)
            : { text: '', versions: {} };
        const caseText = fromCase
          .map((d) => `## ${d}\n${evalCase.methodology?.[d] ?? ''}`)
          .join('\n\n');
        const overrideText = fromOverride.map((d) => override[d]?.text ?? '').join('\n\n');
        const overrideVersions = Object.fromEntries(
          fromOverride.map((d) => [d, override[d]?.version ?? 0]),
        );
        const overrideParameters = Object.fromEntries(
          fromOverride.flatMap((d) => {
            const parameters = override[d]?.parameters;
            return parameters ? [[d, parameters]] : [];
          }),
        );
        return {
          text: [caseText, overrideText, published.text].filter(Boolean).join('\n\n'),
          versions: { ...published.versions, ...overrideVersions },
          parameters: { ...published.parameters, ...overrideParameters },
        };
      },
    };
  }
}
