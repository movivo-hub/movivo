import { GoneException, Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';

import type { LinkDestination } from '@movivo/shared';

import { AppConfigService } from '../../core/config';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import type { WhatsappOutboundJob } from '../jobs/whatsapp-outbound.contract';
import { ShortLinkService } from '../short-link/short-link.service';
import { dailyLinkMessage, greetingFor } from './messages';
import { openFormsOf } from './open-forms';
import { TrainingAccessService } from './training-access.service';

const RESEND_WINDOW_SECONDS = 600;
const LINK_OPENS_FOR_MS = 30 * 24 * 60 * 60 * 1000;

export interface StudentLinks {
  day: string;
  reassessment: string | null;
  checkIn: string | null;
}

const DEDICATED_ENTRY: Partial<Record<string, string>> = {
  '/check-in': '/check-in',
  '/reavaliacao': '/reavaliacao',
};

export function entryOf(next?: LinkDestination): { path: string; shortPrefix: string } {
  const base = next ? DEDICATED_ENTRY[next] : undefined;
  return base
    ? { path: `${base}/acessar`, shortPrefix: base }
    : { path: '/hoje/acessar', shortPrefix: '/hoje' };
}

@Injectable()
export class TrainingLinkService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly access: TrainingAccessService,
    private readonly shortLinks: ShortLinkService,
    private readonly queues: QueueManager,
    private readonly config: AppConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {}

  async shortUrl(
    userId: string,
    options: { date?: string; next?: LinkDestination } = {},
  ): Promise<string> {
    const entry = entryOf(options.next);
    const magic = await this.access.createMagicLink(userId, { ...options, path: entry.path });
    const code = await this.shortLinks.create(magic, new Date(Date.now() + LINK_OPENS_FOR_MS));
    return `${this.config.whatsapp.publicSiteUrl}${entry.shortPrefix}/${code}`;
  }

  async current(userId: string, now: Date = new Date()): Promise<StudentLinks> {
    const open = await this.db.runAsUser(userId, 'USER', (tx) => openFormsOf(tx, userId, now));
    return {
      day: await this.shortUrl(userId),
      reassessment: open.reassessment
        ? await this.shortUrl(userId, { next: '/reavaliacao' })
        : null,
      checkIn: open.checkIn ? await this.shortUrl(userId, { next: '/check-in' }) : null,
    };
  }

  async sendDaily(input: {
    userId: string;
    firstName: string;
    titles: readonly string[];
    date: string;
    localTime: string;
    nutrition: boolean;
  }): Promise<void> {
    const link = await this.shortUrl(input.userId);
    const outbound: WhatsappOutboundJob = {
      userId: input.userId,
      type: 'TRAINING_LINK',
      dedupeId: `training-link-${input.date}`,
      text: dailyLinkMessage({ ...input, link, greeting: greetingFor(input.localTime) }),
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'training-daily-link', outbound, {
      jobId: `wa-training-link-${input.userId}-${input.date}`,
    });
  }

  async resend(rawToken: string, next?: LinkDestination): Promise<'SENT' | 'THROTTLED'> {
    const owner = await this.access.findMagicOwner(rawToken);
    if (!owner) throw new GoneException('Link desconhecido ou revogado.');
    const key = this.keys.forUser(owner.userId, 'training-link', 'resend');
    if ((await this.redis.set(key, '1', 'EX', RESEND_WINDOW_SECONDS, 'NX')) === null) {
      return 'THROTTLED';
    }
    const link = await this.shortUrl(owner.userId, { next });
    const outbound: WhatsappOutboundJob = {
      userId: owner.userId,
      type: 'TRAINING_LINK',
      dedupeId: `training-link-resend-${Date.now()}`,
      text: `Aqui está o seu novo link: ${link}`,
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'training-link-resend', outbound);
    return 'SENT';
  }
}
