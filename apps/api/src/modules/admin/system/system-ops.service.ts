import os from 'node:os';

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  queueLabel,
  type ComponentState,
  type SystemComponent,
  type SystemOpsResponse,
} from '@movivo/shared';
import { Job, type Queue } from 'bullmq';
import { sql } from 'drizzle-orm';

import { AppConfigService } from '../../../core/config';
import { DatabaseHealthService } from '../../../core/database/database-health.service';
import { HealthCipherService } from '../../../core/database/health-cipher.service';
import { TenantDatabase } from '../../../core/database/tenant-database.service';
import { RedisHealthService } from '../../../core/redis/redis-health.service';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { QueueManager } from '../../jobs/queue-manager.service';
import { AuditService } from '../audit.service';
import { ControlCenterService } from '../control-center.service';

const TIMEZONE = 'America/Sao_Paulo' as const;
const CHECK_TIMEOUT_MS = 4000;
const FAILED_JOBS_PER_QUEUE = 10;
const FAILED_JOBS_TOTAL = 40;
const STARTED_AT = new Date();

const AI_VENDORS = [
  { vendor: 'DEEPSEEK', name: 'DeepSeek' },
  { vendor: 'ANTHROPIC', name: 'Anthropic (Claude)' },
  { vendor: 'OPENAI', name: 'OpenAI' },
  { vendor: 'GROQ', name: 'Groq (transcrição)' },
] as const;

