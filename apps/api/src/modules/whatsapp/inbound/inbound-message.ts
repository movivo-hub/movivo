import { WHATSAPP_TEXT_MAX_CHARS } from '@movivo/shared';
import { z } from 'zod';

export interface RawDelivery {
  readonly rawBody: Buffer | undefined;
  readonly headers: Record<string, string | undefined>;
  readonly body: unknown;
  readonly correlationId: string;
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export const MAX_REPLY_TO_LENGTH = 1000;

export const normalizedInboundSchema = z
  .object({
    messageId: z.string().min(1).max(200),
    from: z.string().min(8).max(20),
    text: z.string().min(1).max(WHATSAPP_TEXT_MAX_CHARS).optional(),
    buttonId: z.string().max(100).optional(),
    replyTo: z.string().min(1).max(MAX_REPLY_TO_LENGTH).optional(),
    audio: z
      .object({
        mediaKey: z.string().min(1).max(2000),
        durationSeconds: z.number().int().positive().max(3600).optional(),
      })
      .optional(),
    media: z
      .object({
        mediaKey: z.string().min(1).max(2000),
        mimetype: z.string().min(1).max(100),
        fileLength: z.number().int().nonnegative().optional(),
      })
      .optional(),
  })
  .strict()
  .refine((value) => Boolean(value.text) || Boolean(value.audio) || Boolean(value.media), {
    message: 'normalizedInbound precisa de text, audio ou media',
  });

export type NormalizedInbound = z.infer<typeof normalizedInboundSchema>;

export const MAX_INBOUND_TEXT_LENGTH = WHATSAPP_TEXT_MAX_CHARS;

export interface MirrorCapture {
  readonly messageId: string;
  readonly phone: string;
  readonly fromMe: boolean;
  readonly kind: 'TEXT' | 'AUDIO' | 'IMAGE';
  readonly text: string;
  readonly mimetype?: string;
  readonly seconds?: number;
  readonly mediaKey?: string;
  readonly sentAt?: Date;
}
