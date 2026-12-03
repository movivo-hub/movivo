import type { Redis } from 'ioredis';

import type { RedisKeyBuilder } from '../../core/redis/redis-key.util';

export const SANDBOX_MESSAGE_PREFIX = 'SANDBOX-';
const MEDIA_TTL_SECONDS = 3_600;

export interface SandboxMedia {
  base64: string;
  mimetype: string;
}

export class WhatsappSandbox {
  constructor(
    private readonly prefixDigits: string,
    private readonly redis: Redis,
    private readonly keys: RedisKeyBuilder,
  ) {}

  isSandboxed(phone: string): boolean {
    return phone.replace(/\D/g, '').startsWith(this.prefixDigits);
  }

  isSandboxMessage(messageId: string): boolean {
    return messageId.startsWith(SANDBOX_MESSAGE_PREFIX);
  }

  private mediaKey(messageId: string): string {
    return this.keys.global('wa-sandbox-media', messageId.replace(/[^A-Za-z0-9-]/g, ''));
  }

  async storeMedia(messageId: string, media: SandboxMedia): Promise<void> {
    await this.redis.set(this.mediaKey(messageId), JSON.stringify(media), 'EX', MEDIA_TTL_SECONDS);
  }

  async media(messageId: string): Promise<SandboxMedia | null> {
    const raw = await this.redis.get(this.mediaKey(messageId));
    return raw ? (JSON.parse(raw) as SandboxMedia) : null;
  }
}
