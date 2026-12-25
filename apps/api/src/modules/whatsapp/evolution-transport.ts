import type { WhatsappSandbox } from './whatsapp-sandbox';
import { PinoLogger } from 'nestjs-pino';

import { PHONE_VERIFICATION_TEMPLATE, phoneVerificationMessage } from './message-templates';
import type { OutboundMessage, WhatsappTransport } from './whatsapp-transport';
import { resolveSecret, type SecretSource } from '../../core/config/secret-source';

export type EvolutionConnectionState =
  'NOT_CONFIGURED' | 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED';

export interface CreateInstanceResult {
  status: EvolutionConnectionState;
  qrCodeBase64: string | null;
}

export interface EvolutionTransport {
  hasCredentials(): boolean;
  createInstance(instanceName: string): Promise<CreateInstanceResult>;
  connectionState(instanceName: string): Promise<EvolutionConnectionState>;
  logout(instanceName: string): Promise<void>;
  serverInfo(): Promise<{ version: string | null; whatsappWebVersion: string | null }>;
  currentInstanceName(): Promise<string | null>;
  lastKnownInstanceName(): string | null;
  ensureWebhookConfigured(instanceName: string): Promise<void>;
  fetchQrCode(instanceName: string): Promise<string | null>;
  downloadAudio(
    instanceName: string,
    mediaKey: string,
  ): Promise<{ base64: string; mimetype: string }>;
  downloadMedia(
    instanceName: string,
    mediaKey: string,
  ): Promise<{ base64: string; mimetype: string }>;
  fetchProfilePictureUrl?(phone: string): Promise<string | null>;
}

export const EVOLUTION_TRANSPORT = Symbol('MOVIVO_EVOLUTION_TRANSPORT');

class EvolutionApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const HUMAN_DELAY_MIN_MS = 15_000;
const HUMAN_DELAY_MAX_MS = 20_000;

const TYPING_PING_MS = 3_000;
const REQUEST_TIMEOUT_MS = 90_000;

function toConnectionState(raw: string | undefined): EvolutionConnectionState {
  if (raw === 'open') return 'CONNECTED';
  if (raw === 'connecting') return 'CONNECTING';
  return 'DISCONNECTED';
}

function toEvolutionNumber(to: string): string {
  return to.startsWith('+') ? to.slice(1) : to;
}

export function toContainerReachableUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      parsed.hostname = 'host.docker.internal';
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

function renderTemplate(templateName: string, variables?: readonly string[]): string | null {
  if (templateName === PHONE_VERIFICATION_TEMPLATE) {
    const code = variables?.[0];
    return code ? phoneVerificationMessage(code) : null;
  }
  return null;
}

export interface EvolutionInboundWebhookConfig {
  readonly url: string;
  readonly token: string | undefined;
}

export class EvolutionHttpTransport implements EvolutionTransport, WhatsappTransport {
  private knownInstanceName: string | null = null;

  private readonly webhookConfigured = new Set<string>();

  private get apiKey(): string | undefined {
    return resolveSecret(this.apiKeySource);
  }

  constructor(
    private readonly baseUrl: string,
    private readonly apiKeySource: SecretSource,
    private readonly logger: PinoLogger,
    private readonly inboundWebhook?: EvolutionInboundWebhookConfig,
    private readonly onSent?: (messageId: string) => void | Promise<void>,
    private readonly sandbox?: WhatsappSandbox | null,
  ) {
    this.logger.setContext('EvolutionHttpTransport');
    if (!this.apiKey) {
      this.logger.warn('EVOLUTION_API_KEY ausente — painel de Integração ficará "não configurado"');
    }
    if (this.apiKey && !this.inboundWebhook?.token) {
      this.logger.warn(
        'EVOLUTION_WEBHOOK_TOKEN ausente — o agente não vai responder no WhatsApp: nenhum webhook de entrada será registrado nas instâncias EvolutionAPI.',
      );
    }
  }

  hasCredentials(): boolean {
    return Boolean(this.apiKey);
  }

  lastKnownInstanceName(): string | null {
    return this.knownInstanceName;
  }

  async onModuleInit(): Promise<void> {
    if (!this.apiKey || this.knownInstanceName) return;
    const name = await this.currentInstanceName().catch(() => null);
    if (name) await this.ensureWebhookConfigured(name);
  }

