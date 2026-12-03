import { Global, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis, type RedisOptions } from 'ioredis';

import { AppConfigService } from '../config';
import { REDIS_CLIENT } from './redis.constants';
import { RedisHealthService } from './redis-health.service';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from './redis-key.util';

const LOCAL_NAT_MAP: Record<string, { host: string; port: number }> = {
  'redis-master:6379': { host: '127.0.0.1', port: 6379 },
  'redis-replica:6379': { host: '127.0.0.1', port: 6380 },
};

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function buildRedisOptions(config: AppConfigService): RedisOptions {
  const redis = config.redis;
  const allSentinelsLocal = redis.sentinels.every((sentinel) =>
    LOOPBACK_HOSTS.has(sentinel.host.toLowerCase()),
  );

  const natMap = redis.natMap ?? (allSentinelsLocal ? LOCAL_NAT_MAP : undefined);

  return {
    sentinels: redis.sentinels.map((sentinel) => ({ host: sentinel.host, port: sentinel.port })),
    name: redis.masterName,
    password: redis.password,
    sentinelPassword: redis.sentinelPassword,
    db: redis.db,
    ...(natMap ? { natMap } : {}),
    ...(redis.tls
      ? {
          tls: { ca: redis.tlsCa, rejectUnauthorized: true },
          sentinelTLS: { ca: redis.tlsCa, rejectUnauthorized: true },
          enableTLSForSentinelMode: true,
        }
      : {}),
    lazyConnect: false,
    enableReadyCheck: true,
    maxRetriesPerRequest: 3,
    connectTimeout: 5_000,
    retryStrategy: (attempt: number) => Math.min(attempt * 200, 3_000),
  };
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService): Redis => new Redis(buildRedisOptions(config)),
    },
    {
      provide: REDIS_KEY_BUILDER,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService): RedisKeyBuilder =>
        new RedisKeyBuilder(config.redis.keyPrefix),
    },
    RedisHealthService,
  ],
  exports: [REDIS_CLIENT, REDIS_KEY_BUILDER, RedisHealthService],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(private readonly health: RedisHealthService) {}

  async onApplicationShutdown(): Promise<void> {
    await this.health.close();
  }
}
