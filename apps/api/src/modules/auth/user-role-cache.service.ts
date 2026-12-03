import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';

import { TenantDatabase, type TenantRole } from '../../core/database';
import { staff } from '../../core/database/schema';
import { REDIS_CLIENT } from '../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../core/redis/redis-key.util';

const TTL_SECONDS = 60;
const ABSENT = '-';

@Injectable()
export class UserRoleCacheService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly db: TenantDatabase,
  ) {}

  private key(userId: string): string {
    return this.keys.forUser(userId, 'role');
  }

  async get(userId: string): Promise<TenantRole | null> {
    const cached = await this.redis.get(this.key(userId));
    if (cached) return cached === ABSENT ? null : (cached as TenantRole);

    const [account] = await this.db.runAsSystem((tx) =>
      tx.select({ role: staff.role }).from(staff).where(eq(staff.id, userId)).limit(1),
    );
    await this.redis.set(this.key(userId), account?.role ?? ABSENT, 'EX', TTL_SECONDS);
    return account?.role ?? null;
  }

  async invalidate(userId: string): Promise<void> {
    await this.redis.del(this.key(userId));
  }
}