  async createInstance(instanceName: string): Promise<CreateInstanceResult> {
    try {
      const res = await this.request('/instance/create', {
        method: 'POST',
        body: JSON.stringify({
          instanceName,
          qrcode: true,
          integration: 'WHATSAPP-BAILEYS',
        }),
      });
      const body = (await res.json()) as { qrcode?: { base64?: string } };
      this.knownInstanceName = instanceName;
      await this.ensureWebhookConfigured(instanceName);
      return {
        status: 'CONNECTING',
        qrCodeBase64: body.qrcode?.base64 ?? null,
      };
    } catch (error) {
      if (error instanceof EvolutionApiError && error.status === 403) {
        this.knownInstanceName = instanceName;
        await this.ensureWebhookConfigured(instanceName);
        return { status: 'CONNECTING', qrCodeBase64: await this.fetchQrCode(instanceName) };
      }
      throw error;
    }
  }

  async logout(instanceName: string): Promise<void> {
    await this.request(`/instance/logout/${encodeURIComponent(instanceName)}`, {
      method: 'DELETE',
    });
  }

  async serverInfo(): Promise<{ version: string | null; whatsappWebVersion: string | null }> {
    const res = await fetch(`${this.baseUrl}/`, {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { version: null, whatsappWebVersion: null };
    const body = (await res.json().catch(() => ({}))) as {
      version?: unknown;
      whatsappWebVersion?: unknown;
    };
    return {
      version: typeof body.version === 'string' ? body.version : null,
      whatsappWebVersion:
        typeof body.whatsappWebVersion === 'string' ? body.whatsappWebVersion : null,
    };
  }

  async connectionState(instanceName: string): Promise<EvolutionConnectionState> {
    const res = await this.request(
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
      {
        method: 'GET',
      },
    );
    const body = (await res.json()) as { instance?: { state?: string } };
    return toConnectionState(body.instance?.state);
  }

  async currentInstanceName(): Promise<string | null> {
    const res = await this.request('/instance/fetchInstances', { method: 'GET' });
    const body = (await res.json()) as Array<{ name?: string; createdAt?: string }>;
    const sorted = [...body].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
    const name = sorted[0]?.name ?? null;
    if (name) this.knownInstanceName = name;
    return name;
  }

  async configureWebhook(instanceName: string, webhookUrl: string, token: string): Promise<void> {
    if (!this.apiKey) {
      this.logger.info('webhook da EvolutionAPI não registrado (sem credencial)');
      return;
    }
    const url = toContainerReachableUrl(webhookUrl);
    await this.request(`/webhook/set/${encodeURIComponent(instanceName)}`, {
      method: 'POST',
      body: JSON.stringify({
        webhook: {
          enabled: true,
          url,
          headers: { 'x-movivo-webhook-token': token, 'content-type': 'application/json' },
          byEvents: false,
          base64: false,
          events: ['MESSAGES_UPSERT'],
        },
      }),
    });
    this.logger.info({ instanceName, url }, 'webhook de entrada da EvolutionAPI registrado');
  }

  async ensureWebhookConfigured(instanceName: string): Promise<void> {
    if (!this.inboundWebhook?.token) {
      return;
    }
    if (this.webhookConfigured.has(instanceName)) return;
    try {
      await this.configureWebhook(instanceName, this.inboundWebhook.url, this.inboundWebhook.token);
      this.webhookConfigured.add(instanceName);
    } catch (error) {
      this.logger.warn(
        { instanceName, err: error instanceof Error ? error.message : 'erro desconhecido' },
        'falha ao registrar o webhook de entrada da EvolutionAPI (será tentado de novo)',
      );
    }
  }

  async fetchQrCode(instanceName: string): Promise<string | null> {
    const res = await this.request(`/instance/connect/${encodeURIComponent(instanceName)}`, {
      method: 'GET',
    });
    const body = (await res.json()) as { base64?: string };
    return body.base64 ?? null;
  }

  private sandboxed(to: string, what: string): boolean {
    if (!this.sandbox?.isSandboxed(to)) return false;
    this.logger.info(
      { event: 'whatsapp_sandbox_suppressed', what },
      'sandbox: envio não sai do ambiente local',
    );
    return true;
  }

  async send(message: OutboundMessage): Promise<void> {
    if (this.sandboxed(message.to, 'text')) return;
    if (!this.apiKey) {
      this.logger.info('envio de WhatsApp simulado (sem credencial EvolutionAPI)');
      return;
    }
    const instanceName = await this.currentInstanceName();
    if (!instanceName) {
      this.logger.info('envio de WhatsApp simulado (nenhuma instância EvolutionAPI conectada)');
      return;
    }
    await this.humanizeBeforeSend(message.to, instanceName);
    await this.sendText(instanceName, message.to, message.text);
  }

  async sendTemplate(
    to: string,
    templateName: string,
    variables?: readonly string[],
  ): Promise<void> {
    const text = renderTemplate(templateName, variables);
    if (text === null) {
      this.logger.warn({ templateName }, 'template sem equivalente na EvolutionAPI — descartado');
      return;
    }
    await this.send({ to, text });
  }

  async sendDocument(
    to: string,
    documentUrl: string,
    caption: string,
    fileName?: string,
  ): Promise<void> {
    if (this.sandboxed(to, 'document')) return;
    if (!this.apiKey) {
      this.logger.info('envio de WhatsApp simulado (sem credencial EvolutionAPI)');
      return;
    }
    const instanceName = await this.currentInstanceName();
    if (!instanceName) {
      this.logger.info('envio de WhatsApp simulado (nenhuma instância EvolutionAPI conectada)');
      return;
    }
    await this.humanizeBeforeSend(to, instanceName);
    const res = await this.request(`/message/sendMedia/${encodeURIComponent(instanceName)}`, {
      method: 'POST',
      body: JSON.stringify({
        number: toEvolutionNumber(to),
        mediatype: 'document',
        mimetype: 'application/pdf',
        media: toContainerReachableUrl(documentUrl),
        fileName: fileName ?? 'protocolo-movivo.pdf',
        caption,
      }),
    });
    await this.registerSent(res);
  }

  async sendDocumentFile(
    to: string,
    base64: string,
    caption: string,
    fileName: string,
  ): Promise<void> {
    if (this.sandboxed(to, 'document')) return;
    if (!this.apiKey) {
      this.logger.info('envio de WhatsApp simulado (sem credencial EvolutionAPI)');
      return;
    }
    const instanceName = await this.currentInstanceName();
    if (!instanceName) {
      this.logger.info('envio de WhatsApp simulado (nenhuma instância EvolutionAPI conectada)');
      return;
    }
    await this.humanizeBeforeSend(to, instanceName);
    const res = await this.request(`/message/sendMedia/${encodeURIComponent(instanceName)}`, {
      method: 'POST',
      body: JSON.stringify({
        number: toEvolutionNumber(to),
        mediatype: 'document',
        mimetype: 'application/pdf',
        media: base64,
        fileName,
        caption,
      }),
    });
    await this.registerSent(res);
  }

  downloadAudio(
    instanceName: string,
    mediaKey: string,
  ): Promise<{ base64: string; mimetype: string }> {
    return this.downloadMedia(instanceName, mediaKey);
  }

  async downloadMedia(
    instanceName: string,
    mediaKey: string,
  ): Promise<{ base64: string; mimetype: string }> {
    const key = JSON.parse(mediaKey) as unknown;
    const id = (key as { id?: unknown } | null)?.id;
    if (this.sandbox && typeof id === 'string' && this.sandbox.isSandboxMessage(id)) {
      const media = await this.sandbox.media(id);
      if (!media) throw new Error('mídia do sandbox expirada ou inexistente');
      return media;
    }
    const res = await this.request(
      `/chat/getBase64FromMediaMessage/${encodeURIComponent(instanceName)}`,
      { method: 'POST', body: JSON.stringify({ message: { key }, convertToMp4: false }) },
    );
    const maxResponseBytes = 12 * 1024 * 1024;
    const reader = res.body?.getReader();
    if (!reader) throw new Error('EvolutionAPI não devolveu áudio.');
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxResponseBytes) throw new Error('Mídia da EvolutionAPI excede o limite.');
        chunks.push(Buffer.from(value));
      }
    } catch (error) {
      await reader.cancel().catch(() => undefined);
      throw error;
    } finally {
      reader.releaseLock();
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      base64?: unknown;
      mimetype?: unknown;
    };
    if (typeof body.base64 !== 'string' || !body.base64) {
      throw new Error('EvolutionAPI não devolveu base64 para a mensagem de voz.');
    }
    return {
      base64: body.base64,
      mimetype: typeof body.mimetype === 'string' ? body.mimetype : 'audio/ogg; codecs=opus',
    };
  }

  async fetchProfilePictureUrl(phone: string): Promise<string | null> {
    if (!this.apiKey || this.sandbox?.isSandboxed(phone)) return null;
    try {
      const instanceName = await this.currentInstanceName();
      if (!instanceName) return null;
      const res = await this.request(
        `/chat/fetchProfilePictureUrl/${encodeURIComponent(instanceName)}`,
        { method: 'POST', body: JSON.stringify({ number: toEvolutionNumber(phone) }) },
      );
      const body = (await res.json()) as { profilePictureUrl?: unknown };
      return typeof body.profilePictureUrl === 'string' && body.profilePictureUrl
        ? body.profilePictureUrl
        : null;
    } catch {
      this.logger.info('foto de perfil do WhatsApp indisponível (ignorado)');
      return null;
    }
  }

  async sendTyping(to: string, durationMs: number = TYPING_PING_MS): Promise<void> {
    if (!this.apiKey || this.sandbox?.isSandboxed(to)) return;
    const instanceName = await this.currentInstanceName().catch(() => null);
    if (!instanceName) return;
    try {
      await this.sendPresence(instanceName, to, 'composing', durationMs);
    } catch {
      this.logger.info('indicador de digitação falhou (ignorado)');
    }
  }

  private async humanizeBeforeSend(to: string, instanceName: string): Promise<void> {
    const delayMs =
      HUMAN_DELAY_MIN_MS +
      Math.floor(Math.random() * (HUMAN_DELAY_MAX_MS - HUMAN_DELAY_MIN_MS + 1));
    await this.sendPresence(instanceName, to, 'composing', delayMs);
  }

  private async sendPresence(
    instanceName: string,
    to: string,
    presence: 'composing',
    delayMs: number,
  ): Promise<void> {
    await this.request(`/chat/sendPresence/${encodeURIComponent(instanceName)}`, {
      method: 'POST',
      body: JSON.stringify({ number: toEvolutionNumber(to), presence, delay: delayMs }),
    });
  }

  private async sendText(instanceName: string, to: string, text: string): Promise<void> {
    const res = await this.request(`/message/sendText/${encodeURIComponent(instanceName)}`, {
      method: 'POST',
      body: JSON.stringify({ number: toEvolutionNumber(to), text }),
    });
    await this.registerSent(res);
  }

  private async registerSent(res: Response): Promise<void> {
    if (!this.onSent) return;
    try {
      const body = (await res.json()) as { key?: { id?: unknown } };
      if (typeof body.key?.id === 'string' && body.key.id) await this.onSent(body.key.id);
    } catch {
      this.logger.info('id da mensagem enviada indisponível (ignorado)');
    }
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    if (!this.apiKey) {
      throw new Error(
        'Chave da EvolutionAPI ausente. Configure o segredo antes de usar o painel de Integração.',
      );
    }
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', apikey: this.apiKey },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new EvolutionApiError(
        res.status,
        `EvolutionAPI respondeu ${res.status} em ${path}${detail ? `: ${detail.slice(0, 500)}` : ''}`,
      );
    }
    return res;
  }
}

