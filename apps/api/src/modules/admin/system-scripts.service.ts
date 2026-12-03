import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ControlCenterCapability as Capability,
  type ControlCenterScript,
  type ControlCenterScriptHistoryItem,
  controlCenterScriptRunInputSchema,
  type ControlCenterScriptTargetsResponse,
  type ControlCenterScriptRunResponse,
  type ControlCenterScriptRunState,
  type ControlCenterScriptsResponse,
} from '@movivo/shared';
import type { Job } from 'bullmq';
import { and, asc, desc, eq, ilike, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import { auditLogs, staff, users } from '../../core/database/schema';
import { strictSafeParse } from '../../core/validation/strict-input';
import { loadEligibleStudents } from '../training/eligibility';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { roleHasCapabilities } from '../auth/capabilities';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { QueueManager } from '../jobs/queue-manager.service';
import { ComplementaryCampaignService } from '../anamnesis/complementary-campaign.service';
import { ExerciseCatalogProvider } from '../catalog/exercises/exercise-catalog-provider.service';
import { AuditService } from './audit.service';
import { FinanceService } from './finance.service';
import {
  ALL_SCRIPTS,
  type CronScript,
  type RoutineScript,
  type ScriptDefinition,
} from './system-scripts.catalog';

const TIMEZONE = 'America/Sao_Paulo' as const;

const RECENT_JOBS = 100;

const HISTORY_LIMIT = 25;

const SCRIPT_RUN_ACTION = 'system.script.run';

const FINANCE_CAPABILITIES = [Capability.FINANCE_READ, Capability.FINANCE_WRITE];

interface ManualJobData {
  kind: 'SCAN';
  force: true;
  manual: true;
  scriptId: string;
  requestedBy: string;
  userIds?: string[];
}

const TARGET_SEARCH_LIMIT = 20;

type LastRun = NonNullable<ControlCenterScript['lastRun']>;

interface QueueSnapshot {
  manual: Map<string, LastRun>;
  auto: Map<string, LastRun>;
  next: Map<string, string>;
}

function runState(job: Job): ControlCenterScriptRunState {
  if (job.finishedOn) return job.failedReason ? 'FAILED' : 'COMPLETED';
  return job.processedOn ? 'RUNNING' : 'QUEUED';
}

function summarize(job: Job, labels: CronScript['resultLabels']): string | null {
  if (job.finishedOn && job.failedReason) return job.failedReason.slice(0, 200);
  const value: unknown = job.returnvalue;
  if (!value || typeof value !== 'object') return null;
  const parts = Object.entries(labels)
    .map(([key, label]) => {
      const amount = (value as Record<string, unknown>)[key];
      return typeof amount === 'number' ? `${amount} ${label}` : null;
    })
    .filter((part): part is string => part !== null);
  return parts.length ? parts.join(' · ') : null;
}

@Injectable()
export class SystemScriptsService {
  constructor(
    private readonly queues: QueueManager,
    private readonly db: TenantDatabase,
    private readonly audit: AuditService,
    private readonly finance: FinanceService,
    private readonly exerciseCatalog: ExerciseCatalogProvider,
    private readonly complementaryCampaign: ComplementaryCampaignService,
  ) {}

  async list(actor: AuthenticatedUser): Promise<ControlCenterScriptsResponse> {
    const snapshot: QueueSnapshot = { manual: new Map(), auto: new Map(), next: new Map() };
    const queueNames = [...new Set(this.crons().map((cron) => cron.queue))];
    const parts = await Promise.all(queueNames.map((name) => this.queueSnapshot(name)));
    for (const part of parts) {
      for (const [key, value] of part.manual) snapshot.manual.set(key, value);
      for (const [key, value] of part.auto) snapshot.auto.set(key, value);
      for (const [key, value] of part.next) snapshot.next.set(key, value);
    }
    const history = await this.history();
    const scripts = ALL_SCRIPTS.map((script) => this.toView(script, actor, snapshot));
    return this.envelope({ scripts, history, actorId: actor.userId });
  }

  private async history(): Promise<ControlCenterScriptHistoryItem[]> {
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .select({
          createdAt: auditLogs.createdAt,
          changes: auditLogs.changes,
          actorName: staff.name,
        })
        .from(auditLogs)
        .leftJoin(staff, eq(staff.id, auditLogs.actorId))
        .where(eq(auditLogs.action, SCRIPT_RUN_ACTION))
        .orderBy(desc(auditLogs.createdAt))
        .limit(HISTORY_LIMIT),
    );
    const byId = new Map(ALL_SCRIPTS.map((script) => [script.id, script]));
    const items: ControlCenterScriptHistoryItem[] = [];
    for (const row of rows) {
      const changes = (row.changes ?? {}) as {
        script?: unknown;
        status?: unknown;
        targets?: unknown;
      };
      const script = typeof changes.script === 'string' ? byId.get(changes.script) : undefined;
      if (!script) continue;
      items.push({
        at: new Date(row.createdAt).toISOString(),
        scriptId: script.id,
        scriptName: script.name,
        kind: script.kind,
        status: changes.status === 'COMPLETED' ? 'COMPLETED' : 'ENQUEUED',
        actorName: row.actorName ?? null,
        targets:
          typeof changes.targets === 'number' && changes.targets > 0 ? changes.targets : null,
      });
    }
    return items;
  }

  async run(
    actor: AuthenticatedUser,
    id: string,
    rawBody: unknown = {},
  ): Promise<ControlCenterScriptRunResponse> {
    const script = ALL_SCRIPTS.find((candidate) => candidate.id === id);
    if (!script) throw new NotFoundException('Script não encontrado.');
    if (script.kind === 'TERMINAL') {
      throw new BadRequestException(`Este script só roda no terminal: ${script.notRunnableReason}`);
    }
    if (script.kind === 'HOST_TIMER') {
      throw new BadRequestException('Este agendamento roda na VPS pelo systemd, fora da API.');
    }
    const parsed = strictSafeParse(controlCenterScriptRunInputSchema, rawBody ?? {});
    if (!parsed.success) {
      throw new BadRequestException({ code: 'INVALID_INPUT', issues: parsed.error.issues });
    }
    const userIds = parsed.data.userIds ? [...new Set(parsed.data.userIds)] : undefined;
    if (userIds && !script.targetable) {
      throw new BadRequestException('Este script roda para a base toda; não aceita alunos.');
    }
    const result =
      script.kind === 'CRON'
        ? await this.runCron(actor, script, userIds)
        : await this.runRoutine(actor, script, userIds);
    await this.recordAudit(actor, script, result.status, userIds);
    return this.envelope(result);
  }

  async targets(
    actor: AuthenticatedUser,
    rawQuery: unknown,
  ): Promise<ControlCenterScriptTargetsResponse> {
    const query = typeof rawQuery === 'string' ? rawQuery.trim().slice(0, 80) : '';
    const rows = await this.db.runAsSystem(async (tx) => {
      const found = await tx
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(
          and(
            eq(users.role, 'USER'),
            isNull(users.anonymizedAt),
            query ? ilike(users.name, `%${query.replace(/[%_\\]/g, (c) => `\\${c}`)}%`) : undefined,
          ),
        )
        .orderBy(asc(users.name))
        .limit(TARGET_SEARCH_LIMIT);
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'STUDENTS_LIST_VIEWED',
        entityType: 'student_list',
        entityId: actor.userId,
        changes: { purpose: 'script_targets', recordCount: found.length },
      });
      return found;
    });
    const eligible = rows.length
      ? new Set(
          (
            await loadEligibleStudents(
              this.db,
              rows.map((row) => row.id),
            )
          ).map((s) => s.userId),
        )
      : new Set<string>();
    return this.envelope({
      students: rows.map((row) => ({ id: row.id, name: row.name, eligible: eligible.has(row.id) })),
    });
  }

  private crons(): CronScript[] {
    return ALL_SCRIPTS.filter((script): script is CronScript => script.kind === 'CRON');
  }

  private async runCron(
    actor: AuthenticatedUser,
    script: CronScript,
    userIds?: string[],
  ): Promise<ControlCenterScriptRunResponse['data']> {
    const running = (await this.queueSnapshot(script.queue)).manual.get(script.id);
    if (running && (running.state === 'QUEUED' || running.state === 'RUNNING')) {
      throw new ConflictException('Este script já está em execução. Aguarde terminar.');
    }
    const data: ManualJobData = {
      kind: 'SCAN',
      force: true,
      manual: true,
      scriptId: script.id,
      requestedBy: actor.userId,
      ...(userIds ? { userIds } : {}),
    };
    const jobId = await this.queues.enqueue(script.queue, `manual-${script.schedulerId}`, data, {
      jobId: `manual-${script.id}-${randomUUID()}`,
    });
    return {
      id: script.id,
      status: 'ENQUEUED',
      message: userIds
        ? `Execução de "${script.name}" para ${userIds.length} aluno(s) enfileirada (${jobId}). Quem não cumpre as regras do cron fica de fora; o resultado aparece aqui em instantes.`
        : `Execução de "${script.name}" enfileirada (${jobId}). O resultado aparece aqui em instantes.`,
    };
  }

  private async runRoutine(
    actor: AuthenticatedUser,
    script: RoutineScript,
    userIds?: string[],
  ): Promise<ControlCenterScriptRunResponse['data']> {
    if (script.id === 'exercise-catalog-refresh') {
      await this.exerciseCatalog.refresh();
      return { id: script.id, status: 'COMPLETED', message: 'Catálogo de exercícios recarregado.' };
    }
    if (script.id === 'complementary-anamnesis-campaign') {
      const { invited, failed } = await this.complementaryCampaign.run(userIds);
      return {
        id: script.id,
        status: 'COMPLETED',
        message: invited
          ? `${invited} convite(s) enviado(s)${failed ? `; ${failed} falharam e podem ser reenviados` : ''}.`
          : userIds
            ? 'Nenhum dos alunos escolhidos está elegível (já aceitou, revogou ou tem convite válido).'
            : 'Nenhum aluno elegível sem convite válido.',
      };
    }
    if (script.id === 'finance-recurring-expenses') {
      this.assertFinanceAccess(actor);
      const result = await this.finance.materializeRecurring(actor);
      const created = result.data.created;
      return {
        id: script.id,
        status: 'COMPLETED',
        message: created
          ? `${created} despesa(s) recorrente(s) lançada(s) no livro-caixa.`
          : 'Nenhuma despesa recorrente pendente de lançamento.',
      };
    }
    throw new BadRequestException('Rotina sem executor registrado.');
  }

  private assertFinanceAccess(actor: AuthenticatedUser): void {
    if (!roleHasCapabilities(actor.role, FINANCE_CAPABILITIES)) {
      throw new ForbiddenException(
        'Esta rotina altera o livro-caixa e exige as permissões financeiras de leitura e escrita.',
      );
    }
  }

  private async queueSnapshot(queueName: CronScript['queue']): Promise<QueueSnapshot> {
    const queue = this.queues.get(queueName);
    const jobs = await queue.getJobs(
      ['active', 'waiting', 'delayed', 'prioritized', 'completed', 'failed'],
      0,
      RECENT_JOBS - 1,
      false,
    );
    const crons = this.crons().filter((cron) => cron.queue === queueName);
    const labelsById = new Map(crons.map((cron) => [cron.id, cron.resultLabels]));
    const latestManual = new Map<string, { job: Job; at: number }>();
    const latestAuto = new Map<string, { job: Job; at: number }>();
    for (const job of jobs) {
      const data = job.data as Partial<ManualJobData> | undefined;
      const at = job.finishedOn ?? job.processedOn ?? job.timestamp;
      const key = data?.manual ? data.scriptId : job.repeatJobKey;
      if (!key) continue;
      const target = data?.manual ? latestManual : latestAuto;
      const current = target.get(key);
      if (!current || at > current.at) target.set(key, { job, at });
    }
    const toRun = ({ job, at }: { job: Job; at: number }, labels: CronScript['resultLabels']) => ({
      state: runState(job),
      at: new Date(at).toISOString(),
      summary: summarize(job, labels),
    });
    const manual = new Map<string, LastRun>();
    for (const [scriptId, entry] of latestManual) {
      const labels = labelsById.get(scriptId);
      if (labels) manual.set(scriptId, toRun(entry, labels));
    }
    const auto = new Map<string, LastRun>();
    for (const cron of crons) {
      const entry = latestAuto.get(cron.schedulerId);
      if (entry) auto.set(cron.schedulerId, toRun(entry, cron.resultLabels));
    }
    const next = new Map<string, string>();
    if (typeof queue.getJobSchedulers === 'function') {
      const schedulers = await queue.getJobSchedulers(0, -1, true);
      for (const scheduler of schedulers) {
        const id = scheduler.id ?? scheduler.key;
        if (id && scheduler.next) next.set(id, new Date(scheduler.next).toISOString());
      }
    }
    return { manual, auto, next };
  }

  private toView(
    script: ScriptDefinition,
    actor: AuthenticatedUser,
    snapshot: QueueSnapshot,
  ): ControlCenterScript {
    const base = { id: script.id, name: script.name, description: script.description };
    if (script.kind === 'TERMINAL') {
      return {
        ...base,
        kind: 'TERMINAL',
        schedule: null,
        runEffect: null,
        runnable: false,
        command: script.command,
        notRunnableReason: script.notRunnableReason,
        lastRun: null,
        ...(script.params
          ? {
              params: script.params.map((param) => ({
                ...param,
                options: param.options ? [...param.options] : undefined,
              })),
            }
          : {}),
      };
    }
    if (script.kind === 'HOST_TIMER') {
      return {
        ...base,
        kind: 'HOST_TIMER',
        schedule: script.schedule,
        runEffect: null,
        runnable: false,
        command: script.command,
        notRunnableReason:
          'Roda na VPS pelo systemd, fora da API. Para disparar agora, use o comando.',
        lastRun: null,
      };
    }
    const financeBlocked =
      script.id === 'finance-recurring-expenses' &&
      !roleHasCapabilities(actor.role, FINANCE_CAPABILITIES);
    return {
      ...base,
      kind: script.kind,
      schedule: script.schedule,
      runEffect: script.runEffect,
      runnable: !financeBlocked,
      targetable: script.targetable === true,
      command: null,
      notRunnableReason: financeBlocked
        ? 'Exige as permissões financeiras de leitura e escrita.'
        : null,
      lastRun: script.kind === 'CRON' ? (snapshot.manual.get(script.id) ?? null) : null,
      nextRunAt: script.kind === 'CRON' ? (snapshot.next.get(script.schedulerId) ?? null) : null,
      lastAutoRun: script.kind === 'CRON' ? (snapshot.auto.get(script.schedulerId) ?? null) : null,
    };
  }

  private async recordAudit(
    actor: AuthenticatedUser,
    script: ScriptDefinition,
    status: 'ENQUEUED' | 'COMPLETED',
    userIds?: string[],
  ): Promise<void> {
    await this.db.runAsSystem((tx) =>
      this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: SCRIPT_RUN_ACTION,
        entityType: 'system_script',
        entityId: randomUUID(),
        changes: {
          script: script.id,
          kind: script.kind,
          status,
          targets: userIds?.length ?? 0,
          ...(userIds ? { userIds } : {}),
        },
      }),
    );
  }

  private envelope<T>(data: T) {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }
}
