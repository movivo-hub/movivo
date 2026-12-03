import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import {
  AUDIO_TRANSCRIPTION_PORT,
  isAudioTranscriptionConfigured,
  type AudioTranscriptionPort,
} from '../../core/audio/audio-transcription.port';
import { AppConfigService } from '../../core/config';
import { AttendanceService } from '../../core/database/attendance.service';
import { HealthConsentService } from '../../core/database/health-consent.service';
import { HealthCipherService } from '../../core/database/health-cipher.service';
import { conversations, users } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import {
  CYCLE_INBOUND_EVENT,
  MEDIA_INBOUND_EVENT,
  SUBSCRIPTION_INBOUND_EVENT,
  WEARABLE_INBOUND_EVENT,
  type InboundMediaEvent,
  type InboundTextEvent,
} from '../../core/event-bus/events';
import { DomainEventBus } from '../../core/event-bus/event-bus.service';
import { ConversationEventsService } from '../../core/event-bus/conversation-events.service';
import { REDIS_CLIENT } from '../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../core/redis/redis-key.util';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { WhatsappMirrorService } from './whatsapp-mirror.service';
import { EVOLUTION_TRANSPORT, type EvolutionTransport } from './evolution-transport';
import { parseFeedback } from './feedback';
import { type NormalizedInbound, type RawDelivery } from './inbound/inbound-message';
import {
  type InboundProvider,
  WHATSAPP_INBOUND_EDGES,
  type WhatsappInboundEdges,
} from './inbound/whatsapp-inbound-edge';

const DEBOUNCE_MS = 15_000;
const BATCH_TTL_SECONDS = 120;
const NONCE_TTL_SECONDS = 86_400;

const USER_RATE_LIMIT = 30;
const USER_RATE_WINDOW_SECONDS = 300;

export const HEALTH_CONSENT_REVOCATION_PHRASE = 'REVOGAR CONSENTIMENTO DE SAUDE';

const MEDIA_TYPES: Readonly<Record<string, InboundMediaEvent['mediaType']>> = {
  'application/pdf': 'application/pdf',
  'image/jpeg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
};
const MAX_PDF_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MEDIA_UNSUPPORTED_MESSAGE =
  'Por aqui eu consigo ler foto da refeição e exames em PDF (até 8 MB) ou foto. Pode mandar nesse formato?';
const MEDIA_FAILED_MESSAGE =
  'Não consegui abrir esse arquivo. Pode mandar de novo em PDF ou uma foto nítida?';

function hasSignature(bytes: Buffer, mediaType: InboundMediaEvent['mediaType']): boolean {
  switch (mediaType) {
    case 'application/pdf':
      return bytes.toString('latin1', 0, 5) === '%PDF-';
    case 'image/jpeg':
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case 'image/png':
      return bytes.toString('latin1', 1, 4) === 'PNG';
    case 'image/webp':
      return (
        bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
      );
  }
}

export interface AiResponseJob {
  readonly userId: string;
  readonly batchKey: string;
  readonly correlationId: string;
  readonly enqueuedAt: number;
}

export interface IngestInput extends RawDelivery {
  readonly provider: InboundProvider;
}