export async function probeEvolutionKey(
  baseUrl: string,
  apiKey: string,
  timeoutMs = 8000,
): Promise<{ ok: boolean; message: string }> {
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/instance/fetchInstances`, {
      headers: { apikey: apiKey },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) return { ok: true, message: 'A Evolution aceitou a chave.' };
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: 'A Evolution recusou a chave.' };
    }
    return { ok: false, message: `A Evolution respondeu ${response.status}.` };
  } catch {
    return { ok: false, message: 'A Evolution não respondeu (rede ou tempo esgotado).' };
  }
}

const RELEASES_URL = 'https://api.github.com/repositories/651487266/releases/latest';
const RELEASE_FAILURE_CACHE_MS = 10 * 60 * 1000;
const RELEASE_CACHE_MS = 6 * 60 * 60 * 1000;
let releaseCache: {
  at: number;
  value: { version: string; publishedAt: string | null } | null;
} | null = null;

export async function latestEvolutionRelease(): Promise<{
  version: string;
  publishedAt: string | null;
} | null> {
  if (
    releaseCache &&
    Date.now() - releaseCache.at <
      (releaseCache.value ? RELEASE_CACHE_MS : RELEASE_FAILURE_CACHE_MS)
  ) {
    return releaseCache.value;
  }
  let value: { version: string; publishedAt: string | null } | null = null;
  try {
    const res = await fetch(RELEASES_URL, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'movivo-panel' },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const body = (await res.json()) as { tag_name?: unknown; published_at?: unknown };
      if (typeof body.tag_name === 'string') {
        value = {
          version: body.tag_name.replace(/^v/, ''),
          publishedAt: typeof body.published_at === 'string' ? body.published_at : null,
        };
      }
    }
  } catch {
    value = null;
  }
  releaseCache = { at: Date.now(), value };
  return value;
}
