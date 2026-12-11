import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ControlCenterCapability as Capability,
  SECRET_CATALOG,
  secretWriteInputSchema,
  type SecretDefinition,
  type SystemSecretsResponse,
} from '@movivo/shared';
import { eq, inArray } from 'drizzle-orm';

import { probeGeminiModel, probeVendorKey } from '../../../core/ai/vendors';
import { probeEvolutionKey } from '../../whatsapp/evolution-transport';
import { httpProbe } from './http-probe';
import { AppConfigService, PANEL_MANAGED_KEYS, type PanelManagedKey } from '../../../core/config';
import { envSchema } from '../../../core/config/env.schema';
import { HealthCipherService } from '../../../core/database/health-cipher.service';
import { staff, systemSecrets, systemSecretTests } from '../../../core/database/schema';
import { TenantDatabase } from '../../../core/database/tenant-database.service';
import { strictSafeParse } from '../../../core/validation/strict-input';
import { capabilitiesForRole } from '../../auth/capabilities';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { AuditService } from '../audit.service';

const TIMEZONE = 'America/Sao_Paulo' as const;
const SYNC_INTERVAL_MS = 30_000;
const PROBE_TIMEOUT_MS = 8000;

type TestResult = { ok: boolean; message: string };

@Injectable()
export class SystemSecretsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SystemSecretsService.name);
  private timer: NodeJS.Timeout | undefined;
  private lastSync = '';

  constructor(
    private readonly db: TenantDatabase,
    private readonly config: AppConfigService,
    private readonly cipher: HealthCipherService,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.sync().catch(() => this.logger.error('chaves do painel não carregadas na subida'));
    this.timer = setInterval(() => void this.sync().catch(() => undefined), SYNC_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async sync(force = false): Promise<void> {
    const rows = await this.db.runAsSystem((tx) => tx.select().from(systemSecrets));
    const signature = rows
      .map((row) => `${row.key}:${row.updatedAt.toISOString()}`)
      .sort()
      .join('|');
    if (!force && signature === this.lastSync) return;
    const present = new Set<string>();
    let failed = false;
    for (const row of rows) {
      if (!this.isManaged(row.key)) continue;
      try {
        this.config.setPanelOverride(row.key, await this.cipher.decryptText(row.valueCipher));
        present.add(row.key);
      } catch {
        failed = true;
        present.add(row.key);
        this.logger.error(`chave do painel não decifrou: ${row.key}`);
      }
    }
    for (const key of PANEL_MANAGED_KEYS) {
      if (!present.has(key)) this.config.setPanelOverride(key, null);
    }
    this.lastSync = failed ? '' : signature;
  }

  async list(actor: AuthenticatedUser): Promise<SystemSecretsResponse> {
    const { rows, tests } = await this.db.runAsSystem(async (tx) => ({
      rows: await tx
        .select({
          key: systemSecrets.key,
          updatedAt: systemSecrets.updatedAt,
          updatedByName: staff.name,
          updatedByEmail: staff.email,
          lastTestOk: systemSecrets.lastTestOk,
          lastTestMessage: systemSecrets.lastTestMessage,
          lastTestAt: systemSecrets.lastTestAt,
        })
        .from(systemSecrets)
        .leftJoin(staff, eq(staff.id, systemSecrets.updatedBy)),
      tests: await tx.select().from(systemSecretTests),
    }));
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const testByKey = new Map(tests.map((test) => [test.key, test]));

    const entries = SECRET_CATALOG.filter((item) => this.isManaged(item.key)).map((item) => {
      const key = item.key as PanelManagedKey;
      const source = this.config.sourceOf(key);
      const row = byKey.get(key);
      const panelTest =
        source === 'PANEL' && row?.lastTestAt && row.lastTestOk !== null && row.lastTestMessage
          ? { ok: row.lastTestOk, message: row.lastTestMessage, at: row.lastTestAt.toISOString() }
          : null;
      const serverTest = testByKey.get(key);
      return {
        key,
        configured: source !== 'MISSING',
        source,
        value: item.kind === 'SETTING' ? (this.config.managedValue(key) ?? null) : null,
        updatedAt: source === 'PANEL' ? (row?.updatedAt.toISOString() ?? null) : null,
        updatedByName:
          source === 'PANEL' ? (row?.updatedByName ?? row?.updatedByEmail ?? null) : null,
        lastTest:
          panelTest ??
          (source === 'SERVER' && serverTest
            ? {
                ok: serverTest.ok,
                message: serverTest.message,
                at: serverTest.testedAt.toISOString(),
              }
            : null),
      };
    });

    const health = this.config.healthCipher;
    const database = this.config.database as unknown as { password?: string };
    const redis = this.config.redis as unknown as { password?: string };
    const jwt = this.config.jwt as unknown as { privateKey?: string };
    return {
      data: {
        entries,
        serverManaged: [
          { label: 'Senha do banco de dados', configured: Boolean(database.password) },
          { label: 'Senha do Redis', configured: Boolean(redis.password) },
          { label: 'Chave de assinatura do login (JWT)', configured: Boolean(jwt.privateKey) },
          {
            label: health.provider === 'VAULT' ? 'Acesso ao Vault (cifra)' : 'Chave local da cifra',
            configured: Boolean(health.provider === 'VAULT' ? health.vaultToken : health.keyring),
          },
        ],
        canWrite: capabilitiesForRole(actor.role).includes(Capability.SYSTEM_SECRETS_WRITE),
      },
      meta: {
        generatedAt: new Date().toISOString(),
        timezone: TIMEZONE,
        dataQuality: [
          'Os valores das chaves nunca saem do servidor: aqui só aparece se estão configuradas e o último teste.',
        ],
      },
    };
  }

  async set(actor: AuthenticatedUser, key: string, body: unknown) {
    const definition = this.definition(key);
    const parsed = strictSafeParse(secretWriteInputSchema, body);
    if (!parsed.success) throw new BadRequestException('Informe o valor.');
    const value = parsed.data.value.trim();
    this.validate(definition, value);

    let test: TestResult | null = null;
    if (definition.testable && !parsed.data.skipTest) {
      test = await this.probe(definition.key as PanelManagedKey, value);
      if (!test.ok) {
        throw new UnprocessableEntityException({
          code: 'SECRET_TEST_FAILED',
          message: `${test.message} Nada foi salvo.`,
        });
      }
    }

    const valueCipher = await this.cipher.encryptText(value);
    const now = new Date();
    await this.db.runAsSystem(async (tx) => {
      await tx
        .insert(systemSecrets)
        .values({
          key: definition.key,
          valueCipher,
          lastTestOk: test?.ok ?? null,
          lastTestMessage: test?.message ?? null,
          lastTestAt: test ? now : null,
          updatedBy: actor.userId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: systemSecrets.key,
          set: {
            valueCipher,
            lastTestOk: test?.ok ?? null,
            lastTestMessage: test?.message ?? null,
            lastTestAt: test ? now : null,
            updatedBy: actor.userId,
            updatedAt: now,
          },
        });
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'system.secret.set',
        entityType: 'system_secrets',
        entityId: actor.userId,
        changes: { key: definition.key, tested: test !== null, skippedTest: parsed.data.skipTest },
      });
    });
    this.config.setPanelOverride(definition.key as PanelManagedKey, value);
    return this.envelope({
      ok: true,
      message: test
        ? `${definition.label}: salva e testada. Já está valendo.`
        : `${definition.label}: salva. Já está valendo.`,
    });
  }

  async test(actor: AuthenticatedUser, key: string) {
    const definition = this.definition(key);
    if (!definition.testable) throw new BadRequestException('Esta chave não tem teste automático.');
    const managed = definition.key as PanelManagedKey;
    const value = this.config.managedValue(managed);
    const result = value
      ? await this.probe(managed, value)
      : { ok: false, message: 'Nenhum valor configurado para testar.' };
    const source = this.config.sourceOf(managed);
    const now = new Date();
    await this.db.runAsSystem(async (tx) => {
      if (source === 'PANEL') {
        await tx
          .update(systemSecrets)
          .set({ lastTestOk: result.ok, lastTestMessage: result.message, lastTestAt: now })
          .where(eq(systemSecrets.key, managed));
      } else {
        await tx
          .insert(systemSecretTests)
          .values({ key: managed, ok: result.ok, message: result.message, testedAt: now })
          .onConflictDoUpdate({
            target: systemSecretTests.key,
            set: { ok: result.ok, message: result.message, testedAt: now },
          });
      }
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'system.secret.test',
        entityType: 'system_secrets',
        entityId: actor.userId,
        changes: { key: managed, ok: result.ok },
      });
    });
    return this.envelope(result);
  }

  async remove(actor: AuthenticatedUser, key: string) {
    const definition = this.definition(key);
    await this.db.runAsSystem(async (tx) => {
      const removed = await tx
        .delete(systemSecrets)
        .where(inArray(systemSecrets.key, [definition.key]))
        .returning({ key: systemSecrets.key });
      if (!removed.length) throw new NotFoundException('Esta chave não foi definida pelo painel.');
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'system.secret.remove',
        entityType: 'system_secrets',
        entityId: actor.userId,
        changes: { key: definition.key },
      });
    });
    this.config.setPanelOverride(definition.key as PanelManagedKey, null);
    const fallback = this.config.sourceOf(definition.key as PanelManagedKey);
    return this.envelope({
      ok: true,
      message:
        fallback === 'SERVER'
          ? `${definition.label}: voltou a valer a do servidor.`
          : `${definition.label}: removida. Não há valor no servidor; a integração fica desligada.`,
    });
  }

  private isManaged(key: string): key is PanelManagedKey {
    return (PANEL_MANAGED_KEYS as readonly string[]).includes(key);
  }

  private definition(key: string): SecretDefinition {
    const definition = SECRET_CATALOG.find((item) => item.key === key);
    if (!definition || !this.isManaged(key)) throw new NotFoundException('Chave desconhecida.');
    return definition;
  }

  private validate(definition: SecretDefinition, value: string) {
    if (/\s/.test(value))
      throw new BadRequestException('O valor não pode ter espaços nem quebras de linha.');
    if (!new RegExp(definition.pattern).test(value)) {
      throw new BadRequestException(
        `Formato inesperado para ${definition.label}: ${definition.patternHint}.`,
      );
    }
    const field = (
      envSchema as unknown as {
        shape: Record<string, { safeParse: (v: unknown) => { success: boolean } }>;
      }
    ).shape[definition.key];
    if (field && !field.safeParse(value).success) {
      throw new BadRequestException(
        `Valor recusado pelas regras do servidor para ${definition.label}.`,
      );
    }
  }

  async probe(key: PanelManagedKey, value: string): Promise<TestResult> {
    const other = (name: PanelManagedKey) => this.config.managedValue(name);
    switch (key) {
      case 'DEEPSEEK_API_KEY':
        return probeVendorKey('DEEPSEEK', value, PROBE_TIMEOUT_MS);
      case 'ANTHROPIC_API_KEY':
        return probeVendorKey('ANTHROPIC', value, PROBE_TIMEOUT_MS);
      case 'OPENAI_API_KEY':
        return probeVendorKey('OPENAI', value, PROBE_TIMEOUT_MS);
      case 'GROQ_API_KEY':
        return probeVendorKey('GROQ', value, PROBE_TIMEOUT_MS);
      case 'GEMINI_API_KEY':
        return probeVendorKey('GEMINI', value, PROBE_TIMEOUT_MS);
      case 'GEMINI_MODEL':
      case 'GEMINI_FALLBACK_MODEL': {
        const key = other('GEMINI_API_KEY');
        if (!key)
          return { ok: false, message: 'Cadastre a chave do Gemini antes de testar o modelo.' };
        return probeGeminiModel(key, value, PROBE_TIMEOUT_MS);
      }
      case 'EVOLUTION_API_KEY':
        return probeEvolutionKey(this.config.evolution.baseUrl, value, PROBE_TIMEOUT_MS);
      case 'ASAAS_API_KEY':
        return httpProbe(`${this.config.payment.asaasApiUrl.replace(/\/+$/, '')}/finance/balance`, {
          headers: { access_token: value, 'User-Agent': 'movivo-control-center' },
        });
      case 'RESEND_API_KEY':
        return httpProbe('https://api.resend.com/domains', {
          headers: { authorization: `Bearer ${value}` },
          restrictedOk: true,
        });
      case 'POSTHOG_PERSONAL_API_KEY':
      case 'POSTHOG_PROJECT_ID': {
        const apiKey =
          key === 'POSTHOG_PERSONAL_API_KEY' ? value : other('POSTHOG_PERSONAL_API_KEY');
        const project = key === 'POSTHOG_PROJECT_ID' ? value : other('POSTHOG_PROJECT_ID');
        if (!apiKey || !project) {
          return { ok: false, message: 'Preencha a chave pessoal e o ID do projeto para testar.' };
        }
        const host = (this.config.posthog?.apiHost ?? 'https://us.posthog.com').replace(/\/+$/, '');
        return httpProbe(`${host}/api/projects/${encodeURIComponent(project)}/`, {
          headers: { authorization: `Bearer ${apiKey}` },
        });
      }
      case 'GITHUB_TOKEN':
      case 'GITHUB_REPOSITORY': {
        const token = key === 'GITHUB_TOKEN' ? value : other('GITHUB_TOKEN');
        const repository = key === 'GITHUB_REPOSITORY' ? value : other('GITHUB_REPOSITORY');
        if (!token || !repository) {
          return { ok: false, message: 'Preencha o token e o repositório para testar.' };
        }
        return httpProbe(`https://api.github.com/repos/${repository}`, {
          headers: {
            authorization: `Bearer ${token}`,
            accept: 'application/vnd.github+json',
            'User-Agent': 'movivo-control-center',
          },
        });
      }
      case 'GRAFANA_OTLP_TOKEN': {
        const endpoint = other('GRAFANA_OTLP_ENDPOINT');
        const instance = other('GRAFANA_OTLP_INSTANCE_ID');
        if (!endpoint || !instance) {
          return {
            ok: false,
            message: 'Preencha o endpoint e o Instance ID antes de testar o token.',
          };
        }
        return httpProbe(`${endpoint.replace(/\/+$/, '')}/v1/logs`, {
          method: 'POST',
          headers: {
            authorization: `Basic ${Buffer.from(`${instance}:${value}`).toString('base64')}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ resourceLogs: [] }),
        });
      }
      default:
        return { ok: false, message: 'Esta chave não tem teste automático.' };
    }
  }

  private envelope<T>(data: T) {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }
}
