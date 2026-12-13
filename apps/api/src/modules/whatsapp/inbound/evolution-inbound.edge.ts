import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';

import { AppConfigService } from '../../../core/config';
import { parseFeedback } from '../feedback';
import {
  MAX_INBOUND_TEXT_LENGTH,
  MAX_REPLY_TO_LENGTH,
  type MirrorCapture,
  type NormalizedInbound,
  normalizedInboundSchema,
  type RawDelivery,
  type VerifyResult,
} from './inbound-message';
import { resolveSenderPhone } from './phone-identity';
import { constantTimeEquals } from './secret-compare';
import type { InboundProvider, WhatsappInboundEdge } from './whatsapp-inbound-edge';

export const EVOLUTION_WEBHOOK_TOKEN_HEADER = 'x-movivo-webhook-token';

const SUPPORTED_EVENT = 'messages.upsert';

const STALE_BACKLOG_SECONDS = 12 * 60 * 60;

const keySchema = z.object({
  remoteJid: z.string().min(1).max(200),
  remoteJidAlt: z.string().max(200).optional(),
  fromMe: z.boolean().optional(),
  id: z.string().min(1).max(200),
  participant: z.string().max(200).optional(),
});

const contextInfoSchema = z
  .object({
    quotedMessage: z
      .object({
        conversation: z.string().optional(),
        extendedTextMessage: z.object({ text: z.string().optional() }).optional(),
        imageMessage: z.object({ caption: z.string().optional() }).optional(),
      })
      .optional(),
  })
  .optional();

const imageMessageSchema = z.object({
  caption: z.string().optional(),
  mimetype: z.string().optional(),
  contextInfo: contextInfoSchema,
});

const documentMessageSchema = z.object({
  mimetype: z.string().optional(),
  fileLength: z.union([z.number(), z.string()]).optional(),
});

const messageSchema = z.object({
  conversation: z.string().optional(),
  extendedTextMessage: z
    .object({ text: z.string().optional(), contextInfo: contextInfoSchema })
    .optional(),
  buttonsResponseMessage: z
    .object({ selectedButtonId: z.string().optional(), selectedDisplayText: z.string().optional() })
    .optional(),
  templateButtonReplyMessage: z
    .object({ selectedId: z.string().optional(), selectedDisplayText: z.string().optional() })
    .optional(),
  listResponseMessage: z
    .object({
      title: z.string().optional(),
      singleSelectReply: z.object({ selectedRowId: z.string().optional() }).optional(),
    })
    .optional(),
  audioMessage: z
    .object({
      seconds: z.number().positive().optional(),
      mimetype: z.string().optional(),
      ptt: z.boolean().optional(),
      contextInfo: contextInfoSchema,
    })
    .optional(),
  imageMessage: imageMessageSchema.optional(),
  documentMessage: documentMessageSchema.optional(),
  documentWithCaptionMessage: z
    .object({ message: z.object({ documentMessage: documentMessageSchema.optional() }).optional() })
    .optional(),
});

const upsertDataSchema = z.object({
  key: keySchema,
  message: messageSchema.optional(),
  messageType: z.string().optional(),
  messageTimestamp: z.union([z.number(), z.string()]).optional(),
  contextInfo: contextInfoSchema,
});

const envelopeSchema = z.object({
  event: z.string().min(1).max(100),
  instance: z.string().min(1).max(200).optional(),
  data: z.unknown(),
});

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function sanitizeText(raw: string): string {
  return raw.normalize('NFC').replace(CONTROL_CHARS, '').trim().slice(0, MAX_INBOUND_TEXT_LENGTH);
}

function quotedTextOf(...contexts: Array<z.infer<typeof contextInfoSchema>>): string | undefined {
  for (const context of contexts) {
    const quoted = context?.quotedMessage;
    const raw = firstNonEmpty(
      quoted?.conversation,
      quoted?.extendedTextMessage?.text,
      quoted?.imageMessage?.caption,
    );
    if (raw) return sanitizeText(raw).slice(0, MAX_REPLY_TO_LENGTH);
  }
  return undefined;
}

function firstNonEmpty(...candidates: Array<string | undefined>): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) return candidate;
  }
  return undefined;
}

export type ExpectedInstanceNameProvider = () => string | null;

@Injectable()
export class EvolutionInboundEdge implements WhatsappInboundEdge {
  readonly provider: InboundProvider = 'EVOLUTION';

  constructor(
    private readonly config: AppConfigService,
    private readonly expectedInstanceName: ExpectedInstanceNameProvider,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(EvolutionInboundEdge.name);
  }

  verify(delivery: RawDelivery): VerifyResult {
    const expected = this.config.evolution.webhookToken;
    if (!expected) return { ok: false, reason: 'no_secret' };
    const provided = delivery.headers[EVOLUTION_WEBHOOK_TOKEN_HEADER];
    if (!constantTimeEquals(provided, expected)) return { ok: false, reason: 'bad_token' };
    return { ok: true };
  }

