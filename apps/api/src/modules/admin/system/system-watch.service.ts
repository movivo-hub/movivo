import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { queueLabel } from '@movivo/shared';
import { and, eq, sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { AppConfigService } from '../../../core/config';
import { staff } from '../../../core/database/schema';
import { TenantDatabase } from '../../../core/database/tenant-database.service';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../../core/redis';
import type { DeadLetterRecord } from '../../jobs/dlq.handler';
import { QUEUE } from '../../jobs/jobs.config';
import { QueueManager } from '../../jobs/queue-manager.service';
import { enqueueStaffQueueAlert } from '../../jobs/staff-queue-alert';
import { WorkerFactory } from '../../jobs/worker.factory';
import { EVOLUTION_TRANSPORT, type EvolutionTransport } from '../../whatsapp/evolution-transport';
import { ResendEmailClient } from '../influencers/resend-email.client';
import { VENDOR_CALLS_24H, vendorName } from './vendor-calls';

const DAY_MS = 86_400_000;
const RECONNECT_GRACE_MS = 10 * 60_000;
const MEMORY_SECONDS = 2 * 86_400;
const FAILURES_IN_A_ROW = 3;
const LOST_JOBS_READ = 500;

interface Problem {
  key: string;
  text: string;
  channel: 'WHATSAPP' | 'EMAIL';
  graceMs: number;
}

interface Sighting {
  since: number;
  toldAt: number | null;
}

export interface SystemWatchResult {
  status: 'CHECKED' | 'SKIPPED';
  problems: number;
  alerts: number;
}

function lostJobsText(records: readonly DeadLetterRecord[]): string {
  const byQueue = new Map<string, number>();
  for (const { queue } of records) byQueue.set(queue, (byQueue.get(queue) ?? 0) + 1);
  const where = [...byQueue]
    .sort(([, a], [, b]) => b - a)
    .map(([queue, count]) => `${queueLabel(queue)} (${count})`)
    .join(', ');
  const total =
    records.length === 1 ? '1 tarefa falhou de vez' : `${records.length} tarefas falharam de vez`;
  return `${total} nas últimas 24 horas: ${where}. Veja o motivo e reprocesse em Sistema > Filas & Jobs.`;
}

@Injectable()
export class SystemWatchService implements OnModuleInit {
  constructor(
    private readonly workers: WorkerFactory,
    private readonly queues: QueueManager,
    private readonly db: TenantDatabase,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    @Inject(EVOLUTION_TRANSPORT) private readonly evolution: EvolutionTransport,
    private readonly email: ResendEmailClient,
    private readonly config: AppConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(SystemWatchService.name);
  }

  async onModuleInit(): Promise<void> {
    this.workers.create(QUEUE.systemWatch, () => this.watch());
    await this.queues
      .get(QUEUE.systemWatch)
      .upsertJobScheduler(
        'system-watch',
        { pattern: '*/15 7-22 * * *', tz: 'America/Sao_Paulo' },
        { name: 'system-watch', data: {} },
      );
  }

  async watch(): Promise<SystemWatchResult> {
    if (this.config.appEnv !== 'production') return { status: 'SKIPPED', problems: 0, alerts: 0 };
    return this.check();
  }

  async check(now: number = Date.now()): Promise<SystemWatchResult> {
    const problems = (
      await Promise.all([this.failingVendors(), this.lostJobs(now), this.whatsappDown()])
    ).flat();
    const key = this.keys.global('system-watch', 'open');
    const open = JSON.parse((await this.redis.get(key)) ?? '{}') as Record<string, Sighting>;
    const seen: Record<string, Sighting> = {};
    let alerts = 0;
    for (const problem of problems) {
      const sighting = open[problem.key] ?? { since: now, toldAt: null };
      const settled = now - sighting.since >= problem.graceMs;
      const quiet = sighting.toldAt !== null && now - sighting.toldAt < DAY_MS;
      const told = settled && !quiet && (await this.tell(problem, now));
      if (told) alerts += 1;
      seen[problem.key] = told ? { ...sighting, toldAt: now } : sighting;
    }
    await this.redis.set(key, JSON.stringify(seen), 'EX', MEMORY_SECONDS);
    this.logger.info(
      { event: 'system_watch', problems: problems.map((problem) => problem.key), alerts },
      'vigia do sistema concluído',
    );
    return { status: 'CHECKED', problems: problems.length, alerts };
  }

  private async failingVendors(): Promise<Problem[]> {
    const rows = (await this.db.runAsSystem((tx) =>
      tx.execute(sql`
        with calls as (${VENDOR_CALLS_24H}),
        answered as (
          select vendor, max(created_at) as at from calls where error is null group by vendor
        )
        select calls.vendor, count(*)::int as failures,
               bool_or(calls.error = 'VENDOR_AUTH') as refused
        from calls left join answered on answered.vendor = calls.vendor
        where calls.error is not null
          and (answered.at is null or calls.created_at > answered.at)
        group by calls.vendor
        having count(*) >= ${FAILURES_IN_A_ROW} or bool_or(calls.error = 'VENDOR_AUTH')
      `),
    )) as unknown as ReadonlyArray<{ vendor: string; failures: number; refused: boolean }>;
    return rows.map(({ vendor, failures, refused }) => ({
      key: `vendor-${vendor}`,
      channel: 'WHATSAPP',
      graceMs: 0,
      text: `${
        refused
          ? `${vendorName(vendor)} está recusando as chamadas de IA: saldo esgotado ou chave inválida.`
          : `${vendorName(vendor)} falhou nas últimas ${failures} chamadas de IA.`
      } Enquanto isso, as respostas saem pelo próximo fornecedor da lista, que pode custar mais. ${
        refused
          ? 'Confira o saldo e teste a chave em Sistema > Integrações & Chaves.'
          : 'Acompanhe em Sistema > Saúde & Disponibilidade.'
      }`,
    }));
  }

  private async lostJobs(now: number): Promise<Problem[]> {
    const jobs = await this.queues.deadLetterQueue().getJobs(['waiting'], 0, LOST_JOBS_READ - 1);
    const recent = jobs.filter((job) => now - job.timestamp < DAY_MS);
    if (recent.length === 0) return [];
    const text = lostJobsText(recent.map((job) => job.data as DeadLetterRecord));
    return [{ key: 'lost-jobs', channel: 'WHATSAPP', graceMs: 0, text }];
  }

  private async whatsappDown(): Promise<Problem[]> {
    if (!this.evolution.hasCredentials()) return [];
    const connected = await this.whatsappConnected().catch(() => false);
    if (connected) return [];
    return [
      {
        key: 'whatsapp',
        channel: 'EMAIL',
        graceMs: RECONNECT_GRACE_MS,
        text: 'O WhatsApp da MOVIVO está desconectado. Até reconectar, os alunos não recebem respostas nem links.\n\nAbra Sistema > Integrações & Chaves e leia o QR Code com o celular da empresa.\n\nO que ficou por enviar sai sozinho quando a conexão voltar, por cerca de 4 horas. Depois disso, aparece em Sistema > Filas & Jobs.',
      },
    ];
  }

  private async whatsappConnected(): Promise<boolean> {
    const instance = await this.evolution.currentInstanceName();
    return instance !== null && (await this.evolution.connectionState(instance)) === 'CONNECTED';
  }

  private async tell(problem: Problem, now: number): Promise<boolean> {
    if (problem.channel === 'EMAIL') return this.emailAdmins(problem.text);
    await enqueueStaffQueueAlert(this.queues, this.logger, {
      caseId: `system-${problem.key}-${now}`,
      text: `Aviso do sistema MOVIVO\n${problem.text}`,
    });
    return true;
  }

  private async emailAdmins(text: string): Promise<boolean> {
    const admins = await this.db.runAsSystem((tx) =>
      tx
        .select({ email: staff.email })
        .from(staff)
        .where(and(eq(staff.role, 'ADMIN'), eq(staff.status, 'ACTIVE'))),
    );
    const results = await Promise.all(
      admins.map(({ email }) =>
        this.email.send({ to: email, subject: 'WhatsApp da MOVIVO desconectado', text }),
      ),
    );
    const sent = results.some((result) => result.ok);
    if (!sent) {
      this.logger.error({ event: 'system_watch_email_failed' }, 'aviso por e-mail não saiu');
    }
    return sent;
  }
}
