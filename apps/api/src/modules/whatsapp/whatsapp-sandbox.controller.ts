import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Post,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import { AppConfigService } from '../../core/config';
import { parseBody } from '../../core/validation/strict-input';
import { EVOLUTION_TRANSPORT, EvolutionHttpTransport } from './evolution-transport';
import { EVOLUTION_WEBHOOK_TOKEN_HEADER } from './inbound/evolution-inbound.edge';
import { WhatsappInboundService } from './whatsapp-inbound.service';
import { SANDBOX_MESSAGE_PREFIX, WhatsappSandbox } from './whatsapp-sandbox';

export const WHATSAPP_SANDBOX = Symbol('MOVIVO_WHATSAPP_SANDBOX');

const base64 = z.string().min(16).max(16_000_000);

const sandboxMessageSchema = z
  .object({
    phone: z.string().regex(/^\+\d{8,15}$/),
    pushName: z.string().trim().min(1).max(80).optional(),
    text: z.string().trim().min(1).max(4_000).optional(),
    audio: z
      .object({ base64, mimetype: z.string().max(100), seconds: z.number().int().min(1).max(900) })
      .optional(),
    image: z
      .object({
        base64,
        mimetype: z.enum(['image/jpeg', 'image/png', 'image/webp']),
        caption: z.string().max(1_000).optional(),
      })
      .optional(),
  })
  .refine((m) => [m.text, m.audio, m.image].filter(Boolean).length === 1, {
    message: 'Envie exatamente um: text, audio ou image.',
  });

function sameToken(provided: string | undefined, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

@ApiExcludeController()
@Controller('whatsapp/sandbox')
export class WhatsappSandboxController {
  constructor(
    private readonly config: AppConfigService,
    private readonly inbound: WhatsappInboundService,
    @Inject(EVOLUTION_TRANSPORT) private readonly evolution: EvolutionHttpTransport,
    @Inject(WHATSAPP_SANDBOX) private readonly sandbox: WhatsappSandbox | null,
  ) {}

  @Post('messages')
  @HttpCode(HttpStatus.OK)
  async receive(
    @Body() raw: unknown,
    @Headers(EVOLUTION_WEBHOOK_TOKEN_HEADER) token?: string,
  ): Promise<{ messageId: string }> {
    const secret = this.config.evolution.webhookToken;
    if (!this.sandbox || !secret) throw new NotFoundException();
    if (!sameToken(token, secret)) throw new ForbiddenException();
    const message = parseBody(sandboxMessageSchema, raw);
    if (!this.sandbox.isSandboxed(message.phone)) {
      throw new ForbiddenException('Número fora do sandbox.');
    }
    const instance = await this.evolution.currentInstanceName();
    if (!instance) throw new NotFoundException('Nenhuma instância da EvolutionAPI.');

    const messageId = `${SANDBOX_MESSAGE_PREFIX}${randomUUID()}`;
    if (message.audio) {
      await this.sandbox.storeMedia(messageId, {
        base64: message.audio.base64,
        mimetype: message.audio.mimetype,
      });
    }
    if (message.image) {
      await this.sandbox.storeMedia(messageId, {
        base64: message.image.base64,
        mimetype: message.image.mimetype,
      });
    }
    const content = message.text
      ? { conversation: message.text }
      : message.audio
        ? { audioMessage: { seconds: message.audio.seconds, mimetype: message.audio.mimetype } }
        : {
            imageMessage: {
              mimetype: message.image?.mimetype,
              ...(message.image?.caption ? { caption: message.image.caption } : {}),
            },
          };
    const body = {
      event: 'messages.upsert',
      instance,
      data: {
        key: {
          remoteJid: `${message.phone.replace(/\D/g, '')}@s.whatsapp.net`,
          fromMe: false,
          id: messageId,
        },
        ...(message.pushName ? { pushName: message.pushName } : {}),
        message: content,
        messageType: message.text
          ? 'conversation'
          : message.audio
            ? 'audioMessage'
            : 'imageMessage',
        messageTimestamp: Math.floor(Date.now() / 1000),
      },
    };
    await this.inbound.ingest({
      provider: 'EVOLUTION',
      rawBody: Buffer.from(JSON.stringify(body)),
      headers: { [EVOLUTION_WEBHOOK_TOKEN_HEADER]: secret },
      body,
      correlationId: messageId,
    });
    return { messageId };
  }
}