@Injectable()
export class WhatsappInboundService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    @Inject(WHATSAPP_INBOUND_EDGES) private readonly edges: WhatsappInboundEdges,
    @Inject(AUDIO_TRANSCRIPTION_PORT) private readonly audioTranscription: AudioTranscriptionPort,
    @Inject(EVOLUTION_TRANSPORT) private readonly evolutionTransport: EvolutionTransport,
    private readonly db: TenantDatabase,
    private readonly queues: QueueManager,
    private readonly healthConsent: HealthConsentService,
    private readonly events: DomainEventBus,
    private readonly config: AppConfigService,
    private readonly cipher: HealthCipherService,
    private readonly attendance: AttendanceService,
    private readonly conversationEvents: ConversationEventsService,
    private readonly mirror: WhatsappMirrorService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(WhatsappInboundService.name);
  }

  async ingest(input: IngestInput): Promise<void> {
    this.logger.info(
      { event: 'webhook_received', provider: input.provider, correlationId: input.correlationId },
      'webhook recebido',
    );

    const edge = this.edges[input.provider];
    if (!edge) {
      this.reject('unknown_provider', input.correlationId, input.provider);
      return;
    }

    const verdict = edge.verify(input);
    if (!verdict.ok) {
      this.reject(verdict.reason, input.correlationId, input.provider);
      return;
    }

    const captured = edge.capture(input.body);
    if (captured) await this.mirror.capture(captured);

    const messages = edge.normalize(input.body);
    if (messages === null) {
      this.reject('invalid_payload', input.correlationId, input.provider);
      return;
    }
    if (messages.length === 0) {
      this.logger.info(
        {
          event: 'webhook_no_message',
          provider: input.provider,
          correlationId: input.correlationId,
        },
        'entrega sem mensagem processável',
      );
      return;
    }

    for (const message of messages) {
      await this.process(message, input.provider, input.correlationId);
    }
  }

  private async process(
    message: NormalizedInbound,
    provider: InboundProvider,
    correlationId: string,
  ): Promise<void> {
    const startedAt = Date.now();
    const { messageId, from } = message;

    const nonceKey = this.keys.global('wa-nonce', provider.toLowerCase(), this.hash(messageId));
    const fresh = await this.redis.set(nonceKey, '1', 'EX', NONCE_TTL_SECONDS, 'NX');
    if (fresh !== 'OK') {
      this.reject('replay', correlationId, provider);
      return;
    }

    const userId = await this.resolveUser(from);
    if (!userId) {
      this.reject('unknown_sender', correlationId, provider);
      return;
    }

    const isTextRevocation =
      message.text !== undefined && this.isHealthConsentRevocation(message.text);
    const withinBudget = await this.consumeUserBudget(userId);
    if (!withinBudget && !isTextRevocation) {
      this.logger.warn(
        { event: 'inbound_user_rate_limited', provider, userId, correlationId },
        'orçamento de mensagens do titular estourado — inbound descartado sem chamar IA',
      );
      return;
    }

    if (message.media) {
      await this.processMedia(
        message.media,
        message.messageId,
        userId,
        provider,
        correlationId,
        message.text ?? null,
      );
      return;
    }

    const resolvedText =
      message.text ?? (await this.resolveAudioText(message, provider, userId, correlationId));
    if (resolvedText === null) return;
    const text = resolvedText.replaceAll('\u0000', '');
    if (!text) return;

    const isRevocation =
      message.text !== undefined ? isTextRevocation : this.isHealthConsentRevocation(text);

    const consentCommandId = this.hash(messageId).slice(0, 40);

    if (isRevocation) {
      await this.healthConsent.revokeForUser(userId);
      await this.queues.enqueue(
        QUEUE.whatsappOutbound,
        'health-consent-revoked',
        {
          userId,
          type: 'CONSENT_STATUS',
          dedupeId: `health-consent-revoked-${consentCommandId}`,
          text: 'Seu consentimento para uso de dados de saude foi revogado. A MOVIVO cessou novos processamentos de dados de saude neste canal. O historico ja registrado sera mantido somente pelos prazos legais e para exercicio regular de direitos.',
        },
        { jobId: `health-consent-revoked-${consentCommandId}` },
      );
      this.logger.info(
        { event: 'health_consent_revoked_whatsapp', userId, correlationId },
        'consentimento de dados de saude revogado pelo titular',
      );
      return;
    }

    const subscriptionHandled =
      (await this.events.request<InboundTextEvent, boolean>(SUBSCRIPTION_INBOUND_EVENT, {
        userId,
        text,
        messageKey: consentCommandId,
      })) ?? false;
    if (subscriptionHandled) {
      this.logger.info(
        { event: 'subscription_inbound_handled', userId, correlationId },
        'pedido de gerenciamento de assinatura tratado sem LLM',
      );
      return;
    }

    for (const event of [CYCLE_INBOUND_EVENT, WEARABLE_INBOUND_EVENT]) {
      const handled =
        (await this.events.request<InboundTextEvent, boolean>(event, {
          userId,
          text,
          messageKey: consentCommandId,
        })) ?? false;
      if (handled) {
        this.logger.info(
          { event: 'command_inbound_handled', command: event, userId, correlationId },
          'comando tratado sem LLM',
        );
        return;
      }
    }

    if (!(await this.healthConsent.hasActiveForUser(userId))) {
      await this.notifyConsentInactive(userId, consentCommandId, correlationId);
      return;
    }

    const feedback = parseFeedback(message.buttonId);
    if (feedback) {
      await this.registerFeedback(userId, feedback, correlationId);
      return;
    }

    await this.trackSecondMessageSameDay(userId, correlationId);

    if (await this.attendance.isPaused(userId)) {
      await this.recordInboundWhilePaused(userId, text);
      this.logger.info(
        { event: 'inbound_held_attendance_paused', userId, correlationId },
        'atendimento automático pausado — mensagem registrada, IA não acionada',
      );
      return;
    }

    const batchKey = this.keys.forUser(userId, 'ai-response', 'batch');
    await this.redis.rpush(batchKey, JSON.stringify({ text, ts: startedAt, messageId }));
    await this.redis.expire(batchKey, BATCH_TTL_SECONDS);

    const debounceKey = this.keys.forUser(userId, 'ai-response', 'debounce');
    const isFirstOfWindow = await this.redis.set(
      debounceKey,
      '1',
      'EX',
      Math.ceil(DEBOUNCE_MS / 1000),
      'NX',
    );
    if (isFirstOfWindow === 'OK') {
      const job: AiResponseJob = {
        userId,
        batchKey,
        correlationId,
        enqueuedAt: startedAt,
      };
      await this.queues.enqueue(QUEUE.aiResponse, 'agent-response', job, { delay: DEBOUNCE_MS });
      this.logger.info(
        {
          event: 'webhook_enqueued',
          userId,
          correlationId,
          latencyMs: Date.now() - startedAt,
        },
        'inbound enfileirado em ai-response',
      );
    } else {
      this.logger.info(
        { event: 'webhook_debounced', userId, correlationId },
        'inbound agregado à janela de debounce em curso',
      );
    }
  }

  private async resolveAudioText(
    message: NormalizedInbound,
    provider: InboundProvider,
    userId: string,
    correlationId: string,
  ): Promise<string | null> {
    const audio = message.audio;
    /* v8 ignore next 3 -- defensivo: `normalizedInboundSchema` garante text XOR audio. */
    if (!audio) return null;

    const maxDuration = this.config.audioTranscription.maxDurationSeconds;
    if (audio.durationSeconds !== undefined && audio.durationSeconds > maxDuration) {
      await this.notifyFallback(
        userId,
        message.messageId,
        'Esse áudio é mais longo do que eu consigo ouvir por aqui. Pode escrever ou mandar um áudio mais curto?',
      );
      this.logger.info(
        {
          event: 'audio_too_long',
          provider,
          userId,
          correlationId,
          durationSeconds: audio.durationSeconds,
        },
        'áudio descartado: acima do teto de duração',
      );
      return null;
    }

    if (!isAudioTranscriptionConfigured(this.config.audioTranscription)) {
      await this.notifyFallback(
        userId,
        message.messageId,
        'Ainda não consigo ouvir áudio por aqui. Pode escrever, por favor?',
      );
      this.logger.info(
        { event: 'audio_transcription_not_configured', provider, userId, correlationId },
        'áudio descartado: transcrição sem credencial ou sem aprovação de dado de saúde',
      );
      return null;
    }

    const instanceName = this.evolutionTransport.lastKnownInstanceName();
    if (!instanceName) {
      await this.notifyFallback(
        userId,
        message.messageId,
        'Não consegui ouvir esse áudio agora. Pode escrever, por favor?',
      );
      this.logger.warn(
        { event: 'audio_download_failed', reason: 'no_instance', provider, userId, correlationId },
        'download de áudio falhou: instância da EvolutionAPI desconhecida',
      );
      return null;
    }

    try {
      const { base64, mimetype } = await this.evolutionTransport.downloadAudio(
        instanceName,
        audio.mediaKey,
      );
      const maxAudioBytes = 8 * 1024 * 1024;
      if (
        !/^audio\/ogg(?:\s*;\s*codecs=opus)?$/i.test(mimetype) ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64) ||
        base64.length > Math.ceil(maxAudioBytes / 3) * 4
      ) {
        throw new Error('Formato ou tamanho de áudio inválido.');
      }
      const bytes = Buffer.from(base64, 'base64');
      if (
        bytes.length === 0 ||
        bytes.length > maxAudioBytes ||
        bytes.toString('ascii', 0, 4) !== 'OggS'
      ) {
        throw new Error('O conteúdo de áudio não corresponde a Ogg.');
      }
      const transcript = await this.audioTranscription.transcribe({
        audio: bytes,
        mimeType: 'audio/ogg; codecs=opus',
      });
      await this.mirror.attachTranscript(userId, message.messageId, transcript);
      this.logger.info(
        {
          event: 'audio_transcribed',
          provider,
          userId,
          correlationId,
          durationSeconds: audio.durationSeconds,
        },
        'áudio transcrito',
      );
      return transcript;
    } catch (error) {
      await this.notifyFallback(
        userId,
        message.messageId,
        'Não consegui entender esse áudio. Pode tentar de novo ou escrever?',
      );
      this.logger.warn(
        {
          event: 'audio_transcription_failed',
          provider,
          userId,
          correlationId,
          err: error instanceof Error ? error.message : 'erro desconhecido',
        },
        'download ou transcrição de áudio falhou',
      );
      return null;
    }
  }

  private async notifyFallback(userId: string, messageId: string, text: string): Promise<void> {
    const dedupeId = `audio-fallback-${this.hash(messageId).slice(0, 48)}`;
    await this.queues.enqueue(
      QUEUE.whatsappOutbound,
      'audio-transcription-fallback',
      { userId, type: 'CONVERSATION_MESSAGE', dedupeId, text },
      { jobId: dedupeId },
    );
  }

  private reject(reason: string, correlationId: string, provider: InboundProvider): void {
    const level = reason === 'bad_signature' || reason === 'bad_token' ? 'warn' : 'info';
    this.logger[level](
      { event: 'webhook_rejected', reason, provider, correlationId },
      'inbound descartado (200, sem processar)',
    );
  }

  private async consumeUserBudget(userId: string): Promise<boolean> {
    const key = this.keys.forUser(userId, 'inbound-rate');
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, USER_RATE_WINDOW_SECONDS);
    return count <= USER_RATE_LIMIT;
  }

  private async registerFeedback(
    userId: string,
    vote: 'UP' | 'DOWN',
    correlationId: string,
  ): Promise<void> {
    const content = await this.cipher.encryptText(`feedback:${vote}`);
    await this.db.runAsUser(userId, 'USER', async (tx) => {
      await tx.insert(conversations).values({
        userId,
        direction: 'INBOUND',
        origin: 'STUDENT',
        messageType: 'SYSTEM',
        content,
      });
    });
    this.conversationEvents.emitMessage(userId, 'INBOUND');
    this.logger.info(
      { event: 'ai_response_feedback', userId, vote, correlationId },
      'feedback (thumbs) registrado',
    );
  }

  private async recordInboundWhilePaused(userId: string, text: string): Promise<void> {
    const content = await this.cipher.encryptText(text);
    await this.db.runAsUser(userId, 'USER', async (tx) => {
      await tx
        .insert(conversations)
        .values({ userId, direction: 'INBOUND', origin: 'STUDENT', content, hiddenInPanel: true });
    });
  }

  private async trackSecondMessageSameDay(userId: string, correlationId: string): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);
    const key = this.keys.forUser(userId, 'msg-count', day);
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 2 * 24 * 3600);
    if (count === 2) {
      this.logger.info(
        { event: 'whatsapp_user_second_message_same_day', userId, correlationId },
        'engajamento: 2ª mensagem do usuário no mesmo dia',
      );
    }
  }

  private async resolveUser(phone: string): Promise<string | null> {
    const [row] = await this.db.runAsSystem((tx) =>
      tx.select({ id: users.id }).from(users).where(eq(users.phoneNumber, phone)).limit(1),
    );
    return row?.id ?? null;
  }

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private async notifyConsentInactive(
    userId: string,
    commandId: string,
    correlationId: string,
  ): Promise<void> {
    await this.queues.enqueue(
      QUEUE.whatsappOutbound,
      'health-consent-inactive',
      {
        userId,
        type: 'CONSENT_STATUS',
        dedupeId: `health-consent-inactive-${commandId}`,
        text: 'Seu consentimento para uso de dados de saude nao esta ativo. Esta mensagem nao foi processada. Se voce recebeu o convite para atualizar seu cadastro, conclua o formulario do link para voltar a receber seu plano. Para exercer seus direitos, contate o Encarregado de Dados indicado na Politica de Privacidade.',
      },
      { jobId: `health-consent-inactive-${commandId}` },
    );
    this.logger.info(
      { event: 'health_processing_refused_no_consent', userId, correlationId },
      'inbound recusado por ausencia de consentimento vigente',
    );
  }

  private async processMedia(
    media: NonNullable<NormalizedInbound['media']>,
    messageId: string,
    userId: string,
    provider: InboundProvider,
    correlationId: string,
    caption: string | null,
  ): Promise<void> {
    const commandId = this.hash(messageId).slice(0, 40);
    if (!(await this.healthConsent.hasActiveForUser(userId))) {
      await this.notifyConsentInactive(userId, commandId, correlationId);
      return;
    }
    if (await this.attendance.isPaused(userId)) return;

    const mediaType = MEDIA_TYPES[media.mimetype.split(';')[0]?.trim().toLowerCase() ?? ''];
    const limit = mediaType === 'application/pdf' ? MAX_PDF_BYTES : MAX_IMAGE_BYTES;
    if (!mediaType || (media.fileLength ?? 0) > limit) {
      await this.notifyFallback(userId, messageId, MEDIA_UNSUPPORTED_MESSAGE);
      return;
    }
    try {
      const instanceName = this.evolutionTransport.lastKnownInstanceName();
      if (!instanceName) throw new Error('instância da EvolutionAPI desconhecida');
      const { base64 } = await this.evolutionTransport.downloadMedia(instanceName, media.mediaKey);
      const bytes = Buffer.from(base64, 'base64');
      if (bytes.length === 0 || bytes.length > limit || !hasSignature(bytes, mediaType)) {
        throw new Error('conteúdo não confere com o tipo declarado');
      }
      const handled = await this.events.request<InboundMediaEvent, boolean>(MEDIA_INBOUND_EVENT, {
        userId,
        messageKey: commandId,
        mediaType,
        bytes,
        caption,
      });
      if (!handled) throw new Error('sem consumidor de mídia');
      this.logger.info(
        { event: 'media_inbound_handled', provider, userId, correlationId, mediaType },
        'arquivo recebido e encaminhado',
      );
    } catch (error) {
      await this.notifyFallback(userId, messageId, MEDIA_FAILED_MESSAGE);
      this.logger.warn(
        {
          event: 'media_inbound_failed',
          provider,
          userId,
          correlationId,
          err: error instanceof Error ? error.message : 'erro desconhecido',
        },
        'download ou entrega de arquivo falhou',
      );
    }
  }

  private isHealthConsentRevocation(text: string): boolean {
    const normalized = text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .replace(/[.!]+$/g, '')
      .replace(/\s+/g, ' ')
      .toUpperCase();
    return normalized === HEALTH_CONSENT_REVOCATION_PHRASE;
  }
}