  normalize(body: unknown): NormalizedInbound[] | null {
    const envelope = envelopeSchema.safeParse(body);
    if (!envelope.success) return null;

    if (envelope.data.event !== SUPPORTED_EVENT) return this.discard('unsupported_event');

    const expectedInstance = this.expectedInstanceName();
    if (!expectedInstance || envelope.data.instance?.trim() !== expectedInstance.trim()) {
      return this.discard('unknown_instance');
    }

    const parsed = upsertDataSchema.safeParse(envelope.data.data);
    if (!parsed.success) return null;
    const { key, message, messageTimestamp, contextInfo } = parsed.data;

    if (key.fromMe === true) return this.discard('from_me');
    if (typeof key.participant === 'string' && key.participant.trim().length > 0) {
      return this.discard('group_message');
    }
    if (this.isStaleBacklog(messageTimestamp)) return this.discard('stale_backlog');

    const from = resolveSenderPhone(key);
    if (!from) return this.discard('unresolvable_sender');

    const buttonId = firstNonEmpty(
      message?.buttonsResponseMessage?.selectedButtonId,
      message?.templateButtonReplyMessage?.selectedId,
      message?.listResponseMessage?.singleSelectReply?.selectedRowId,
    );
    const rawText = firstNonEmpty(
      message?.conversation,
      message?.extendedTextMessage?.text,
      message?.buttonsResponseMessage?.selectedDisplayText,
      message?.templateButtonReplyMessage?.selectedDisplayText,
      message?.listResponseMessage?.title,
      buttonId,
    );

    const replyTo = quotedTextOf(
      contextInfo,
      message?.extendedTextMessage?.contextInfo,
      message?.imageMessage?.contextInfo,
      message?.audioMessage?.contextInfo,
    );
    const reply = replyTo ? { replyTo } : {};
    let candidate: unknown;
    const document =
      message?.documentMessage ?? message?.documentWithCaptionMessage?.message?.documentMessage;
    if (rawText) {
      const text = sanitizeText(rawText);
      if (text.length === 0) return this.discard('empty_text');
      candidate = {
        messageId: key.id,
        from,
        text,
        ...(buttonId ? { buttonId: buttonId.slice(0, 100) } : {}),
        ...reply,
      };
    } else if (message?.audioMessage) {
      candidate = {
        messageId: key.id,
        from,
        audio: {
          mediaKey: JSON.stringify(key),
          ...(message.audioMessage.seconds !== undefined
            ? { durationSeconds: Math.ceil(message.audioMessage.seconds) }
            : {}),
        },
        ...reply,
      };
    } else if (message?.imageMessage || document?.mimetype === 'application/pdf') {
      const media = message?.imageMessage ?? document;
      const fileLength = Number(document?.fileLength);
      const caption = sanitizeText(message?.imageMessage?.caption ?? '');
      candidate = {
        messageId: key.id,
        from,
        ...(caption ? { text: caption } : {}),
        media: {
          mediaKey: JSON.stringify(key),
          mimetype: media?.mimetype?.slice(0, 100) || 'image/jpeg',
          ...(Number.isFinite(fileLength) && fileLength >= 0
            ? { fileLength: Math.floor(fileLength) }
            : {}),
        },
        ...reply,
      };
    } else {
      return this.discard('unsupported_message_type');
    }

    const normalized = normalizedInboundSchema.safeParse(candidate);
    if (!normalized.success) return null;
    return [normalized.data];
  }

  capture(body: unknown): MirrorCapture | null {
    const envelope = envelopeSchema.safeParse(body);
    if (!envelope.success || envelope.data.event !== SUPPORTED_EVENT) return null;
    const expectedInstance = this.expectedInstanceName();
    if (!expectedInstance || envelope.data.instance?.trim() !== expectedInstance.trim()) {
      return null;
    }
    const parsed = upsertDataSchema.safeParse(envelope.data.data);
    if (!parsed.success) return null;
    const { key, message, messageTimestamp } = parsed.data;
    if (typeof key.participant === 'string' && key.participant.trim().length > 0) return null;
    if (this.isStaleBacklog(messageTimestamp)) return null;
    const phone = resolveSenderPhone(key);
    if (!phone) return null;

    const sentSeconds = Number(messageTimestamp);
    const base = {
      messageId: key.id,
      phone,
      fromMe: key.fromMe === true,
      ...(Number.isFinite(sentSeconds) && sentSeconds > 0
        ? { sentAt: new Date(sentSeconds * 1000) }
        : {}),
    };
    const buttonId = firstNonEmpty(
      message?.buttonsResponseMessage?.selectedButtonId,
      message?.templateButtonReplyMessage?.selectedId,
      message?.listResponseMessage?.singleSelectReply?.selectedRowId,
    );
    if (parseFeedback(buttonId)) return null;
    const rawText = firstNonEmpty(
      message?.conversation,
      message?.extendedTextMessage?.text,
      message?.buttonsResponseMessage?.selectedDisplayText,
      message?.templateButtonReplyMessage?.selectedDisplayText,
      message?.listResponseMessage?.title,
      buttonId,
    );
    if (rawText) {
      const text = sanitizeText(rawText);
      return text ? { ...base, kind: 'TEXT', text } : null;
    }
    const mediaKey = JSON.stringify(key);
    if (message?.audioMessage) {
      const { seconds, mimetype } = message.audioMessage;
      return {
        ...base,
        kind: 'AUDIO',
        text: '',
        mediaKey,
        ...(mimetype ? { mimetype } : {}),
        ...(seconds !== undefined ? { seconds: Math.ceil(seconds) } : {}),
      };
    }
    if (message?.imageMessage) {
      const { caption, mimetype } = message.imageMessage;
      return {
        ...base,
        kind: 'IMAGE',
        text: caption ? sanitizeText(caption) : '',
        mediaKey,
        ...(mimetype ? { mimetype } : {}),
      };
    }
    return null;
  }

  private discard(reason: string): NormalizedInbound[] {
    this.logger.info(
      { event: 'evolution_inbound_discarded', reason },
      'entrega da EvolutionAPI descartada sem processar',
    );
    return [];
  }

  private isStaleBacklog(messageTimestamp: number | string | undefined): boolean {
    if (messageTimestamp === undefined) return false;
    const seconds = Number(messageTimestamp);
    if (!Number.isFinite(seconds) || seconds <= 0) return false;
    return Math.floor(Date.now() / 1000) - seconds > STALE_BACKLOG_SECONDS;
  }
}
