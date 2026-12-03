import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { AppConfigService } from '../config';
import { HealthCipherService } from './health-cipher.service';

export const CONVERSATION_MEDIA_MAX_BYTES = 8 * 1024 * 1024;

const FILENAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.bin$/;

const ALLOWED_MIME = /^(?:image\/(?:jpeg|png|webp)|audio\/(?:ogg|mpeg|mp4|aac|amr|webm|x-m4a))$/;

export function baseMime(mimetype: string): string {
  return (mimetype.split(';')[0] ?? '').trim().toLowerCase();
}

export function isAllowedConversationMime(mimetype: string): boolean {
  return ALLOWED_MIME.test(baseMime(mimetype));
}

@Injectable()
export class ConversationMediaStorage {
  constructor(
    private readonly config: AppConfigService,
    private readonly cipher: HealthCipherService,
  ) {}

  private dir(): string {
    return resolve(this.config.conversationMediaDir);
  }

  async save(bytes: Buffer): Promise<string> {
    if (bytes.length === 0 || bytes.length > CONVERSATION_MEDIA_MAX_BYTES) {
      throw new Error('Mídia vazia ou acima do limite.');
    }
    const sealed = await this.cipher.encryptBytes(bytes);
    await mkdir(this.dir(), { recursive: true, mode: 0o700 });
    await chmod(this.dir(), 0o700);
    const filename = `${randomUUID()}.bin`;
    await writeFile(join(this.dir(), filename), sealed, { flag: 'wx', mode: 0o600 });
    return filename;
  }

  async read(filename: string): Promise<Buffer | null> {
    if (!FILENAME_RE.test(filename)) return null;
    try {
      return await this.cipher.decryptBytes(await readFile(join(this.dir(), filename)));
    } catch {
      return null;
    }
  }

  async delete(filename: string): Promise<void> {
    if (!FILENAME_RE.test(filename)) return;
    await rm(join(this.dir(), filename), { force: true });
  }
}