export function sanitizeReason(reason: string | null | undefined): string {
  if (!reason) return 'Sem motivo registrado.';
  return reason
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[cpf]')
    .replace(/(?<![\w-])\+?\d[\d\s().-]{9,}\d(?![\w-])/g, '[número]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

async function withTimeout<T>(promise: Promise<T>, ms = CHECK_TIMEOUT_MS): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function timed<T>(check: () => Promise<T>) {
  const start = performance.now();
  try {
    const value = await withTimeout(check());
    return { ok: true as const, value, latencyMs: Math.round(performance.now() - start) };
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error && error.message === 'timeout' ? 'Sem resposta em 4 s.' : 'Falhou.',
      latencyMs: Math.round(performance.now() - start),
    };
  }
}

const WORST: readonly ComponentState[] = ['DOWN', 'DEGRADED', 'NOT_CONFIGURED', 'IDLE', 'OK'];

@Injectable()
export class SystemOpsService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly config: AppConfigService,
    private readonly databaseHealth: DatabaseHealthService,
    private readonly redisHealth: RedisHealthService,
    private readonly cipher: HealthCipherService,
    private readonly queues: QueueManager,
    private readonly controlCenter: ControlCenterService,
    private readonly audit: AuditService,
  ) {}

  async overview(): Promise<SystemOpsResponse> {
    const [database, redis, cipher, whatsapp, queues, ai, outbox] = await Promise.all([
      timed(() => this.databaseHealth.ping()),
      timed(() => this.redisHealth.ping()),
      timed(async () => {
        const sealed = await this.cipher.encryptText('movivo-healthcheck');
        return (await this.cipher.decryptText(sealed)) === 'movivo-healthcheck';
      }),
      timed(() => this.controlCenter.integration()),
      this.queueStats(),
      this.aiHealth(),
      this.outbox(),
    ]);

    const failedTotal = queues.list.reduce((sum, queue) => sum + queue.failed, 0);
    const components: SystemComponent[] = [
      {
        key: 'database',
        name: 'Banco de dados (Postgres)',
        group: 'INFRA',
        state: database.ok ? (database.latencyMs > 500 ? 'DEGRADED' : 'OK') : 'DOWN',
        latencyMs: database.latencyMs,
        detail: database.ok ? 'Respondendo pelo PgBouncer.' : `Sem conexão: ${database.error}`,
      },
      {
        key: 'redis',
        name: 'Redis (cache e filas)',
        group: 'INFRA',
        state: redis.ok ? (redis.latencyMs > 300 ? 'DEGRADED' : 'OK') : 'DOWN',
        latencyMs: redis.latencyMs,
        detail: redis.ok ? 'Mestre encontrado pelo Sentinel.' : `Sem conexão: ${redis.error}`,
      },
      {
        key: 'cipher',
        name:
          this.config.healthCipher.provider === 'VAULT' ? 'Cifra (Vault Transit)' : 'Cifra local',
        group: 'INFRA',
        state: cipher.ok && cipher.value ? 'OK' : 'DOWN',
        latencyMs: cipher.latencyMs,
        detail:
          cipher.ok && cipher.value
            ? 'Cifra e decifra um texto de teste.'
            : 'Não conseguiu cifrar. Dados de saúde não podem ser gravados.',
      },
      {
        key: 'queues',
        name: 'Filas de jobs (BullMQ)',
        group: 'INFRA',
        state: !queues.ok ? 'DOWN' : failedTotal > 0 ? 'DEGRADED' : 'OK',
        latencyMs: null,
        detail: !queues.ok
          ? 'Não foi possível ler as filas.'
          : failedTotal > 0
            ? `${failedTotal} job(s) com falha guardados para reprocessar.`
            : `${queues.list.length} filas, nenhuma falha guardada.`,
      },
      this.whatsappComponent(whatsapp),
      {
        key: 'payment',
        name: `Pagamentos (${this.config.payment.provider === 'ASAAS' ? 'Asaas' : this.config.payment.provider})`,
        group: 'INTEGRATION',
        state:
          this.config.payment.provider === 'MOCK'
            ? 'IDLE'
            : this.config.payment.asaasApiKey
              ? 'OK'
              : 'NOT_CONFIGURED',
        latencyMs: null,
        detail:
          this.config.payment.provider === 'MOCK'
            ? 'Simulado: nenhuma cobrança real.'
            : this.config.payment.asaasApiUrl.includes('sandbox')
              ? 'Asaas em sandbox (cobranças de teste).'
              : 'Asaas em produção.',
      },
      {
        key: 'email',
        name: 'E-mail (Resend)',
        group: 'INTEGRATION',
        state: this.config.email.apiKey ? 'OK' : 'NOT_CONFIGURED',
        latencyMs: null,
        detail: this.config.email.apiKey
          ? `Remetente ${this.config.email.from}.`
          : 'Sem chave: e-mails não são enviados.',
      },
      {
        key: 'posthog',
        name: 'Analytics (PostHog)',
        group: 'INTEGRATION',
        state: this.config.posthog ? 'OK' : 'NOT_CONFIGURED',
        latencyMs: null,
        detail: this.config.posthog
          ? 'Leitura de tráfego pela API ligada.'
          : 'Sem chave: o painel de tráfego fica vazio.',
      },
      {
        key: 'ai-gateway',
        name: 'Gateway de IA',
        group: 'AI',
        state:
          ai.calls24h === 0
            ? 'IDLE'
            : ai.completed24h === 0
              ? 'DOWN'
              : ai.failed24h / ai.calls24h > 0.2
                ? 'DEGRADED'
                : 'OK',
        latencyMs: null,
        detail:
          ai.calls24h === 0
            ? 'Nenhuma chamada de IA nas últimas 24h.'
            : ai.completed24h === 0
              ? ai.lastErrorCode === 'VENDOR_AUTH'
                ? `Todas as ${ai.calls24h} chamadas falharam: os provedores recusaram (chave inválida ou sem saldo). Teste as chaves em Integrações & Chaves e confira os créditos.`
                : `Todas as ${ai.calls24h} chamadas falharam (${ai.lastErrorCode ?? 'erro desconhecido'}).`
              : `${ai.completed24h} de ${ai.calls24h} chamadas concluídas em 24h.`,
      },
      ...ai.vendors.map((vendor): SystemComponent => {
        const allFailed = vendor.calls24h > 0 && vendor.failed24h === vendor.calls24h;
        const rate = vendor.calls24h ? vendor.failed24h / vendor.calls24h : 0;
        return {
          key: `ai-${vendor.vendor.toLowerCase()}`,
          name: vendor.name,
          group: 'AI',
          state: !vendor.configured
            ? 'NOT_CONFIGURED'
            : vendor.calls24h === 0
              ? 'IDLE'
              : allFailed
                ? 'DOWN'
                : rate > 0.2
                  ? 'DEGRADED'
                  : 'OK',
          latencyMs: null,
          detail: !vendor.configured
            ? 'Sem chave cadastrada.'
            : vendor.calls24h === 0
              ? 'Nenhuma chamada nas últimas 24h.'
              : vendor.lastErrorCode === 'VENDOR_AUTH' && allFailed
                ? 'Recusada pelo provedor (chave inválida ou sem saldo).'
                : `${vendor.failed24h} de ${vendor.calls24h} chamadas falharam em 24h.`,
        };
      }),
    ];

    const overall =
      WORST.find((state) =>
        components.some(
          (component) =>
            component.state === state && state !== 'IDLE' && state !== 'NOT_CONFIGURED',
        ),
      ) ?? 'OK';

    const memory = process.memoryUsage();
    const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;
    return {
      data: {
        checkedAt: new Date().toISOString(),
        overall,
        components,
        runtime: {
          revision:
            process.env.MOVIVO_REVISION && process.env.MOVIVO_REVISION !== 'unknown'
              ? process.env.MOVIVO_REVISION.slice(0, 40)
              : 'local',
          environment: this.config.appEnv,
          nodeVersion: process.version,
          startedAt: STARTED_AT.toISOString(),
          uptimeSeconds: Math.round(process.uptime()),
          memoryRssMb: mb(memory.rss),
          heapUsedMb: mb(memory.heapUsed),
          heapTotalMb: mb(memory.heapTotal),
          loadAverage: os.loadavg().map((value) => Math.round(value * 100) / 100),
          cpuCount: os.cpus().length,
          timezone: TIMEZONE,
        },
        queues: queues.list,
        failedJobs: queues.failedJobs,
        ai: {
          vendors: ai.vendors,
          errors: ai.errors,
          calls24h: ai.calls24h,
          failed24h: ai.failed24h,
        },
        outbox,
      },
      meta: {
        generatedAt: new Date().toISOString(),
        timezone: TIMEZONE,
        dataQuality: [
          'Banco, Redis, cifra e WhatsApp são checados ao vivo a cada atualização (limite de 4 s cada).',
          'IA: situação calculada pelas chamadas reais das últimas 24h (model_runs).',
        ],
      },
    };
  }

  private whatsappComponent(
    result: Awaited<
      ReturnType<typeof timed<Awaited<ReturnType<ControlCenterService['integration']>>>>
    >,
  ): SystemComponent {
    if (!result.ok) {
      return {
        key: 'whatsapp',
        name: 'WhatsApp (Evolution)',
        group: 'INTEGRATION',
        state: 'DOWN',
        latencyMs: result.latencyMs,
        detail: `Evolution não respondeu: ${result.error}`,
      };
    }
    const whatsapp = result.value.data.whatsapp;
    const connected = whatsapp.status === 'CONNECTED';
    return {
      key: 'whatsapp',
      name: 'WhatsApp (Evolution)',
      group: 'INTEGRATION',
      state: !whatsapp.configured
        ? 'NOT_CONFIGURED'
        : connected
          ? 'OK'
          : whatsapp.status === 'CONNECTING'
            ? 'DEGRADED'
            : 'DOWN',
      latencyMs: result.latencyMs,
      detail: !whatsapp.configured
        ? 'Nenhuma instância configurada.'
        : connected
          ? `Instância ${whatsapp.instanceName ?? ''} conectada.`
          : 'Instância desconectada: leia o QR Code em Integrações.',
    };
  }

  async queueCounts(): Promise<SystemOpsResponse['data']['queues'] | null> {
    try {
      return await withTimeout(
        Promise.all(
          this.queues.registeredNames().map(async (name) => {
            const queue = this.queues.get(name);
            const [counts, paused] = await Promise.all([
              queue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed'),
              queue.isPaused(),
            ]);
            return {
              name,
              label: queueLabel(name),
              waiting: counts.waiting ?? 0,
              active: counts.active ?? 0,
              delayed: counts.delayed ?? 0,
              failed: counts.failed ?? 0,
              completed: counts.completed ?? 0,
              paused,
            };
          }),
        ),
        8000,
      );
    } catch {
      return null;
    }
  }

  private async queueStats() {
    try {
      const list = await this.queueCounts();
      if (!list) return { ok: false, list: [], failedJobs: [] };
      const withFailures = list.filter((queue) => queue.failed > 0);
      const failedJobs = (
        await Promise.all(
          withFailures.map(async (item) => {
            const jobs = await this.queues
              .get(item.name as Parameters<QueueManager['get']>[0])
              .getFailed(0, FAILED_JOBS_PER_QUEUE - 1);
            return jobs.map((job) => ({
              queue: item.name,
              queueLabel: item.label,
              id: String(job.id ?? ''),
              name: job.name,
              reason: sanitizeReason(job.failedReason),
              attempts: job.attemptsMade,
              failedAt: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
            }));
          }),
        )
      )
        .flat()
        .sort((a, b) => (b.failedAt ?? '').localeCompare(a.failedAt ?? ''))
        .slice(0, FAILED_JOBS_TOTAL);
      list.sort((a, b) => b.failed - a.failed || a.label.localeCompare(b.label));
      return { ok: true, list, failedJobs };
    } catch {
      return { ok: false, list: [], failedJobs: [] };
    }
  }

  private queue(name: string): Queue {
    if (!(this.queues.registeredNames() as readonly string[]).includes(name)) {
      throw new NotFoundException('Fila não encontrada.');
    }
    return this.queues.get(name as Parameters<QueueManager['get']>[0]);
  }

  async retryJob(actor: AuthenticatedUser, queueName: string, jobId: string) {
    const job = await Job.fromId(this.queue(queueName), jobId);
    if (!job) throw new NotFoundException('Job não encontrado.');
    if (!(await job.isFailed()))
      throw new BadRequestException('Só dá para reprocessar job que falhou.');
    await job.retry('failed');
    await this.log(actor, 'system.queue.job.retry', { queue: queueName, jobId });
    return this.envelope({ message: 'Job enviado de volta para a fila.' });
  }

  async removeJob(actor: AuthenticatedUser, queueName: string, jobId: string) {
    const job = await Job.fromId(this.queue(queueName), jobId);
    if (!job) throw new NotFoundException('Job não encontrado.');
    if (!(await job.isFailed()))
      throw new BadRequestException('Só dá para descartar job que falhou.');
    await job.remove();
    await this.log(actor, 'system.queue.job.remove', { queue: queueName, jobId });
    return this.envelope({ message: 'Job descartado.' });
  }

  async retryAllFailed(actor: AuthenticatedUser, queueName: string) {
    const queue = this.queue(queueName);
    const failed = await queue.getFailedCount();
    if (failed === 0) throw new BadRequestException('Esta fila não tem falhas para reprocessar.');
    await queue.retryJobs({ state: 'failed', count: 1000 });
    await this.log(actor, 'system.queue.retry_all', { queue: queueName, failed });
    return this.envelope({ message: `${failed} job(s) enviados de volta para a fila.` });
  }

  async setPaused(actor: AuthenticatedUser, queueName: string, paused: boolean) {
    const queue = this.queue(queueName);
    if (paused) await queue.pause();
    else await queue.resume();
    await this.log(actor, paused ? 'system.queue.pause' : 'system.queue.resume', {
      queue: queueName,
    });
    return this.envelope({ message: paused ? 'Fila pausada.' : 'Fila retomada.' });
  }

  private async aiHealth() {
    const llm = this.config.llm;
    const audio = this.config.audioTranscription;
    const configured: Record<string, boolean> = {
      DEEPSEEK: Boolean(llm.deepseekApiKey),
      ANTHROPIC: Boolean(llm.anthropicApiKey),
      OPENAI: Boolean(llm.openaiApiKey),
      GROQ: Boolean(audio.groqApiKey),
    };
    const rows = (await this.db.runAsSystem((tx) =>
      tx.execute(sql`
        select vendor,
               count(*)::int as calls,
               count(*) filter (where status <> 'COMPLETED')::int as failed,
               max(created_at) filter (where status = 'COMPLETED') as last_success,
               max(created_at) filter (where status <> 'COMPLETED') as last_error
        from model_runs
        where created_at >= now() - interval '24 hours' and vendor is not null
        group by vendor
      `),
    )) as unknown as Array<{
      vendor: string;
      calls: number;
      failed: number;
      last_success: Date | string | null;
      last_error: Date | string | null;
    }>;
    const errors = (await this.db.runAsSystem((tx) =>
      tx.execute(sql`
        select coalesce(vendor, 'TODAS_AS_ROTAS') as vendor, coalesce(model, '-') as model,
               coalesce(error_code, 'DESCONHECIDO') as error_code,
               count(*)::int as count, max(created_at) as last_at
        from model_runs
        where created_at >= now() - interval '24 hours' and status <> 'COMPLETED'
        group by 1, 2, 3
        order by 4 desc
        limit 20
      `),
    )) as unknown as Array<{
      vendor: string;
      model: string;
      error_code: string;
      count: number;
      last_at: Date | string;
    }>;
    const [totals] = (await this.db.runAsSystem((tx) =>
      tx.execute(sql`
        select count(*)::int as calls,
               count(*) filter (where status <> 'COMPLETED')::int as failed,
               count(*) filter (where status = 'COMPLETED')::int as completed,
               (array_agg(error_code order by created_at desc) filter (where status <> 'COMPLETED'))[1] as last_error_code,
               max(created_at) filter (where status = 'COMPLETED') as last_success
        from model_runs
        where created_at >= now() - interval '24 hours'
      `),
    )) as unknown as Array<{
      calls: number;
      failed: number;
      completed: number;
      last_error_code: string | null;
      last_success: Date | string | null;
    }>;
    const iso = (value: Date | string | null) => (value ? new Date(value).toISOString() : null);
    const lastCode = new Map<string, string>();
    for (const error of errors) {
      if (!lastCode.has(error.vendor)) lastCode.set(error.vendor, error.error_code);
    }
    const vendors = AI_VENDORS.map(({ vendor, name }) => {
      const row = rows.find((item) => item.vendor === vendor);
      return {
        vendor,
        name,
        configured: configured[vendor] ?? false,
        calls24h: row?.calls ?? 0,
        failed24h: row?.failed ?? 0,
        lastSuccessAt: iso(row?.last_success ?? null),
        lastErrorAt: iso(row?.last_error ?? null),
        lastErrorCode: lastCode.get(vendor) ?? null,
      };
    });
    return {
      vendors,
      errors: errors.map((error) => ({
        vendor: error.vendor,
        model: error.model,
        errorCode: error.error_code,
        count: error.count,
        lastAt: iso(error.last_at) ?? new Date().toISOString(),
      })),
      calls24h: totals?.calls ?? 0,
      failed24h: totals?.failed ?? 0,
      completed24h: totals?.completed ?? 0,
      lastErrorCode: totals?.last_error_code ?? null,
      lastSuccessAt: iso(totals?.last_success ?? null),
    };
  }

  private async outbox() {
    const [row] = (await this.db.runAsSystem((tx) =>
      tx.execute(sql`
        select
          (select count(*)::int from domain_events where published_at is null) as pending,
          (select min(occurred_at) from domain_events where published_at is null) as oldest,
          (select count(*)::int from domain_event_receipts
             where status = 'PROCESSING' and claimed_at < now() - interval '10 minutes') as stuck
      `),
    )) as unknown as Array<{ pending: number; oldest: Date | string | null; stuck: number }>;
    return {
      pending: row?.pending ?? 0,
      oldestPendingAt: row?.oldest ? new Date(row.oldest).toISOString() : null,
      stuckDeliveries: row?.stuck ?? 0,
    };
  }

  private log(actor: AuthenticatedUser, action: string, changes: Record<string, unknown>) {
    return this.db.runAsSystem((tx) =>
      this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action,
        entityType: 'system',
        entityId: actor.userId,
        changes,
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
